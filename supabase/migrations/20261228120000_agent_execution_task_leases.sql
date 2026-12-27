-- Bind task leases to an explicitly approved execution session and its current wave.
-- These RPCs reserve work and persist review results; they do not invoke workers or providers.

ALTER TABLE public.agent_tasks
  ADD COLUMN execution_session_id uuid
  REFERENCES public.agent_execution_sessions (id) ON DELETE SET NULL;

CREATE INDEX agent_tasks_execution_session_idx
  ON public.agent_tasks (execution_session_id, status, lease_expires_at)
  WHERE execution_session_id IS NOT NULL;

-- Keep legacy claims available for tasks outside an active execution wave only.
CREATE OR REPLACE FUNCTION public.claim_agent_task(
  p_task_id uuid,
  p_lease_seconds integer DEFAULT 300
)
RETURNS SETOF public.agent_tasks
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $$
  UPDATE public.agent_tasks
  SET status = 'claimed',
      lease_owner = 'chatgpt',
      lease_expires_at = now() + make_interval(secs => least(greatest(p_lease_seconds, 30), 3600)),
      updated_at = now()
  WHERE id = p_task_id
    AND user_id = (select auth.uid())
    AND assigned_to = 'chatgpt'
    AND execution_session_id IS NULL
    AND EXISTS (
      SELECT 1
      FROM public.agent_projects AS project
      WHERE project.id = public.agent_tasks.project_id
        AND project.user_id = public.agent_tasks.user_id
        AND project.status = 'active'
    )
    AND (
      status = 'queued'
      OR (status = 'claimed' AND lease_expires_at < now())
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.agent_execution_sessions AS session
      WHERE session.user_id = (select auth.uid())
        AND session.project_id = public.agent_tasks.project_id
        AND session.status IN ('running', 'paused_testing', 'paused_approval')
        AND public.agent_tasks.id = ANY(session.current_wave)
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.agent_task_dependencies AS dependency_link
      JOIN public.agent_tasks AS dependency_task
        ON dependency_task.id = dependency_link.depends_on_task_id
       AND dependency_task.project_id = dependency_link.project_id
       AND dependency_task.user_id = dependency_link.user_id
      WHERE dependency_link.task_id = public.agent_tasks.id
        AND dependency_link.project_id = public.agent_tasks.project_id
        AND dependency_link.user_id = public.agent_tasks.user_id
        AND dependency_task.status <> 'completed'
    )
  RETURNING *;
$$;

CREATE OR REPLACE FUNCTION public.claim_lumquo_agent_task(
  p_task_id uuid,
  p_lease_seconds integer DEFAULT 300
)
RETURNS SETOF public.agent_tasks
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $$
  UPDATE public.agent_tasks
  SET status = 'claimed',
      lease_owner = 'lumquo',
      lease_expires_at = now() + make_interval(secs => least(greatest(p_lease_seconds, 30), 3600)),
      updated_at = now()
  WHERE id = p_task_id
    AND user_id = (select auth.uid())
    AND assigned_to = 'lumquo'
    AND execution_session_id IS NULL
    AND EXISTS (
      SELECT 1
      FROM public.agent_projects AS project
      WHERE project.id = public.agent_tasks.project_id
        AND project.user_id = public.agent_tasks.user_id
        AND project.status = 'active'
    )
    AND (
      status = 'queued'
      OR (status = 'claimed' AND lease_owner = 'lumquo' AND lease_expires_at < now())
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.agent_execution_sessions AS session
      WHERE session.user_id = (select auth.uid())
        AND session.project_id = public.agent_tasks.project_id
        AND session.status IN ('running', 'paused_testing', 'paused_approval')
        AND public.agent_tasks.id = ANY(session.current_wave)
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.agent_task_dependencies AS dependency_link
      JOIN public.agent_tasks AS dependency_task
        ON dependency_task.id = dependency_link.depends_on_task_id
       AND dependency_task.project_id = dependency_link.project_id
       AND dependency_task.user_id = dependency_link.user_id
      WHERE dependency_link.task_id = public.agent_tasks.id
        AND dependency_link.project_id = public.agent_tasks.project_id
        AND dependency_link.user_id = public.agent_tasks.user_id
        AND dependency_task.status <> 'completed'
    )
  RETURNING *;
