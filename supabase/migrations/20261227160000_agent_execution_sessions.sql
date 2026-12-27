-- Durable project execution sessions. Sessions persist orchestration state only;
-- they do not execute tasks or activate any worker/provider.

CREATE TABLE public.agent_execution_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status text NOT NULL CHECK (status IN (
    'running', 'paused_testing', 'paused_approval', 'completed', 'cancelled', 'failed'
  )),
  execution_mode text NOT NULL CHECK (execution_mode IN (
    'autonomous', 'test_checkpoints', 'approval_checkpoints'
  )),
  checkpoint text NOT NULL CHECK (checkpoint IN ('routine', 'milestone')),
  plan_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(plan_snapshot) = 'object'),
  current_wave uuid[] NOT NULL DEFAULT ARRAY[]::uuid[],
  checkpoint_acknowledged_by uuid REFERENCES auth.users(id),
  checkpoint_acknowledged_at timestamptz,
  checkpoint_summary text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  FOREIGN KEY (project_id, user_id)
    REFERENCES public.agent_projects (id, user_id) ON DELETE CASCADE,
  CHECK ((checkpoint_acknowledged_by IS NULL) = (checkpoint_acknowledged_at IS NULL)),
  CHECK (status NOT IN ('completed', 'cancelled', 'failed') OR finished_at IS NOT NULL),
  CHECK (status IN ('completed', 'cancelled', 'failed') OR finished_at IS NULL),
  UNIQUE (id, project_id, user_id)
);

CREATE UNIQUE INDEX agent_execution_sessions_one_open_per_project_idx
  ON public.agent_execution_sessions (project_id)
  WHERE status IN ('running', 'paused_testing', 'paused_approval');
CREATE INDEX agent_execution_sessions_user_updated_idx
  ON public.agent_execution_sessions (user_id, updated_at DESC);

CREATE TABLE public.agent_execution_session_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL,
  project_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  event_type text NOT NULL CHECK (event_type IN (
    'started', 'paused_for_testing', 'paused_for_approval',
    'resumed_after_testing', 'resumed_after_approval',
    'completed', 'cancelled', 'failed'
  )),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(payload) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (session_id, project_id, user_id)
    REFERENCES public.agent_execution_sessions (id, project_id, user_id) ON DELETE CASCADE
);

CREATE INDEX agent_execution_session_events_session_created_idx
  ON public.agent_execution_session_events (session_id, created_at DESC);

ALTER TABLE public.agent_execution_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_execution_session_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users read their own execution sessions"
  ON public.agent_execution_sessions FOR SELECT TO authenticated
  USING ((select auth.uid()) = user_id);
CREATE POLICY "Users read their own execution session events"
  ON public.agent_execution_session_events FOR SELECT TO authenticated
  USING ((select auth.uid()) = user_id);

REVOKE ALL ON TABLE public.agent_execution_sessions, public.agent_execution_session_events
  FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.agent_execution_sessions, public.agent_execution_session_events TO authenticated;
GRANT ALL ON TABLE public.agent_execution_sessions, public.agent_execution_session_events TO service_role;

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
    IF OLD.status IS NOT DISTINCT FROM NEW.status THEN
      RETURN NEW;
    END IF;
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
  END IF;

  INSERT INTO public.agent_execution_session_events (
    session_id, project_id, user_id, event_type, payload, created_at
  ) VALUES (
    NEW.id, NEW.project_id, NEW.user_id, event_name,
    jsonb_build_object(
      'execution_mode', NEW.execution_mode,
      'checkpoint', NEW.checkpoint,
      'status', NEW.status,
      'current_wave_count', cardinality(NEW.current_wave),
      'checkpoint_summary', NEW.checkpoint_summary
    ),
    clock_timestamp()
  );
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.record_agent_execution_session_event() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER agent_execution_sessions_record_events
  AFTER INSERT OR UPDATE OF status ON public.agent_execution_sessions
  FOR EACH ROW EXECUTE FUNCTION public.record_agent_execution_session_event();

