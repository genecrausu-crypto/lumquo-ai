-- Structured project requirements are editable while a project is active.
-- Decisions are append-only: a changed decision is recorded as a new decision that
-- supersedes the earlier one rather than rewriting the historical record.

CREATE TABLE public.agent_project_requirements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 200),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 6000),
  category text NOT NULL DEFAULT 'functional'
    CHECK (category IN (
      'functional', 'non_functional', 'technical', 'design', 'security',
      'accessibility', 'performance', 'content', 'constraint'
    )),
  priority text NOT NULL DEFAULT 'should'
    CHECK (priority IN ('must', 'should', 'could', 'wont')),
  status text NOT NULL DEFAULT 'proposed'
    CHECK (status IN ('proposed', 'accepted', 'in_progress', 'satisfied', 'rejected', 'deferred')),
  acceptance_criteria text[] NOT NULL DEFAULT '{}'
    CHECK (cardinality(acceptance_criteria) <= 20),
  created_by text NOT NULL DEFAULT 'human'
    CHECK (created_by IN ('human', 'chatgpt', 'lumquo', 'system')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (project_id, user_id)
    REFERENCES public.agent_projects (id, user_id) ON DELETE CASCADE
);

CREATE INDEX agent_project_requirements_project_status_idx
  ON public.agent_project_requirements (project_id, status, priority, created_at);

CREATE INDEX agent_project_requirements_user_project_idx
  ON public.agent_project_requirements (user_id, project_id, updated_at DESC);

ALTER TABLE public.agent_project_requirements ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users read their own project requirements"
  ON public.agent_project_requirements FOR SELECT TO authenticated
  USING ((select auth.uid()) = user_id);

CREATE POLICY "Users create their own project requirements"
  ON public.agent_project_requirements FOR INSERT TO authenticated
  WITH CHECK ((select auth.uid()) = user_id);

CREATE POLICY "Users update their own project requirements"
  ON public.agent_project_requirements FOR UPDATE TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

REVOKE ALL ON TABLE public.agent_project_requirements FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.agent_project_requirements TO authenticated;
GRANT ALL ON TABLE public.agent_project_requirements TO service_role;

CREATE TRIGGER agent_project_requirements_require_active_project
  BEFORE INSERT OR UPDATE ON public.agent_project_requirements
  FOR EACH ROW EXECUTE FUNCTION public.require_active_agent_project();

CREATE OR REPLACE FUNCTION public.touch_agent_project_requirement()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
BEGIN
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.touch_agent_project_requirement() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER agent_project_requirements_touch_updated_at
  BEFORE UPDATE ON public.agent_project_requirements
  FOR EACH ROW EXECUTE FUNCTION public.touch_agent_project_requirement();


CREATE TABLE public.agent_project_decisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 200),
  decision text NOT NULL CHECK (char_length(btrim(decision)) BETWEEN 1 AND 6000),
  rationale text NOT NULL DEFAULT '' CHECK (char_length(rationale) <= 6000),
  alternatives text[] NOT NULL DEFAULT '{}'
    CHECK (cardinality(alternatives) <= 12),
  supersedes_id uuid,
  created_by text NOT NULL DEFAULT 'human'
    CHECK (created_by IN ('human', 'chatgpt', 'lumquo', 'system')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (project_id, user_id)
    REFERENCES public.agent_projects (id, user_id) ON DELETE CASCADE,
  UNIQUE (id, project_id, user_id),
  FOREIGN KEY (supersedes_id, project_id, user_id)
    REFERENCES public.agent_project_decisions (id, project_id, user_id),
  UNIQUE (supersedes_id)
);

CREATE INDEX agent_project_decisions_project_created_idx
  ON public.agent_project_decisions (project_id, created_at DESC);

ALTER TABLE public.agent_project_decisions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users read their own project decisions"
  ON public.agent_project_decisions FOR SELECT TO authenticated
  USING ((select auth.uid()) = user_id);

CREATE POLICY "Users create their own project decisions"
  ON public.agent_project_decisions FOR INSERT TO authenticated
  WITH CHECK ((select auth.uid()) = user_id);

-- No UPDATE or DELETE privileges/policies for authenticated users: decisions are immutable.
REVOKE ALL ON TABLE public.agent_project_decisions FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.agent_project_decisions TO authenticated;
GRANT ALL ON TABLE public.agent_project_decisions TO service_role;

CREATE TRIGGER agent_project_decisions_require_active_project
  BEFORE INSERT ON public.agent_project_decisions
  FOR EACH ROW EXECUTE FUNCTION public.require_active_agent_project();
