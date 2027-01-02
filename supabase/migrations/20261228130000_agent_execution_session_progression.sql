-- Track the fixed task set approved when a session starts, then advance
-- dependency waves only after every task in the current wave is resolved.

ALTER TABLE public.agent_execution_sessions
  ADD COLUMN planned_task_ids uuid[] NOT NULL DEFAULT ARRAY[]::uuid[];

CREATE OR REPLACE FUNCTION public.capture_agent_execution_session_plan()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  planned_ids uuid[];
  invalid_count integer;
BEGIN
  IF jsonb_typeof(NEW.plan_snapshot->'plannedTaskIds') = 'array' THEN
    IF jsonb_array_length(NEW.plan_snapshot->'plannedTaskIds') > 100 THEN
      RAISE EXCEPTION 'EXECUTION_SESSION_PLAN_TOO_LARGE';
    END IF;
    SELECT COALESCE(array_agg(value::uuid), ARRAY[]::uuid[])
    INTO planned_ids
    FROM jsonb_array_elements_text(NEW.plan_snapshot->'plannedTaskIds') AS values(value);

    SELECT count(*) - count(DISTINCT candidate.task_id)
    INTO invalid_count
    FROM unnest(planned_ids) AS candidate(task_id);
    IF COALESCE(invalid_count, 0) > 0 THEN
      RAISE EXCEPTION 'EXECUTION_SESSION_PLAN_HAS_DUPLICATE_TASKS';
    END IF;
  ELSE
    -- Compatibility for internal callers using the original session contract.
    planned_ids := NEW.current_wave;
  END IF;

  IF NOT (NEW.current_wave <@ planned_ids) THEN
    RAISE EXCEPTION 'EXECUTION_SESSION_CURRENT_WAVE_OUTSIDE_PLAN';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM unnest(planned_ids) AS candidate(task_id)
    WHERE NOT EXISTS (
      SELECT 1
      FROM public.agent_tasks AS task
      WHERE task.id = candidate.task_id
        AND task.project_id = NEW.project_id
        AND task.user_id = NEW.user_id
    )
  ) THEN
    RAISE EXCEPTION 'EXECUTION_SESSION_PLAN_CONTAINS_FOREIGN_TASK';
  END IF;

  NEW.planned_task_ids := planned_ids;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.capture_agent_execution_session_plan() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER agent_execution_sessions_capture_plan
  BEFORE INSERT ON public.agent_execution_sessions
  FOR EACH ROW EXECUTE FUNCTION public.capture_agent_execution_session_plan();

ALTER TABLE public.agent_execution_session_events
  DROP CONSTRAINT IF EXISTS agent_execution_session_events_event_type_check;
ALTER TABLE public.agent_execution_session_events
  ADD CONSTRAINT agent_execution_session_events_event_type_check CHECK (event_type IN (
    'started', 'paused_for_testing', 'paused_for_approval',
    'resumed_after_testing', 'resumed_after_approval',
    'wave_advanced', 'completed', 'cancelled', 'failed'
  ));

CREATE OR REPLACE FUNCTION public.record_agent_execution_session_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  event_name text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    event_name := CASE NEW.status
      WHEN 'paused_testing' THEN 'paused_for_testing'
      WHEN 'paused_approval' THEN 'paused_for_approval'
      ELSE 'started'
    END;
  ELSE
    IF OLD.status IS DISTINCT FROM NEW.status THEN
      event_name := CASE NEW.status
        WHEN 'paused_testing' THEN 'paused_for_testing'
        WHEN 'paused_approval' THEN 'paused_for_approval'
        WHEN 'completed' THEN 'completed'
        WHEN 'cancelled' THEN 'cancelled'
        WHEN 'failed' THEN 'failed'
        WHEN 'running' THEN CASE OLD.status
          WHEN 'paused_testing' THEN 'resumed_after_testing'
          WHEN 'paused_approval' THEN 'resumed_after_approval'
          ELSE 'started'
        END
        ELSE 'started'
      END;
    ELSIF OLD.current_wave IS DISTINCT FROM NEW.current_wave THEN
      event_name := 'wave_advanced';
    ELSE
      RETURN NEW;
    END IF;
  END IF;

  INSERT INTO public.agent_execution_session_events (
    session_id, project_id, user_id, event_type, payload, created_at
  ) VALUES (
    NEW.id, NEW.project_id, NEW.user_id, event_name,
    jsonb_build_object(
      'execution_mode', NEW.execution_mode,
      'checkpoint', NEW.checkpoint,
      'status', NEW.status,
      'previous_wave_count', CASE WHEN TG_OP = 'UPDATE' THEN cardinality(OLD.current_wave) ELSE 0 END,
      'current_wave_count', cardinality(NEW.current_wave),
      'planned_task_count', cardinality(NEW.planned_task_ids),
      'checkpoint_summary', NEW.checkpoint_summary
    ),
    clock_timestamp()
  );
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS agent_execution_sessions_record_events ON public.agent_execution_sessions;
CREATE TRIGGER agent_execution_sessions_record_events
  AFTER INSERT OR UPDATE OF status, current_wave ON public.agent_execution_sessions
  FOR EACH ROW EXECUTE FUNCTION public.record_agent_execution_session_event();

