-- Shared, per-user workspace for Lumquo and connected AI collaborators.
-- Files remain in private storage; this table stores references and metadata only.

CREATE TABLE public.agent_projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 160),
  description text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, user_id)
);

CREATE INDEX agent_projects_user_updated_idx
  ON public.agent_projects (user_id, updated_at DESC);

CREATE TABLE public.agent_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 200),
  description text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'claimed', 'in_progress', 'blocked', 'review', 'completed', 'cancelled')),
  assigned_to text NOT NULL DEFAULT 'lumquo'
    CHECK (assigned_to IN ('lumquo', 'chatgpt', 'browser', 'coding', 'design', 'research', 'qa', 'human')),
  priority smallint NOT NULL DEFAULT 3 CHECK (priority BETWEEN 0 AND 5),
  input jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(input) = 'object'),
  output jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(output) = 'object'),
  lease_owner text CHECK (lease_owner IS NULL OR lease_owner IN ('lumquo', 'chatgpt', 'browser')),
  lease_expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, project_id, user_id),
  FOREIGN KEY (project_id, user_id)
    REFERENCES public.agent_projects (id, user_id) ON DELETE CASCADE,
  CHECK ((lease_owner IS NULL) = (lease_expires_at IS NULL))
);

CREATE INDEX agent_tasks_project_status_priority_idx
  ON public.agent_tasks (project_id, status, priority DESC, created_at);
CREATE INDEX agent_tasks_user_assignee_idx
  ON public.agent_tasks (user_id, assigned_to, status, updated_at DESC);

CREATE TABLE public.agent_task_dependencies (
  project_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  task_id uuid NOT NULL,
  depends_on_task_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (task_id, depends_on_task_id),
  CHECK (task_id <> depends_on_task_id),
  FOREIGN KEY (task_id, project_id, user_id)
    REFERENCES public.agent_tasks (id, project_id, user_id) ON DELETE CASCADE,
  FOREIGN KEY (depends_on_task_id, project_id, user_id)
    REFERENCES public.agent_tasks (id, project_id, user_id) ON DELETE CASCADE
);

CREATE INDEX agent_task_dependencies_project_idx
  ON public.agent_task_dependencies (project_id, user_id);

CREATE TABLE public.agent_artifacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL,
  task_id uuid,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 240),
  kind text NOT NULL DEFAULT 'other'
    CHECK (kind IN ('source', 'document', 'image', 'video', 'audio', 'build', 'other')),
  media_type text,
  storage_path text,
  external_url text,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  checksum text,
  created_by text NOT NULL DEFAULT 'lumquo'
    CHECK (created_by IN ('lumquo', 'chatgpt', 'browser', 'human', 'system')),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (project_id, user_id)
    REFERENCES public.agent_projects (id, user_id) ON DELETE CASCADE,
  FOREIGN KEY (task_id, project_id, user_id)
    REFERENCES public.agent_tasks (id, project_id, user_id) ON DELETE CASCADE,
  CHECK (num_nonnulls(storage_path, external_url) = 1),
  CHECK (storage_path IS NULL OR storage_path LIKE user_id::text || '/%')
);

CREATE INDEX agent_artifacts_project_created_idx
  ON public.agent_artifacts (project_id, created_at DESC);
CREATE INDEX agent_artifacts_task_idx
  ON public.agent_artifacts (task_id, created_at DESC)
  WHERE task_id IS NOT NULL;

CREATE TABLE public.agent_task_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL,
  task_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  actor text NOT NULL CHECK (actor IN ('lumquo', 'chatgpt', 'browser', 'human', 'system')),
  event_type text NOT NULL
    CHECK (event_type IN ('created', 'claimed', 'result_submitted', 'status_changed', 'dependency_added', 'artifact_added', 'note', 'reviewed', 'failed', 'cancelled')),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(payload) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (task_id, project_id, user_id)
    REFERENCES public.agent_tasks (id, project_id, user_id) ON DELETE CASCADE
);

CREATE INDEX agent_task_events_task_created_idx
  ON public.agent_task_events (task_id, created_at DESC);

ALTER TABLE public.agent_projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_task_dependencies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_artifacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_task_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users manage their own agent projects"
  ON public.agent_projects FOR ALL TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

CREATE POLICY "Users manage their own agent tasks"
  ON public.agent_tasks FOR ALL TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

CREATE POLICY "Users manage their own task dependencies"
  ON public.agent_task_dependencies FOR ALL TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

CREATE POLICY "Users manage their own agent artifacts"
  ON public.agent_artifacts FOR ALL TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

CREATE POLICY "Users read their own task events"
  ON public.agent_task_events FOR SELECT TO authenticated
  USING ((select auth.uid()) = user_id);

CREATE POLICY "Users append their own task events"
  ON public.agent_task_events FOR INSERT TO authenticated
  WITH CHECK ((select auth.uid()) = user_id);

REVOKE ALL ON TABLE public.agent_projects, public.agent_tasks,
  public.agent_task_dependencies, public.agent_artifacts, public.agent_task_events
  FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.agent_projects,
  public.agent_tasks, public.agent_task_dependencies, public.agent_artifacts
  TO authenticated;
GRANT SELECT, INSERT ON TABLE public.agent_task_events TO authenticated;
GRANT ALL ON TABLE public.agent_projects, public.agent_tasks,
  public.agent_task_dependencies, public.agent_artifacts, public.agent_task_events
  TO service_role;


-- Reject dependency cycles so a project cannot deadlock its own task graph.
CREATE OR REPLACE FUNCTION public.prevent_agent_task_dependency_cycles()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $trigger$
DECLARE
  creates_cycle boolean;
BEGIN
  WITH RECURSIVE dependency_chain(task_id) AS (
    SELECT NEW.depends_on_task_id
    UNION
    SELECT link.depends_on_task_id
    FROM public.agent_task_dependencies AS link
    JOIN dependency_chain AS chain ON link.task_id = chain.task_id
    WHERE link.project_id = NEW.project_id
      AND link.user_id = NEW.user_id
  )
  SELECT EXISTS (
    SELECT 1 FROM dependency_chain WHERE task_id = NEW.task_id
  ) INTO creates_cycle;

  IF creates_cycle THEN
    RAISE EXCEPTION 'Task dependency would create a cycle';
  END IF;

  RETURN NEW;
END;
$trigger$;

CREATE TRIGGER agent_task_dependencies_prevent_cycle
  BEFORE INSERT OR UPDATE OF task_id, depends_on_task_id
  ON public.agent_task_dependencies
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_agent_task_dependency_cycles();

REVOKE ALL ON FUNCTION public.prevent_agent_task_dependency_cycles() FROM PUBLIC, anon, authenticated;

-- Atomic task lease: only the connected user can claim a task assigned to ChatGPT.
-- SECURITY INVOKER keeps the caller's RLS policies in force.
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

REVOKE ALL ON FUNCTION public.claim_agent_task(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_agent_task(uuid, integer) TO authenticated;