$$;

CREATE OR REPLACE FUNCTION public.claim_agent_execution_task(
  p_session_id uuid,
  p_task_id uuid,
  p_lease_seconds integer DEFAULT 300
)
RETURNS SETOF public.agent_tasks
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  owner_id uuid := auth.uid();
  session_row public.agent_execution_sessions%ROWTYPE;
  task_row public.agent_tasks%ROWTYPE;
BEGIN
  IF owner_id IS NULL THEN
    RAISE EXCEPTION 'EXECUTION_SESSION_AUTH_REQUIRED';
  END IF;

  SELECT session.* INTO session_row
  FROM public.agent_execution_sessions AS session
  JOIN public.agent_projects AS project
    ON project.id = session.project_id AND project.user_id = session.user_id
  WHERE session.id = p_session_id
    AND session.user_id = owner_id
    AND session.status = 'running'
    AND project.status = 'active'
  FOR UPDATE OF session;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'EXECUTION_SESSION_NOT_RUNNING';
  END IF;

  IF NOT (p_task_id = ANY(session_row.current_wave)) THEN
    RAISE EXCEPTION 'EXECUTION_SESSION_TASK_OUTSIDE_CURRENT_WAVE';
  END IF;

  UPDATE public.agent_tasks AS task
  SET status = 'claimed',
      lease_owner = 'chatgpt',
      lease_expires_at = clock_timestamp()
        + make_interval(secs => least(greatest(coalesce(p_lease_seconds, 300), 30), 3600)),
      execution_session_id = session_row.id,
      updated_at = clock_timestamp()
  WHERE task.id = p_task_id
    AND task.project_id = session_row.project_id
    AND task.user_id = owner_id
    AND task.assigned_to = 'chatgpt'
    AND (
      task.status = 'queued'
      OR (
        task.status = 'claimed'
        AND task.lease_owner = 'chatgpt'
        AND task.lease_expires_at <= clock_timestamp()
      )
    )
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
    )
  RETURNING task.* INTO task_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'EXECUTION_SESSION_TASK_NOT_CLAIMABLE';
  END IF;

  INSERT INTO public.agent_task_events (
    project_id, task_id, user_id, actor, event_type, payload
  ) VALUES (
    task_row.project_id, task_row.id, owner_id, 'chatgpt', 'claimed',
    jsonb_build_object(
      'execution_session_id', session_row.id,
      'lease_expires_at', task_row.lease_expires_at,
      'lease_seconds', least(greatest(coalesce(p_lease_seconds, 300), 30), 3600)
    )
  );

  RETURN NEXT task_row;
END;
$function$;

CREATE OR REPLACE FUNCTION public.renew_agent_execution_task_lease(
  p_session_id uuid,
  p_task_id uuid,
  p_lease_seconds integer DEFAULT 300
)
RETURNS SETOF public.agent_tasks
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  owner_id uuid := auth.uid();
  session_row public.agent_execution_sessions%ROWTYPE;
  task_row public.agent_tasks%ROWTYPE;
