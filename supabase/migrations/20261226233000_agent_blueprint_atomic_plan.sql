-- Create a complete starter plan as one transaction. If any task or dependency
-- is invalid, PostgreSQL rolls back every task and audit event from this call.
CREATE OR REPLACE FUNCTION public.create_agent_blueprint_plan(
  p_project_id uuid,
  p_tasks jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_user_id uuid := (select auth.uid());
  v_project_status text;
  v_task_count integer;
  v_index integer;
  v_dependency_index integer;
  v_item jsonb;
  v_dependencies jsonb;
  v_dependency_text text;
  v_task_id uuid;
  v_task_ids uuid[] := ARRAY[]::uuid[];
  v_created_tasks jsonb := '[]'::jsonb;
  v_dependency_count integer := 0;
  v_title text;
  v_description text;
  v_assigned_to text;
  v_priority integer;
  v_output_mode text;
  v_specialist_role text;
  v_seen_dependencies integer[];
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AGENT_PROJECT_NOT_FOUND';
  END IF;

  IF jsonb_typeof(p_tasks) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'AGENT_BLUEPRINT_INVALID_PLAN';
  END IF;

  v_task_count := jsonb_array_length(p_tasks);
  IF v_task_count < 1 OR v_task_count > 30 THEN
    RAISE EXCEPTION 'AGENT_BLUEPRINT_INVALID_PLAN';
  END IF;

  -- Lock the parent so an archive operation cannot race plan creation.
  SELECT status
  INTO v_project_status
  FROM public.agent_projects
  WHERE id = p_project_id
    AND user_id = v_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'AGENT_PROJECT_NOT_FOUND';
  END IF;
  IF v_project_status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'ARCHIVED_PROJECT_READ_ONLY';
  END IF;

  -- Validate the complete graph before inserting its first row.
  FOR v_index IN 0..v_task_count - 1 LOOP
    v_item := p_tasks -> v_index;
    IF jsonb_typeof(v_item) IS DISTINCT FROM 'object'
       OR jsonb_typeof(v_item -> 'title') IS DISTINCT FROM 'string'
       OR jsonb_typeof(v_item -> 'description') IS DISTINCT FROM 'string'
       OR jsonb_typeof(v_item -> 'assigned_to') IS DISTINCT FROM 'string'
       OR jsonb_typeof(v_item -> 'priority') IS DISTINCT FROM 'number'
       OR jsonb_typeof(v_item -> 'output_mode') IS DISTINCT FROM 'string'
       OR jsonb_typeof(v_item -> 'specialist_role') IS DISTINCT FROM 'string'
       OR jsonb_typeof(v_item -> 'depends_on') IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION 'AGENT_BLUEPRINT_INVALID_TASK';
    END IF;

    v_title := v_item ->> 'title';
    v_description := v_item ->> 'description';
    v_assigned_to := v_item ->> 'assigned_to';
    v_priority := (v_item ->> 'priority')::integer;
    v_output_mode := v_item ->> 'output_mode';
    v_specialist_role := v_item ->> 'specialist_role';
    v_dependencies := v_item -> 'depends_on';

    IF char_length(btrim(v_title)) NOT BETWEEN 1 AND 200
       OR char_length(v_description) > 12000
       OR v_assigned_to NOT IN ('lumquo', 'chatgpt', 'human')
       OR v_priority NOT BETWEEN 0 AND 5
       OR v_output_mode NOT IN ('text', 'code')
       OR v_specialist_role NOT IN (
         'planner', 'writer', 'researcher', 'designer', 'illustrator',
         'architect', 'coder', 'audio_producer', 'video_editor',
         'integrator', 'qa', 'publisher', 'builder'
       )
       OR jsonb_array_length(v_dependencies) > 30 THEN
      RAISE EXCEPTION 'AGENT_BLUEPRINT_INVALID_TASK';
    END IF;

    v_seen_dependencies := ARRAY[]::integer[];
    FOR v_dependency_text IN SELECT jsonb_array_elements_text(v_dependencies) LOOP
      IF v_dependency_text !~ '^[0-9]+$' THEN
        RAISE EXCEPTION 'AGENT_BLUEPRINT_INVALID_DEPENDENCY';
      END IF;
      v_dependency_index := v_dependency_text::integer;
      IF v_dependency_index < 0 OR v_dependency_index >= v_index
         OR v_dependency_index = ANY(v_seen_dependencies) THEN
        RAISE EXCEPTION 'AGENT_BLUEPRINT_INVALID_DEPENDENCY';
      END IF;
      v_seen_dependencies := array_append(v_seen_dependencies, v_dependency_index);
    END LOOP;
  END LOOP;

  -- All task rows are inserted before dependency rows so foreign keys stay valid.
  FOR v_index IN 0..v_task_count - 1 LOOP
    v_item := p_tasks -> v_index;
    v_title := v_item ->> 'title';
    v_description := v_item ->> 'description';
    v_assigned_to := v_item ->> 'assigned_to';
    v_priority := (v_item ->> 'priority')::integer;
    v_output_mode := v_item ->> 'output_mode';
    v_specialist_role := v_item ->> 'specialist_role';

    INSERT INTO public.agent_tasks (
      project_id, user_id, title, description, assigned_to, priority, input
    )
    VALUES (
      p_project_id, v_user_id, v_title, v_description, v_assigned_to, v_priority,
      jsonb_build_object('output_mode', v_output_mode, 'specialist_role', v_specialist_role)
    )
    RETURNING id INTO v_task_id;

    v_task_ids := array_append(v_task_ids, v_task_id);
    v_created_tasks := v_created_tasks || jsonb_build_array(
      jsonb_build_object('id', v_task_id, 'title', v_title, 'assigned_to', v_assigned_to)
    );

    INSERT INTO public.agent_task_events (
      project_id, task_id, user_id, actor, event_type, payload
    )
    VALUES (
      p_project_id, v_task_id, v_user_id, 'human', 'created',
      jsonb_build_object('title', v_title, 'assigned_to', v_assigned_to, 'source', 'blueprint')
    );
  END LOOP;

  FOR v_index IN 0..v_task_count - 1 LOOP
    v_item := p_tasks -> v_index;
    v_dependencies := v_item -> 'depends_on';
    FOR v_dependency_text IN SELECT jsonb_array_elements_text(v_dependencies) LOOP
      v_dependency_index := v_dependency_text::integer;
      INSERT INTO public.agent_task_dependencies (
        project_id, user_id, task_id, depends_on_task_id
      )
      VALUES (
        p_project_id, v_user_id, v_task_ids[v_index + 1], v_task_ids[v_dependency_index + 1]
      );

      INSERT INTO public.agent_task_events (
        project_id, task_id, user_id, actor, event_type, payload
      )
      VALUES (
        p_project_id, v_task_ids[v_index + 1], v_user_id, 'human', 'dependency_added',
        jsonb_build_object('depends_on_task_id', v_task_ids[v_dependency_index + 1], 'source', 'blueprint')
      );
      v_dependency_count := v_dependency_count + 1;
    END LOOP;
  END LOOP;

  RETURN jsonb_build_object(
    'count', v_task_count,
    'dependency_count', v_dependency_count,
    'tasks', v_created_tasks
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.create_agent_blueprint_plan(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_agent_blueprint_plan(uuid, jsonb) TO authenticated;
