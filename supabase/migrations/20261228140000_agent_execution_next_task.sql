-- Atomically claim the highest-priority eligible ChatGPT task from a running session wave.
-- SKIP LOCKED allows multiple collaborators to claim separate tasks concurrently.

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
      'claim_strategy', 'highest_priority_ready_in_wave'
    )
  );

  RETURN NEXT task_row;
END;
$function$;

REVOKE ALL ON FUNCTION public.claim_next_agent_execution_task(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_next_agent_execution_task(uuid, integer) TO authenticated;