CREATE OR REPLACE FUNCTION public.start_agent_execution_session(
  p_project_id uuid,
  p_checkpoint text,
  p_plan_snapshot jsonb,
  p_confirmed boolean
)
RETURNS public.agent_execution_sessions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  owner_id uuid := auth.uid();
  project_row public.agent_projects%ROWTYPE;
  mode_value text;
  initial_status text;
  wave_ids uuid[];
  created_session public.agent_execution_sessions%ROWTYPE;
BEGIN
  IF owner_id IS NULL OR p_confirmed IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'EXECUTION_SESSION_EXPLICIT_CONFIRMATION_REQUIRED';
  END IF;
  IF p_checkpoint IS NULL OR p_checkpoint NOT IN ('routine', 'milestone')
     OR p_plan_snapshot IS NULL OR jsonb_typeof(p_plan_snapshot) <> 'object' THEN
    RAISE EXCEPTION 'EXECUTION_SESSION_INVALID_PLAN: checkpoint=%, snapshot_type=%', p_checkpoint, COALESCE(jsonb_typeof(p_plan_snapshot), 'sql_null');
  END IF;

  SELECT * INTO project_row
  FROM public.agent_projects
  WHERE id = p_project_id AND user_id = owner_id AND status = 'active'
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'EXECUTION_SESSION_PROJECT_NOT_ACTIVE'; END IF;

  mode_value := CASE project_row.metadata->>'execution_mode'
    WHEN 'autonomous' THEN 'autonomous'
    WHEN 'test_checkpoints' THEN 'test_checkpoints'
    ELSE 'approval_checkpoints'
  END;
  initial_status := CASE
    WHEN p_checkpoint = 'milestone' AND mode_value = 'test_checkpoints' THEN 'paused_testing'
    WHEN p_checkpoint = 'milestone' AND mode_value = 'approval_checkpoints' THEN 'paused_approval'
    ELSE 'running'
  END;

  IF p_plan_snapshot->>'mode' IS DISTINCT FROM mode_value
     OR p_plan_snapshot->>'decision' IS DISTINCT FROM (CASE initial_status
       WHEN 'paused_testing' THEN 'pause_for_testing'
       WHEN 'paused_approval' THEN 'pause_for_approval'
       ELSE 'continue'
     END)
     OR jsonb_typeof(p_plan_snapshot->'nextWave') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'EXECUTION_SESSION_PLAN_POLICY_MISMATCH';
  END IF;

  SELECT COALESCE(array_agg((entry.value->>'id')::uuid), ARRAY[]::uuid[])
  INTO wave_ids
  FROM jsonb_array_elements(p_plan_snapshot->'nextWave') AS entry(value);

  IF EXISTS (
    SELECT 1
    FROM unnest(wave_ids) AS candidate(task_id)
    WHERE NOT EXISTS (
      SELECT 1
      FROM public.agent_tasks AS task
      WHERE task.id = candidate.task_id
        AND task.project_id = p_project_id
        AND task.user_id = owner_id
        AND task.status = 'queued'
        AND NOT EXISTS (
          SELECT 1
          FROM public.agent_task_dependencies AS dependency
          JOIN public.agent_tasks AS prerequisite
            ON prerequisite.id = dependency.depends_on_task_id
           AND prerequisite.project_id = dependency.project_id
           AND prerequisite.user_id = dependency.user_id
          WHERE dependency.task_id = task.id
            AND dependency.project_id = task.project_id
            AND dependency.user_id = task.user_id
            AND prerequisite.status <> 'completed'
        )
    )
  ) THEN
    RAISE EXCEPTION 'EXECUTION_SESSION_PLAN_CONTAINS_INELIGIBLE_TASK';
  END IF;

  INSERT INTO public.agent_execution_sessions (
    project_id, user_id, status, execution_mode, checkpoint, plan_snapshot, current_wave
  ) VALUES (
    p_project_id, owner_id, initial_status, mode_value, p_checkpoint, p_plan_snapshot, wave_ids
  ) RETURNING * INTO created_session;
  RETURN created_session;
