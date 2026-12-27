-- Only terminal task transitions can complete or release a dependency wave.
-- Claims, renewals, review submissions and lease recovery must not upgrade a
-- shared session lock into an exclusive progression lock.
DROP TRIGGER IF EXISTS agent_tasks_advance_execution_session ON public.agent_tasks;

CREATE TRIGGER agent_tasks_advance_execution_session
  AFTER UPDATE OF status ON public.agent_tasks
  FOR EACH ROW
  WHEN (
    OLD.status IS DISTINCT FROM NEW.status
    AND NEW.status IN ('completed', 'cancelled')
  )
  EXECUTE FUNCTION public.advance_agent_execution_session_after_task_change();