BEGIN
  IF owner_id IS NULL THEN
    RAISE EXCEPTION 'EXECUTION_SESSION_AUTH_REQUIRED';
  END IF;

  SELECT session.* INTO session_row
  FROM public.agent_execution_sessions AS session
  JOIN public.agent_projects AS project
    ON project.id = session.project_id AND project.user_id = session.user_id
  WHERE session.id = p_session_id
    AND session.user_id = owner_id
    AND session.status = 'running'
    AND project.status = 'active'
  FOR UPDATE OF session;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'EXECUTION_SESSION_NOT_RUNNING';
  END IF;

  UPDATE public.agent_tasks AS task
  SET lease_expires_at = clock_timestamp()
        + make_interval(secs => least(greatest(coalesce(p_lease_seconds, 300), 30), 3600)),
      updated_at = clock_timestamp()
  WHERE task.id = p_task_id
    AND task.project_id = session_row.project_id
    AND task.user_id = owner_id
    AND task.execution_session_id = session_row.id
    AND task.status = 'claimed'
    AND task.lease_owner = 'chatgpt'
    AND task.lease_expires_at > clock_timestamp()
  RETURNING task.* INTO task_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'EXECUTION_SESSION_TASK_LEASE_NOT_RENEWABLE';
  END IF;

  INSERT INTO public.agent_task_events (
    project_id, task_id, user_id, actor, event_type, payload
  ) VALUES (
    task_row.project_id, task_row.id, owner_id, 'chatgpt', 'note',
    jsonb_build_object(
      'action', 'lease_renewed',
      'execution_session_id', session_row.id,
      'lease_expires_at', task_row.lease_expires_at,
      'lease_seconds', least(greatest(coalesce(p_lease_seconds, 300), 30), 3600)
    )
  );

  RETURN NEXT task_row;
END;
$function$;

CREATE OR REPLACE FUNCTION public.recover_expired_agent_execution_tasks(
  p_session_id uuid
)
RETURNS SETOF public.agent_tasks
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  owner_id uuid := auth.uid();
  session_row public.agent_execution_sessions%ROWTYPE;
  task_row public.agent_tasks%ROWTYPE;
BEGIN
  IF owner_id IS NULL THEN
    RAISE EXCEPTION 'EXECUTION_SESSION_AUTH_REQUIRED';
  END IF;

  SELECT session.* INTO session_row
  FROM public.agent_execution_sessions AS session
  JOIN public.agent_projects AS project
    ON project.id = session.project_id AND project.user_id = session.user_id
  WHERE session.id = p_session_id
    AND session.user_id = owner_id
    AND project.status = 'active'
  FOR UPDATE OF session;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'EXECUTION_SESSION_NOT_FOUND_OR_PROJECT_NOT_ACTIVE';
  END IF;

  FOR task_row IN
    UPDATE public.agent_tasks AS task
    SET status = 'queued',
        lease_owner = NULL,
        lease_expires_at = NULL,
        updated_at = clock_timestamp()
    WHERE task.execution_session_id = session_row.id
      AND task.project_id = session_row.project_id
      AND task.user_id = owner_id
      AND task.id = ANY(session_row.current_wave)
      AND task.status = 'claimed'
      AND task.lease_owner = 'chatgpt'
      AND task.lease_expires_at <= clock_timestamp()
    RETURNING task.*
  LOOP
    INSERT INTO public.agent_task_events (
      project_id, task_id, user_id, actor, event_type, payload
    ) VALUES (
      task_row.project_id, task_row.id, owner_id, 'system', 'status_changed',
      jsonb_build_object(
        'from', 'claimed',
        'to', 'queued',
        'reason', 'lease_expired',
        'execution_session_id', session_row.id
      )
    );
    RETURN NEXT task_row;
  END LOOP;
END;
$function$;

CREATE OR REPLACE FUNCTION public.submit_agent_execution_task_result(
  p_session_id uuid,
  p_task_id uuid,
  p_summary text,
  p_output jsonb DEFAULT '{}'::jsonb
)
RETURNS SETOF public.agent_tasks
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  owner_id uuid := auth.uid();
  session_row public.agent_execution_sessions%ROWTYPE;
  task_row public.agent_tasks%ROWTYPE;
