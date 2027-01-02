-- Apply a bounded, task-mode-aware contract before session results enter owner review.
-- Code proposals are structurally checked here and fully path/content checked again
-- by accept_agent_code_task() before any project source revision is written.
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
  IF octet_length(p_output::text) > 3145728 THEN
    RAISE EXCEPTION 'EXECUTION_SESSION_TASK_RESULT_TOO_LARGE';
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
    RAISE EXCEPTION 'EXECUTION_SESSION_TASK_LEASE_NOT_SUBMITTABLE';
  END IF;

  IF task_row.input->>'output_mode' = 'code' THEN
    IF p_output->>'mode' IS DISTINCT FROM 'code'
       OR jsonb_typeof(p_output->'files') IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION 'EXECUTION_SESSION_INVALID_CODE_TASK_RESULT';
    END IF;
    IF jsonb_array_length(p_output->'files') NOT BETWEEN 1 AND 20 THEN
      RAISE EXCEPTION 'EXECUTION_SESSION_INVALID_CODE_TASK_RESULT';
    END IF;

    IF EXISTS (
      SELECT 1
      FROM jsonb_array_elements(p_output->'files') AS proposal(value)
      WHERE jsonb_typeof(proposal.value) IS DISTINCT FROM 'object'
         OR jsonb_typeof(proposal.value->'path') IS DISTINCT FROM 'string'
         OR jsonb_typeof(proposal.value->'content') IS DISTINCT FROM 'string'
         OR char_length(proposal.value->>'path') NOT BETWEEN 1 AND 240
         OR proposal.value->>'path' ~ '(^/|(^|/)\.\.?(/|$)|//|/$|\\|:|[[:cntrl:]])'
         OR proposal.value->>'path' ~* '(^|/)\.env($|\.)'
         OR proposal.value->>'path' ~* '(^|/)node_modules(/|$)'
         OR proposal.value->>'path' ~* '(^|/)\.git(/|$)'
         OR octet_length(proposal.value->>'content') > 131072
    ) THEN
      RAISE EXCEPTION 'EXECUTION_SESSION_INVALID_CODE_TASK_RESULT';
    END IF;

    IF EXISTS (
      SELECT 1
      FROM jsonb_array_elements(p_output->'files') AS proposal(value)
      GROUP BY lower(proposal.value->>'path')
      HAVING count(*) > 1
    ) THEN
      RAISE EXCEPTION 'EXECUTION_SESSION_INVALID_CODE_TASK_RESULT';
    END IF;
  ELSIF p_output->>'mode' = 'code' OR p_output ? 'files' THEN
    RAISE EXCEPTION 'EXECUTION_SESSION_CODE_RESULT_REQUIRES_CODE_TASK';
  END IF;

  UPDATE public.agent_tasks AS task
  SET status = 'review',
      output = p_output || jsonb_build_object('summary', left(btrim(p_summary), 4000)),
      lease_owner = NULL,
      lease_expires_at = NULL,
      updated_at = clock_timestamp()
  WHERE task.id = task_row.id
  RETURNING task.* INTO task_row;

  INSERT INTO public.agent_task_events (
    project_id, task_id, user_id, actor, event_type, payload
  ) VALUES (
    task_row.project_id, task_row.id, owner_id, 'chatgpt', 'result_submitted',
    jsonb_build_object(
      'summary', left(btrim(p_summary), 4000),
      'execution_session_id', session_row.id,
      'output_mode', CASE WHEN task_row.input->>'output_mode' = 'code' THEN 'code' ELSE 'text' END
    )
  );

  RETURN NEXT task_row;
END;
$function$;
