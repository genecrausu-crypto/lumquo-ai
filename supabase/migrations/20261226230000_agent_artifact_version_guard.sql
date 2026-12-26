-- Artifact revision numbers are unique within a project and artifact name.
-- The API can retry a concurrent collision, while this index protects the data
-- even when two authenticated clients submit at the same time.
CREATE UNIQUE INDEX agent_artifacts_project_name_version_uidx
  ON public.agent_artifacts (project_id, name, version);