BEGIN
  IF owner_id IS NULL THEN
    RAISE EXCEPTION 'EXECUTION_SESSION_AUTH_REQUIRED';
  END IF;
  IF char_length(btrim(coalesce(p_summary, ''))) NOT BETWEEN 1 AND 4000
     OR p_output IS NULL OR jsonb_typeof(p_output) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'EXECUTION_SESSION_INVALID_TASK_RESULT';
  END IF;

  SELECT session.* INTO session_row
  FROM public.agent_execution_sessions AS session
  JOIN public.agent_projects AS project
    ON project.id = session.project_id AND project.user_id = session.user_id
  WHERE session.id = p_session_id
    AND session.user_id = owner_id
    AND session.status = 'running'
    AND project.status = 'active'
  FOR UPDATE OF session;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'EXECUTION_SESSION_NOT_RUNNING';
  END IF;

  UPDATE public.agent_tasks AS task
  SET status = 'review',
      output = p_output || jsonb_build_object('summary', left(btrim(p_summary), 4000)),
      lease_owner = NULL,
      lease_expires_at = NULL,
      updated_at = clock_timestamp()
  WHERE task.id = p_task_id
    AND task.project_id = session_row.project_id
    AND task.user_id = owner_id
    AND task.execution_session_id = session_row.id
    AND task.status = 'claimed'
    AND task.lease_owner = 'chatgpt'
    AND task.lease_expires_at > clock_timestamp()
  RETURNING task.* INTO task_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'EXECUTION_SESSION_TASK_LEASE_NOT_SUBMITTABLE';
  END IF;

  INSERT INTO public.agent_task_events (
    project_id, task_id, user_id, actor, event_type, payload
  ) VALUES (
    task_row.project_id, task_row.id, owner_id, 'chatgpt', 'result_submitted',
    jsonb_build_object(
      'summary', left(btrim(p_summary), 4000),
      'execution_session_id', session_row.id
    )
  );

  RETURN NEXT task_row;
END;
$function$;

REVOKE ALL ON FUNCTION public.claim_agent_execution_task(uuid, uuid, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.renew_agent_execution_task_lease(uuid, uuid, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.recover_expired_agent_execution_tasks(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.submit_agent_execution_task_result(uuid, uuid, text, jsonb) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.claim_agent_execution_task(uuid, uuid, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.renew_agent_execution_task_lease(uuid, uuid, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.recover_expired_agent_execution_tasks(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_agent_execution_task_result(uuid, uuid, text, jsonb) TO authenticated;

-- Cancelling a session immediately releases its outstanding ChatGPT leases.
-- This is atomic with the session state transition and preserves tasks/results.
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
  session_row public.agent_execution_sessions%ROWTYPE;
  cancelled_session public.agent_execution_sessions%ROWTYPE;
  task_row public.agent_tasks%ROWTYPE;
BEGIN
  IF owner_id IS NULL OR p_confirmed IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'EXECUTION_SESSION_EXPLICIT_CONFIRMATION_REQUIRED';
  END IF;

  SELECT session.* INTO session_row
  FROM public.agent_execution_sessions AS session
  JOIN public.agent_projects AS project
    ON project.id = session.project_id AND project.user_id = session.user_id
  WHERE session.id = p_session_id
    AND session.user_id = owner_id
    AND session.status IN ('running', 'paused_testing', 'paused_approval')
    AND project.status = 'active'
  FOR UPDATE OF session;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'EXECUTION_SESSION_NOT_ACTIVE';
  END IF;

  UPDATE public.agent_execution_sessions
  SET status = 'cancelled',
      finished_at = clock_timestamp(),
      updated_at = clock_timestamp()
  WHERE id = session_row.id
    AND user_id = owner_id
  RETURNING * INTO cancelled_session;

  FOR task_row IN
    UPDATE public.agent_tasks AS task
    SET status = 'queued',
        lease_owner = NULL,
        lease_expires_at = NULL,
        updated_at = clock_timestamp()
    WHERE task.execution_session_id = session_row.id
      AND task.project_id = session_row.project_id
      AND task.user_id = owner_id
      AND task.status = 'claimed'
      AND task.lease_owner = 'chatgpt'
    RETURNING task.*
  LOOP
    INSERT INTO public.agent_task_events (
      project_id, task_id, user_id, actor, event_type, payload
    ) VALUES (
      task_row.project_id, task_row.id, owner_id, 'system', 'status_changed',
      jsonb_build_object(
        'from', 'claimed',
        'to', 'queued',
        'reason', 'execution_session_cancelled',
        'execution_session_id', session_row.id
      )
    );
  END LOOP;

  RETURN cancelled_session;
END;
$function$;

