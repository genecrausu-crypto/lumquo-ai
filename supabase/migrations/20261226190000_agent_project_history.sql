-- Append-only history for project-level changes (memory, title, description and status).
-- Task-level execution history remains in agent_task_events.
CREATE TABLE public.agent_project_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  actor text NOT NULL CHECK (actor IN ('human', 'system')),
  event_type text NOT NULL CHECK (
    event_type IN ('created', 'memory_updated', 'updated', 'archived', 'restored')
  ),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(payload) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (project_id, user_id)
    REFERENCES public.agent_projects (id, user_id) ON DELETE CASCADE
);

CREATE INDEX agent_project_events_project_created_idx
  ON public.agent_project_events (project_id, created_at DESC);

ALTER TABLE public.agent_project_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users read their own project history"
  ON public.agent_project_events FOR SELECT TO authenticated
  USING ((select auth.uid()) = user_id);

REVOKE ALL ON TABLE public.agent_project_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.agent_project_events TO authenticated;
GRANT ALL ON TABLE public.agent_project_events TO service_role;

CREATE OR REPLACE FUNCTION public.record_agent_project_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  changed_fields text[] := ARRAY[]::text[];
  event_name text;
  event_actor text;
  event_payload jsonb;
BEGIN
  event_actor := CASE
    WHEN auth.uid() = NEW.user_id THEN 'human'
    ELSE 'system'
  END;

  IF TG_OP = 'INSERT' THEN
    event_name := 'created';
    event_payload := jsonb_build_object(
      'after', jsonb_build_object(
        'title', NEW.title,
        'description', NEW.description,
        'status', NEW.status,
        'metadata', NEW.metadata
      )
    );
  ELSE
    IF OLD.title IS DISTINCT FROM NEW.title THEN
      changed_fields := array_append(changed_fields, 'title');
    END IF;
    IF OLD.description IS DISTINCT FROM NEW.description THEN
      changed_fields := array_append(changed_fields, 'description');
    END IF;
    IF OLD.status IS DISTINCT FROM NEW.status THEN
      changed_fields := array_append(changed_fields, 'status');
    END IF;
    IF OLD.metadata IS DISTINCT FROM NEW.metadata THEN
      changed_fields := array_append(changed_fields, 'metadata');
    END IF;

    IF cardinality(changed_fields) = 0 THEN
      RETURN NEW;
    END IF;

    IF OLD.status <> 'archived' AND NEW.status = 'archived' THEN
      event_name := 'archived';
    ELSIF OLD.status = 'archived' AND NEW.status = 'active' THEN
      event_name := 'restored';
    ELSIF OLD.metadata IS DISTINCT FROM NEW.metadata
       OR OLD.description IS DISTINCT FROM NEW.description THEN
      event_name := 'memory_updated';
    ELSE
      event_name := 'updated';
    END IF;

    event_payload := jsonb_build_object(
      'changed_fields', to_jsonb(changed_fields),
      'before', jsonb_build_object(
        'title', OLD.title,
        'description', OLD.description,
        'status', OLD.status,
        'metadata', OLD.metadata
      ),
      'after', jsonb_build_object(
        'title', NEW.title,
        'description', NEW.description,
        'status', NEW.status,
        'metadata', NEW.metadata
      )
    );
  END IF;

  INSERT INTO public.agent_project_events (
    project_id, user_id, actor, event_type, payload, created_at
  )
  VALUES (NEW.id, NEW.user_id, event_actor, event_name, event_payload, clock_timestamp());

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.record_agent_project_event() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER agent_projects_record_history
  AFTER INSERT OR UPDATE OF title, description, status, metadata
  ON public.agent_projects
  FOR EACH ROW
  EXECUTE FUNCTION public.record_agent_project_event();
