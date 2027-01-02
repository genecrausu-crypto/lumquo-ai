-- Bound session task retries using the append-only claim-event history.
-- Three claims are allowed per task/session. Expired or explicitly failed attempts
-- are requeued until the limit; exhaustion moves the task to blocked for owner action.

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
  FOR SHARE OF session;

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
    AND (
      SELECT count(*)
      FROM public.agent_task_events AS claim_event
      WHERE claim_event.task_id = task.id
        AND claim_event.project_id = task.project_id
        AND claim_event.user_id = task.user_id
        AND claim_event.actor = 'chatgpt'
        AND claim_event.event_type = 'claimed'
        AND claim_event.payload->>'execution_session_id' = session_row.id::text
    ) < 3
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
    RAISE EXCEPTION 'EXECUTION_SESSION_TASK_NOT_CLAIMABLE_OR_RETRY_LIMIT_REACHED';
  END IF;

  INSERT INTO public.agent_task_events (
    project_id, task_id, user_id, actor, event_type, payload
  ) VALUES (
    task_row.project_id, task_row.id, owner_id, 'chatgpt', 'claimed',
    jsonb_build_object(
      'execution_session_id', session_row.id,
      'lease_expires_at', task_row.lease_expires_at,
      'lease_seconds', least(greatest(coalesce(p_lease_seconds, 300), 30), 3600),
      'claim_strategy', 'explicit_current_wave_task',
      'max_attempts_per_task', 3
    )
  );

  RETURN NEXT task_row;
END;
$function$;

