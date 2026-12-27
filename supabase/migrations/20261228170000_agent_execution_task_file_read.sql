-- Read a current project source file only while a valid ChatGPT session lease is held.
-- SECURITY DEFINER is constrained by explicit auth.uid(), project, session, wave and lease checks.
CREATE OR REPLACE FUNCTION public.read_agent_execution_task_project_file(
  p_session_id uuid,
  p_task_id uuid,
  p_path text
)
RETURNS TABLE(path text, content text, version integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  owner_id uuid := auth.uid();
BEGIN
  IF owner_id IS NULL THEN
    RAISE EXCEPTION 'EXECUTION_SESSION_AUTH_REQUIRED';
  END IF;

  IF p_path IS NULL
     OR char_length(p_path) NOT BETWEEN 1 AND 240
     OR p_path ~ '(^/|(^|/)\.\.?(/|$)|\\|:|[[:cntrl:]])'
     OR position('//' in p_path) > 0
     OR right(p_path, 1) = '/'
     OR p_path ~* '(^|/)\.env($|\.)'
     OR p_path ~* '(^|/)(secrets?|credentials?)(\.|/|$)'
     OR p_path ~* '\.(pem|key|p12|pfx)$' THEN
    RAISE EXCEPTION 'EXECUTION_TASK_FILE_PATH_NOT_ALLOWED';
  END IF;

  RETURN QUERY
  SELECT project_file.path, project_file.content, project_file.version
  FROM public.agent_execution_sessions AS session
  JOIN public.agent_projects AS project
    ON project.id = session.project_id
   AND project.user_id = session.user_id
  JOIN public.agent_tasks AS task
    ON task.project_id = session.project_id
   AND task.user_id = session.user_id
  JOIN public.agent_project_files AS project_file
    ON project_file.project_id = session.project_id
   AND project_file.user_id = session.user_id
  WHERE session.id = p_session_id
    AND session.user_id = owner_id
    AND session.status = 'running'
    AND project.status = 'active'
    AND task.id = p_task_id
    AND task.status = 'claimed'
    AND task.assigned_to = 'chatgpt'
    AND task.lease_owner = 'chatgpt'
    AND task.execution_session_id = session.id
    AND task.lease_expires_at > clock_timestamp()
    AND task.id = ANY(session.current_wave)
    AND project_file.path = p_path
    AND project_file.is_current
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'EXECUTION_TASK_FILE_NOT_FOUND_OR_LEASE_INVALID';
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.read_agent_execution_task_project_file(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.read_agent_execution_task_project_file(uuid, uuid, text) TO authenticated;
