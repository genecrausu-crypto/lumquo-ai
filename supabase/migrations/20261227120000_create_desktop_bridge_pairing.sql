-- Secure, project-scoped device pairing foundation for the Lumquo desktop bridge.
-- This migration creates storage only; it does not issue credentials or enable a bridge.
-- Raw pairing secrets and device credentials must never be persisted.

CREATE TABLE public.desktop_pairing_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  project_id uuid NOT NULL,
  challenge_hash bytea NOT NULL UNIQUE CHECK (octet_length(challenge_hash) = 32),
  device_label text NOT NULL CHECK (char_length(btrim(device_label)) BETWEEN 1 AND 80),
  requested_scopes text[] NOT NULL
    CHECK (
      cardinality(requested_scopes) BETWEEN 1 AND 4
      AND requested_scopes <@ ARRAY['scene:read', 'scene:write', 'artifact:read', 'artifact:write']::text[]
    ),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (project_id, user_id)
    REFERENCES public.agent_projects (id, user_id) ON DELETE CASCADE,
  CHECK (expires_at > created_at),
  CHECK (consumed_at IS NULL OR consumed_at <= expires_at)
);

CREATE INDEX desktop_pairing_challenges_user_expiry_idx
  ON public.desktop_pairing_challenges (user_id, expires_at DESC);
CREATE INDEX desktop_pairing_challenges_expiry_idx
  ON public.desktop_pairing_challenges (expires_at)
  WHERE consumed_at IS NULL;

CREATE TABLE public.desktop_bridge_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  project_id uuid NOT NULL,
  label text NOT NULL CHECK (char_length(btrim(label)) BETWEEN 1 AND 80),
  credential_hash bytea NOT NULL UNIQUE CHECK (octet_length(credential_hash) = 32),
  scopes text[] NOT NULL
    CHECK (
      cardinality(scopes) BETWEEN 1 AND 4
      AND scopes <@ ARRAY['scene:read', 'scene:write', 'artifact:read', 'artifact:write']::text[]
    ),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked', 'expired')),
  expires_at timestamptz NOT NULL,
  last_seen_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (project_id, user_id)
    REFERENCES public.agent_projects (id, user_id) ON DELETE CASCADE,
  CHECK ((status = 'revoked') = (revoked_at IS NOT NULL)),
  CHECK (expires_at > created_at),
  CHECK (last_seen_at IS NULL OR last_seen_at >= created_at)
);

CREATE INDEX desktop_bridge_devices_project_status_idx
  ON public.desktop_bridge_devices (project_id, user_id, status, created_at DESC);
CREATE INDEX desktop_bridge_devices_expiry_idx
  ON public.desktop_bridge_devices (expires_at)
  WHERE status = 'active';

CREATE TABLE public.desktop_bridge_device_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  project_id uuid NOT NULL,
  device_id uuid,
  event_type text NOT NULL CHECK (
    event_type IN (
      'paired', 'authenticated', 'revoked', 'expired',
      'artifact_uploaded', 'artifact_downloaded',
      'scene_plan_received', 'scene_plan_sent', 'permission_denied'
    )
  ),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (project_id, user_id)
    REFERENCES public.agent_projects (id, user_id) ON DELETE CASCADE,
  FOREIGN KEY (device_id)
    REFERENCES public.desktop_bridge_devices (id) ON DELETE SET NULL
);

CREATE INDEX desktop_bridge_device_events_project_created_idx
  ON public.desktop_bridge_device_events (project_id, user_id, created_at DESC);

ALTER TABLE public.desktop_pairing_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.desktop_bridge_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.desktop_bridge_device_events ENABLE ROW LEVEL SECURITY;

-- Only trusted server code may create/consume challenges or authenticate/revoke devices.
REVOKE ALL ON TABLE public.desktop_pairing_challenges,
  public.desktop_bridge_devices, public.desktop_bridge_device_events
  FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.desktop_pairing_challenges,
  public.desktop_bridge_devices TO service_role;
GRANT SELECT, INSERT ON TABLE public.desktop_bridge_device_events TO service_role;

-- Do not allow service-role callers to mutate audit history after insertion.
REVOKE UPDATE, DELETE ON TABLE public.desktop_bridge_device_events FROM service_role;

COMMENT ON TABLE public.desktop_pairing_challenges IS
  'Short-lived, one-use pairing challenges. Store only SHA-256 hashes of high-entropy challenge secrets.';
COMMENT ON TABLE public.desktop_bridge_devices IS
  'Project-scoped desktop bridge identities. Store only SHA-256 hashes of high-entropy device credentials.';
COMMENT ON TABLE public.desktop_bridge_device_events IS
  'Append-only audit events for desktop bridge pairing, access, transfers and revocation. Never store credentials or file contents here.';