CREATE OR REPLACE FUNCTION public.claim_next_agent_execution_task(
  p_session_id uuid,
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
  lease_seconds integer := least(greatest(coalesce(p_lease_seconds, 300), 30), 3600);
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
  FOR SHARE OF session;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'EXECUTION_SESSION_NOT_RUNNING';
  END IF;

  WITH candidate AS (
    SELECT task.id
    FROM public.agent_tasks AS task
    WHERE task.project_id = session_row.project_id
      AND task.user_id = owner_id
      AND task.id = ANY(session_row.current_wave)
      AND task.assigned_to = 'chatgpt'
      AND (
        task.status = 'queued'
        OR (
          task.status = 'claimed'
          AND task.lease_owner = 'chatgpt'
          AND task.execution_session_id = session_row.id
          AND task.lease_expires_at <= clock_timestamp()
        )
      )
      AND (
        SELECT count(*)
        FROM public.agent_task_events AS claim_event
        WHERE claim_event.task_id = task.id
          AND claim_event.project_id = task.project_id
          AND claim_event.user_id = task.user_id
          AND claim_event.actor = 'chatgpt'
          AND claim_event.event_type = 'claimed'
          AND claim_event.payload->>'execution_session_id' = session_row.id::text
      ) < 3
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
    ORDER BY task.priority DESC, task.created_at ASC, task.id ASC
    FOR UPDATE OF task SKIP LOCKED
    LIMIT 1
  )
  UPDATE public.agent_tasks AS task
  SET status = 'claimed',
      lease_owner = 'chatgpt',
      lease_expires_at = clock_timestamp() + make_interval(secs => lease_seconds),
      execution_session_id = session_row.id,
      updated_at = clock_timestamp()
  FROM candidate
  WHERE task.id = candidate.id
  RETURNING task.* INTO task_row;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  INSERT INTO public.agent_task_events (
    project_id, task_id, user_id, actor, event_type, payload
  ) VALUES (
    task_row.project_id, task_row.id, owner_id, 'chatgpt', 'claimed',
    jsonb_build_object(
      'execution_session_id', session_row.id,
      'lease_expires_at', task_row.lease_expires_at,
      'lease_seconds', lease_seconds,
      'claim_strategy', 'highest_priority_ready_in_wave',
      'max_attempts_per_task', 3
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
  claim_count integer;
  next_status text;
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
  FOR SHARE OF session;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'EXECUTION_SESSION_NOT_FOUND_OR_PROJECT_NOT_ACTIVE';
  END IF;

  FOR task_row IN
    UPDATE public.agent_tasks AS task
    SET status = CASE
          WHEN (
            SELECT count(*)
            FROM public.agent_task_events AS claim_event
            WHERE claim_event.task_id = task.id
              AND claim_event.project_id = task.project_id
              AND claim_event.user_id = task.user_id
              AND claim_event.actor = 'chatgpt'
              AND claim_event.event_type = 'claimed'
              AND claim_event.payload->>'execution_session_id' = session_row.id::text
          ) >= 3 THEN 'blocked'
          ELSE 'queued'
        END,
        lease_owner = NULL,
        lease_expires_at = NULL,
        updated_at = clock_timestamp()
    WHERE task.execution_session_id = session_row.id
      AND task.project_id = session_row.project_id
      AND task.user_id = owner_id
      AND task.status = 'claimed'
      AND task.lease_owner = 'chatgpt'
      AND task.lease_expires_at <= clock_timestamp()
    RETURNING task.*
  LOOP
    SELECT count(*)::integer INTO claim_count
    FROM public.agent_task_events AS claim_event
    WHERE claim_event.task_id = task_row.id
      AND claim_event.project_id = task_row.project_id
      AND claim_event.user_id = task_row.user_id
      AND claim_event.actor = 'chatgpt'
      AND claim_event.event_type = 'claimed'
      AND claim_event.payload->>'execution_session_id' = session_row.id::text;

    next_status := task_row.status;
    INSERT INTO public.agent_task_events (
      project_id, task_id, user_id, actor, event_type, payload
    ) VALUES (
      task_row.project_id, task_row.id, owner_id, 'system',
      CASE WHEN next_status = 'blocked' THEN 'failed' ELSE 'status_changed' END,
      jsonb_build_object(
        'from', 'claimed',
        'to', next_status,
        'reason', 'lease_expired',
        'execution_session_id', session_row.id,
        'attempt_count', claim_count,
        'max_attempts', 3,
        'retry_scheduled', next_status = 'queued'
      )
    );
    RETURN NEXT task_row;
  END LOOP;
END;
$function$;

CREATE OR REPLACE FUNCTION public.fail_agent_execution_task_attempt(
  p_session_id uuid,
  p_task_id uuid,
  p_failure_code text DEFAULT 'execution_error'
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
  claim_count integer;
  next_status text;
BEGIN
  IF owner_id IS NULL THEN
    RAISE EXCEPTION 'EXECUTION_SESSION_AUTH_REQUIRED';
  END IF;

  IF p_failure_code IS NULL OR p_failure_code NOT IN ('execution_error', 'tool_unavailable', 'input_invalid', 'verification_failed') THEN
    RAISE EXCEPTION 'EXECUTION_SESSION_INVALID_FAILURE_CODE';
  END IF;

  SELECT session.* INTO session_row
  FROM public.agent_execution_sessions AS session
  JOIN public.agent_projects AS project
    ON project.id = session.project_id AND project.user_id = session.user_id
  WHERE session.id = p_session_id
    AND session.user_id = owner_id
    AND session.status = 'running'
    AND project.status = 'active'
  FOR SHARE OF session;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'EXECUTION_SESSION_NOT_RUNNING';
  END IF;

  SELECT task.* INTO task_row
  FROM public.agent_tasks AS task
  WHERE task.id = p_task_id
    AND task.project_id = session_row.project_id
    AND task.user_id = owner_id
    AND task.execution_session_id = session_row.id
    AND task.status = 'claimed'
    AND task.lease_owner = 'chatgpt'
    AND task.lease_expires_at > clock_timestamp()
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'EXECUTION_SESSION_TASK_LEASE_NOT_FAILABLE';
  END IF;

  SELECT count(*)::integer INTO claim_count
  FROM public.agent_task_events AS claim_event
  WHERE claim_event.task_id = task_row.id
    AND claim_event.project_id = task_row.project_id
    AND claim_event.user_id = task_row.user_id
    AND claim_event.actor = 'chatgpt'
    AND claim_event.event_type = 'claimed'
    AND claim_event.payload->>'execution_session_id' = session_row.id::text;

  next_status := CASE WHEN claim_count >= 3 THEN 'blocked' ELSE 'queued' END;

  UPDATE public.agent_tasks AS task
  SET status = next_status,
      lease_owner = NULL,
      lease_expires_at = NULL,
      updated_at = clock_timestamp()
  WHERE task.id = task_row.id
  RETURNING task.* INTO task_row;

  INSERT INTO public.agent_task_events (
    project_id, task_id, user_id, actor, event_type, payload
  ) VALUES (
    task_row.project_id, task_row.id, owner_id, 'chatgpt', 'failed',
    jsonb_build_object(
      'execution_session_id', session_row.id,
      'failure_code', p_failure_code,
      'attempt_count', claim_count,
      'max_attempts', 3,
      'retry_scheduled', next_status = 'queued',
      'next_status', next_status
    )
  );

  RETURN NEXT task_row;
END;
$function$;

REVOKE ALL ON FUNCTION public.claim_agent_execution_task(uuid, uuid, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.claim_next_agent_execution_task(uuid, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.recover_expired_agent_execution_tasks(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fail_agent_execution_task_attempt(uuid, uuid, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.claim_agent_execution_task(uuid, uuid, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.claim_next_agent_execution_task(uuid, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.recover_expired_agent_execution_tasks(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fail_agent_execution_task_attempt(uuid, uuid, text) TO authenticated;
