-- Authenticated entry points for creating and listing project-scoped desktop devices.
-- No direct table grants are added; all functions return only the caller's own metadata.

CREATE OR REPLACE FUNCTION public.create_desktop_bridge_pairing_challenge(
  p_project_id uuid,
  p_challenge_hash bytea,
  p_device_label text,
  p_requested_scopes text[]
)
RETURNS TABLE(project_id uuid, device_label text, requested_scopes text[], expires_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_user_id uuid := (SELECT auth.uid());
  v_now timestamptz := clock_timestamp();
BEGIN
  IF v_user_id IS NULL
     OR p_project_id IS NULL
     OR p_challenge_hash IS NULL OR octet_length(p_challenge_hash) <> 32
     OR p_device_label IS NULL OR char_length(btrim(p_device_label)) NOT BETWEEN 1 AND 80
     OR p_requested_scopes IS NULL
     OR cardinality(p_requested_scopes) NOT BETWEEN 1 AND 4
     OR cardinality(p_requested_scopes) <> (
       SELECT count(DISTINCT requested_scope)
       FROM unnest(p_requested_scopes) AS requested(requested_scope)
     )
     OR NOT (p_requested_scopes <@ ARRAY['scene:read', 'scene:write', 'artifact:read', 'artifact:write']::text[]) THEN
    RAISE EXCEPTION 'DESKTOP_PAIRING_INVALID_REQUEST';
  END IF;

  PERFORM 1 FROM public.agent_projects
  WHERE id = p_project_id AND user_id = v_user_id AND status = 'active'
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'AGENT_PROJECT_NOT_FOUND'; END IF;

  DELETE FROM public.desktop_pairing_challenges AS challenge
  WHERE challenge.user_id = v_user_id AND challenge.project_id = p_project_id
    AND (challenge.expires_at <= v_now OR challenge.consumed_at IS NOT NULL);

  IF (SELECT count(*) FROM public.desktop_pairing_challenges AS challenge
      WHERE challenge.user_id = v_user_id AND challenge.project_id = p_project_id) >= 5 THEN
    RAISE EXCEPTION 'DESKTOP_PAIRING_RATE_LIMITED';
  END IF;

  INSERT INTO public.desktop_pairing_challenges (
    user_id, project_id, challenge_hash, device_label, requested_scopes, expires_at
  ) VALUES (
    v_user_id, p_project_id, p_challenge_hash, btrim(p_device_label), p_requested_scopes,
    v_now + interval '10 minutes'
  );

  RETURN QUERY SELECT p_project_id, btrim(p_device_label), p_requested_scopes, v_now + interval '10 minutes';
END;
$function$;

CREATE OR REPLACE FUNCTION public.list_desktop_bridge_devices(p_project_id uuid)
RETURNS TABLE(device_id uuid, project_id uuid, label text, scopes text[], status text, expires_at timestamptz, last_seen_at timestamptz, created_at timestamptz)
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT d.id, d.project_id, d.label, d.scopes,
         CASE WHEN d.status = 'active' AND d.expires_at <= now() THEN 'expired' ELSE d.status END,
         d.expires_at, d.last_seen_at, d.created_at
  FROM public.desktop_bridge_devices AS d
  JOIN public.agent_projects AS p ON p.id = d.project_id AND p.user_id = auth.uid()
  WHERE d.project_id = p_project_id AND d.user_id = auth.uid()
  ORDER BY d.created_at DESC
  LIMIT 50;
$function$;

REVOKE ALL ON FUNCTION public.create_desktop_bridge_pairing_challenge(uuid, bytea, text, text[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_desktop_bridge_devices(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_desktop_bridge_pairing_challenge(uuid, bytea, text, text[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_desktop_bridge_devices(uuid) TO authenticated;

COMMENT ON FUNCTION public.create_desktop_bridge_pairing_challenge(uuid, bytea, text, text[]) IS
  'Creates a ten-minute project-bound pairing challenge for an authenticated project owner, with a small pending-challenge cap.';
COMMENT ON FUNCTION public.list_desktop_bridge_devices(uuid) IS
  'Lists only non-secret desktop device metadata for a project owned by the authenticated user.';
