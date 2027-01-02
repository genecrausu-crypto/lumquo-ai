-- Enforce archived-project read-only semantics at the database boundary.
-- API guards improve UX, while these triggers protect direct Supabase/RPC writes too.
CREATE OR REPLACE FUNCTION public.require_active_agent_project()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  project_status text;
BEGIN
  SELECT status
  INTO project_status
  FROM public.agent_projects
  WHERE id = NEW.project_id
    AND user_id = NEW.user_id;

  IF project_status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'ARCHIVED_PROJECT_READ_ONLY';
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.require_active_agent_project() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER agent_tasks_require_active_project
  BEFORE INSERT OR UPDATE ON public.agent_tasks
  FOR EACH ROW EXECUTE FUNCTION public.require_active_agent_project();

CREATE TRIGGER agent_task_dependencies_require_active_project
  BEFORE INSERT OR UPDATE ON public.agent_task_dependencies
  FOR EACH ROW EXECUTE FUNCTION public.require_active_agent_project();

CREATE TRIGGER agent_artifacts_require_active_project
  BEFORE INSERT OR UPDATE ON public.agent_artifacts
  FOR EACH ROW EXECUTE FUNCTION public.require_active_agent_project();

CREATE TRIGGER agent_project_files_require_active_project
  BEFORE INSERT OR UPDATE ON public.agent_project_files
  FOR EACH ROW EXECUTE FUNCTION public.require_active_agent_project();

CREATE TRIGGER agent_task_events_require_active_project
  BEFORE INSERT OR UPDATE ON public.agent_task_events
  FOR EACH ROW EXECUTE FUNCTION public.require_active_agent_project();

-- Claim RPCs quietly return no task for archived projects rather than attempting an update.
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
AS $lumquo$
  UPDATE public.agent_tasks
  SET status = 'claimed',
      lease_owner = 'lumquo',
      lease_expires_at = now() + make_interval(secs => least(greatest(p_lease_seconds, 30), 3600)),
      updated_at = now()
  WHERE id = p_task_id
    AND user_id = (select auth.uid())
    AND assigned_to = 'lumquo'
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
$lumquo$;


-- Prevent direct edits to the project record while archived. Changing status back to
-- active is the deliberate restore action and may be combined with updated metadata.
CREATE OR REPLACE FUNCTION public.prevent_archived_agent_project_edits()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
BEGIN
  IF OLD.status = 'archived'
     AND NEW.status <> 'active'
     AND (
       OLD.title IS DISTINCT FROM NEW.title
       OR OLD.description IS DISTINCT FROM NEW.description
       OR OLD.metadata IS DISTINCT FROM NEW.metadata
     ) THEN
    RAISE EXCEPTION 'ARCHIVED_PROJECT_READ_ONLY';
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.prevent_archived_agent_project_edits() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER agent_projects_prevent_archived_edits
  BEFORE UPDATE OF title, description, metadata
  ON public.agent_projects
  FOR EACH ROW EXECUTE FUNCTION public.prevent_archived_agent_project_edits();
