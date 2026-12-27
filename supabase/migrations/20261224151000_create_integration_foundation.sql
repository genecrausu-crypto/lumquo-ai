-- Secure metadata foundation for future OAuth and desktop/plugin connections.
-- Provider tokens are encrypted by the application before storage; never store plaintext secrets.
CREATE TABLE IF NOT EXISTS public.integration_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider ~ '^[a-z0-9][a-z0-9_-]{1,63}$'),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'connected', 'expired', 'error', 'disconnected')),
  account_label text,
  external_account_id text,
  scopes text[] NOT NULL DEFAULT '{}',
  encrypted_credentials bytea,
  credential_key_version integer,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metadata) = 'object'),
  connected_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, provider, external_account_id),
  CHECK ((encrypted_credentials IS NULL) = (credential_key_version IS NULL))
);

CREATE INDEX IF NOT EXISTS integration_connections_user_idx
  ON public.integration_connections (user_id, created_at DESC);

ALTER TABLE public.integration_connections ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.integration_connections FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.integration_connections TO service_role;

CREATE TABLE IF NOT EXISTS public.plugin_installations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  plugin_id text NOT NULL CHECK (plugin_id ~ '^[a-z0-9][a-z0-9_-]{1,63}$'),
  enabled boolean NOT NULL DEFAULT true,
  configuration jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(configuration) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, plugin_id)
);

CREATE INDEX IF NOT EXISTS plugin_installations_user_idx
  ON public.plugin_installations (user_id, plugin_id);

ALTER TABLE public.plugin_installations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.plugin_installations FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.plugin_installations TO service_role;
