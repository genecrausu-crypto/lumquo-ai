-- Restore an older project file revision by appending a new immutable version.
-- The old revision is retained; no accepted file content is overwritten.
CREATE OR REPLACE FUNCTION public.restore_agent_project_file(p_file_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  source_file public.agent_project_files%ROWTYPE;
  next_version integer;
  restored_file public.agent_project_files%ROWTYPE;
BEGIN
  SELECT * INTO source_file
  FROM public.agent_project_files
  WHERE id = p_file_id
    AND user_id = (select auth.uid())
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Project file revision is not available';
  END IF;

  PERFORM pg_advisory_xact_lock(
    hashtextextended(source_file.user_id::text || ':' || source_file.project_id::text, 0)
  );

  SELECT coalesce(max(version), 0) + 1 INTO next_version
  FROM public.agent_project_files
  WHERE project_id = source_file.project_id
    AND user_id = source_file.user_id
    AND path = source_file.path;

  UPDATE public.agent_project_files
  SET is_current = false
  WHERE project_id = source_file.project_id
    AND user_id = source_file.user_id
    AND path = source_file.path
    AND is_current;

  INSERT INTO public.agent_project_files (
    project_id, task_id, user_id, path, content, version, is_current
  )
  VALUES (
    source_file.project_id, source_file.task_id, source_file.user_id,
    source_file.path, source_file.content, next_version, true
  )
  RETURNING * INTO restored_file;

  INSERT INTO public.agent_task_events (
    project_id, task_id, user_id, actor, event_type, payload
  )
  VALUES (
    source_file.project_id, source_file.task_id, source_file.user_id, 'human',
    'artifact_added',
    jsonb_build_object(
      'file_id', restored_file.id,
      'path', restored_file.path,
      'version', restored_file.version,
      'restored_from_version', source_file.version
    )
  );

  RETURN jsonb_build_object(
    'id', restored_file.id,
    'project_id', restored_file.project_id,
    'task_id', restored_file.task_id,
    'path', restored_file.path,
    'version', restored_file.version,
    'restored_from_version', source_file.version,
    'is_current', restored_file.is_current,
    'created_at', restored_file.created_at
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.restore_agent_project_file(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.restore_agent_project_file(uuid) TO authenticated;