CREATE OR REPLACE FUNCTION public.advance_agent_execution_session(p_session_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  session_row public.agent_execution_sessions%ROWTYPE;
  next_wave uuid[];
  remaining_count integer;
  next_status text;
BEGIN
  SELECT session.* INTO session_row
  FROM public.agent_execution_sessions AS session
  JOIN public.agent_projects AS project
    ON project.id = session.project_id AND project.user_id = session.user_id
  WHERE session.id = p_session_id
    AND session.status = 'running'
    AND project.status = 'active'
  FOR UPDATE OF session;

  IF NOT FOUND OR cardinality(session_row.planned_task_ids) = 0 THEN
    RETURN;
  END IF;

  -- Never replace a wave while any item is still queued, active, blocked or in review.
  IF EXISTS (
    SELECT 1
    FROM public.agent_tasks AS task
    WHERE task.id = ANY(session_row.current_wave)
      AND task.project_id = session_row.project_id
      AND task.user_id = session_row.user_id
      AND task.status NOT IN ('completed', 'cancelled')
  ) THEN
    RETURN;
  END IF;

  SELECT COALESCE(
    array_agg(task.id ORDER BY task.priority DESC, task.created_at ASC),
    ARRAY[]::uuid[]
  )
  INTO next_wave
  FROM public.agent_tasks AS task
  WHERE task.id = ANY(session_row.planned_task_ids)
    AND task.project_id = session_row.project_id
    AND task.user_id = session_row.user_id
    AND task.status = 'queued'
    AND NOT EXISTS (
      SELECT 1
      FROM public.agent_task_dependencies AS link
      JOIN public.agent_tasks AS prerequisite
        ON prerequisite.id = link.depends_on_task_id
       AND prerequisite.project_id = link.project_id
       AND prerequisite.user_id = link.user_id
      WHERE link.task_id = task.id
        AND link.project_id = task.project_id
        AND link.user_id = task.user_id
        AND prerequisite.status <> 'completed'
    );

  IF cardinality(next_wave) > 0 THEN
    next_status := CASE session_row.execution_mode
      WHEN 'test_checkpoints' THEN 'paused_testing'
      WHEN 'approval_checkpoints' THEN 'paused_approval'
      ELSE 'running'
    END;

    UPDATE public.agent_execution_sessions
    SET current_wave = next_wave,
        checkpoint = 'milestone',
        status = next_status,
        updated_at = clock_timestamp()
    WHERE id = session_row.id
      AND user_id = session_row.user_id;
    RETURN;
  END IF;

  SELECT count(*)::integer INTO remaining_count
  FROM public.agent_tasks AS task
  WHERE task.id = ANY(session_row.planned_task_ids)
    AND task.project_id = session_row.project_id
    AND task.user_id = session_row.user_id
    AND task.status NOT IN ('completed', 'cancelled');

  IF remaining_count = 0 THEN
    UPDATE public.agent_execution_sessions
    SET current_wave = ARRAY[]::uuid[],
        status = 'completed',
        finished_at = clock_timestamp(),
        updated_at = clock_timestamp()
    WHERE id = session_row.id
      AND user_id = session_row.user_id;
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.advance_agent_execution_session(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.advance_agent_execution_session_after_task_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  session_id uuid;
BEGIN
  SELECT session.id INTO session_id
  FROM public.agent_execution_sessions AS session
  JOIN public.agent_projects AS project
    ON project.id = session.project_id AND project.user_id = session.user_id
  WHERE session.project_id = NEW.project_id
    AND session.user_id = NEW.user_id
    AND session.status = 'running'
    AND project.status = 'active'
    AND NEW.id = ANY(session.planned_task_ids)
  ORDER BY session.created_at DESC
  LIMIT 1;

  IF session_id IS NOT NULL THEN
    PERFORM public.advance_agent_execution_session(session_id);
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.advance_agent_execution_session_after_task_change() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER agent_tasks_advance_execution_session
  AFTER UPDATE OF status ON public.agent_tasks
  FOR EACH ROW
  WHEN (OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION public.advance_agent_execution_session_after_task_change();

-- When an owner resumes a paused session, reconcile any task status changes
-- made while the checkpoint was awaiting acknowledgement.
CREATE OR REPLACE FUNCTION public.reconcile_resumed_agent_execution_session()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF OLD.status IN ('paused_testing', 'paused_approval') AND NEW.status = 'running' THEN
    PERFORM public.advance_agent_execution_session(NEW.id);
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.reconcile_resumed_agent_execution_session() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER agent_execution_sessions_reconcile_resume
  AFTER UPDATE OF status ON public.agent_execution_sessions
  FOR EACH ROW EXECUTE FUNCTION public.reconcile_resumed_agent_execution_session();
