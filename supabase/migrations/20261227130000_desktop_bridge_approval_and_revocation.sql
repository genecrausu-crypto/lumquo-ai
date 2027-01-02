-- Atomic, user-approved pairing and device revocation.
-- These SECURITY DEFINER functions expose only narrow, project-scoped operations;
-- callers never receive table access or the stored credential hash.

CREATE OR REPLACE FUNCTION public.approve_desktop_bridge_pairing(
  p_challenge_hash bytea,
  p_credential_hash bytea,
  p_approved_scopes text[],
  p_device_expires_at timestamptz
)
RETURNS TABLE(device_id uuid, project_id uuid, label text, scopes text[], expires_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_user_id uuid := (SELECT auth.uid());
  v_challenge public.desktop_pairing_challenges%ROWTYPE;
  v_device_id uuid;
  v_now timestamptz := clock_timestamp();
BEGIN
  IF v_user_id IS NULL
     OR p_challenge_hash IS NULL OR octet_length(p_challenge_hash) <> 32
     OR p_credential_hash IS NULL OR octet_length(p_credential_hash) <> 32
     OR p_approved_scopes IS NULL
     OR cardinality(p_approved_scopes) NOT BETWEEN 1 AND 4
     OR cardinality(p_approved_scopes) <> (
       SELECT count(DISTINCT requested_scope)
       FROM unnest(p_approved_scopes) AS requested(requested_scope)
     )
     OR NOT (p_approved_scopes <@ ARRAY['scene:read', 'scene:write', 'artifact:read', 'artifact:write']::text[])
     OR p_device_expires_at IS NULL
     OR p_device_expires_at <= v_now
     OR p_device_expires_at > v_now + interval '30 days' THEN
    RAISE EXCEPTION 'DESKTOP_PAIRING_INVALID_REQUEST';
  END IF;

  SELECT *
  INTO v_challenge
  FROM public.desktop_pairing_challenges
  WHERE challenge_hash = p_challenge_hash
    AND user_id = v_user_id
  FOR UPDATE;

  IF NOT FOUND OR v_challenge.consumed_at IS NOT NULL OR v_challenge.expires_at <= v_now THEN
    RAISE EXCEPTION 'DESKTOP_PAIRING_CHALLENGE_INVALID';
  END IF;

  IF NOT (p_approved_scopes <@ v_challenge.requested_scopes) THEN
    RAISE EXCEPTION 'DESKTOP_PAIRING_SCOPE_ESCALATION';
  END IF;

  PERFORM 1
  FROM public.agent_projects
  WHERE id = v_challenge.project_id
    AND user_id = v_user_id
    AND status = 'active'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'AGENT_PROJECT_NOT_FOUND';
  END IF;

  UPDATE public.desktop_pairing_challenges AS challenge
  SET consumed_at = v_now
  WHERE challenge.id = v_challenge.id
    AND challenge.consumed_at IS NULL
    AND challenge.expires_at > v_now;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'DESKTOP_PAIRING_CHALLENGE_INVALID';
  END IF;

  INSERT INTO public.desktop_bridge_devices (
    user_id, project_id, label, credential_hash, scopes, expires_at
  )
  VALUES (
    v_user_id, v_challenge.project_id, v_challenge.device_label,
    p_credential_hash, p_approved_scopes, p_device_expires_at
  )
  RETURNING id INTO v_device_id;

  INSERT INTO public.desktop_bridge_device_events (
    user_id, project_id, device_id, event_type, metadata
  )
  VALUES (
    v_user_id, v_challenge.project_id, v_device_id, 'paired',
    jsonb_build_object('scope_count', cardinality(p_approved_scopes), 'credential_storage', 'hash_only')
  );

  RETURN QUERY
  SELECT d.id, d.project_id, d.label, d.scopes, d.expires_at
  FROM public.desktop_bridge_devices AS d
  WHERE d.id = v_device_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.revoke_desktop_bridge_device(p_device_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_user_id uuid := (SELECT auth.uid());
  v_device public.desktop_bridge_devices%ROWTYPE;
BEGIN
  IF v_user_id IS NULL OR p_device_id IS NULL THEN
    RAISE EXCEPTION 'DESKTOP_DEVICE_NOT_FOUND';
  END IF;

  SELECT *
  INTO v_device
  FROM public.desktop_bridge_devices
  WHERE id = p_device_id AND user_id = v_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'DESKTOP_DEVICE_NOT_FOUND';
  END IF;

  IF v_device.status = 'revoked' THEN
    RETURN false;
  END IF;

  UPDATE public.desktop_bridge_devices
  SET status = 'revoked', revoked_at = clock_timestamp()
  WHERE id = p_device_id;

  INSERT INTO public.desktop_bridge_device_events (
    user_id, project_id, device_id, event_type, metadata
  )
  VALUES (
    v_user_id, v_device.project_id, p_device_id, 'revoked', '{}'::jsonb
  );

  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.approve_desktop_bridge_pairing(bytea, bytea, text[], timestamptz) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.revoke_desktop_bridge_device(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_desktop_bridge_pairing(bytea, bytea, text[], timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_desktop_bridge_device(uuid) TO authenticated;

COMMENT ON FUNCTION public.approve_desktop_bridge_pairing(bytea, bytea, text[], timestamptz) IS
  'Atomically consumes a short-lived pairing challenge and issues one project-scoped device identity after explicit authenticated-user approval.';
COMMENT ON FUNCTION public.revoke_desktop_bridge_device(uuid) IS
  'Immediately revokes a device owned by the authenticated user and appends an immutable audit event.';
