-- Reserve every task in an approved session plan from legacy, unscoped claim tools.
-- Also re-evaluate a plan when a previously blocked/review task is explicitly re-queued.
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
        AND public.agent_tasks.id = ANY(session.planned_task_ids)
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
        AND public.agent_tasks.id = ANY(session.planned_task_ids)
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

DROP TRIGGER IF EXISTS agent_tasks_advance_execution_session ON public.agent_tasks;

CREATE TRIGGER agent_tasks_advance_execution_session
  AFTER UPDATE OF status ON public.agent_tasks
  FOR EACH ROW
  WHEN (
    OLD.status IS DISTINCT FROM NEW.status
    AND (
      NEW.status IN ('completed', 'cancelled')
      OR (NEW.status = 'queued' AND OLD.status IN ('blocked', 'review'))
    )
  )
  EXECUTE FUNCTION public.advance_agent_execution_session_after_task_change();