END;
$function$;

CREATE OR REPLACE FUNCTION public.resume_agent_execution_session(
  p_session_id uuid,
  p_confirmed boolean,
  p_test_passed boolean DEFAULT false,
  p_checkpoint_summary text DEFAULT NULL
)
RETURNS public.agent_execution_sessions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  owner_id uuid := auth.uid();
  session_row public.agent_execution_sessions%ROWTYPE;
  resumed_session public.agent_execution_sessions%ROWTYPE;
BEGIN
  IF owner_id IS NULL OR p_confirmed IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'EXECUTION_SESSION_EXPLICIT_CONFIRMATION_REQUIRED';
  END IF;

  SELECT session.* INTO session_row
  FROM public.agent_execution_sessions AS session
  JOIN public.agent_projects AS project
    ON project.id = session.project_id AND project.user_id = session.user_id
  WHERE session.id = p_session_id AND session.user_id = owner_id AND project.status = 'active'
  FOR UPDATE OF session;
  IF NOT FOUND THEN RAISE EXCEPTION 'EXECUTION_SESSION_NOT_FOUND_OR_PROJECT_NOT_ACTIVE'; END IF;

  IF session_row.status = 'paused_testing' THEN
    IF p_test_passed IS DISTINCT FROM true OR char_length(btrim(COALESCE(p_checkpoint_summary, ''))) < 8 THEN
      RAISE EXCEPTION 'EXECUTION_SESSION_TEST_CONFIRMATION_REQUIRED';
    END IF;
  ELSIF session_row.status = 'paused_approval' THEN
    IF char_length(btrim(COALESCE(p_checkpoint_summary, ''))) < 8 THEN
      RAISE EXCEPTION 'EXECUTION_SESSION_APPROVAL_NOTE_REQUIRED';
    END IF;
  ELSE
    RAISE EXCEPTION 'EXECUTION_SESSION_NOT_WAITING_FOR_CHECKPOINT';
  END IF;

  UPDATE public.agent_execution_sessions
  SET status = 'running',
      checkpoint_acknowledged_by = owner_id,
      checkpoint_acknowledged_at = now(),
      checkpoint_summary = left(btrim(p_checkpoint_summary), 2000),
      updated_at = now()
  WHERE id = p_session_id AND user_id = owner_id
  RETURNING * INTO resumed_session;
  RETURN resumed_session;
END;
$function$;

CREATE OR REPLACE FUNCTION public.cancel_agent_execution_session(
  p_session_id uuid,
  p_confirmed boolean
)
RETURNS public.agent_execution_sessions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  owner_id uuid := auth.uid();
  cancelled_session public.agent_execution_sessions%ROWTYPE;
BEGIN
  IF owner_id IS NULL OR p_confirmed IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'EXECUTION_SESSION_EXPLICIT_CONFIRMATION_REQUIRED';
  END IF;
  UPDATE public.agent_execution_sessions
  SET status = 'cancelled', finished_at = now(), updated_at = now()
  WHERE id = p_session_id AND user_id = owner_id
    AND status IN ('running', 'paused_testing', 'paused_approval')
    AND EXISTS (
      SELECT 1 FROM public.agent_projects AS project
      WHERE project.id = public.agent_execution_sessions.project_id
        AND project.user_id = owner_id AND project.status = 'active'
    )
  RETURNING * INTO cancelled_session;
  IF NOT FOUND THEN RAISE EXCEPTION 'EXECUTION_SESSION_NOT_ACTIVE'; END IF;
  RETURN cancelled_session;
END;
$function$;

REVOKE ALL ON FUNCTION public.start_agent_execution_session(uuid, text, jsonb, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.resume_agent_execution_session(uuid, boolean, boolean, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cancel_agent_execution_session(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_agent_execution_session(uuid, text, jsonb, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.resume_agent_execution_session(uuid, boolean, boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_agent_execution_session(uuid, boolean) TO authenticated;
