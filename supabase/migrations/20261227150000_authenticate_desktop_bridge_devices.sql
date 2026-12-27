CREATE OR REPLACE FUNCTION public.authenticate_desktop_bridge_device(p_credential_hash bytea)
RETURNS TABLE(device_id uuid,user_id uuid,project_id uuid,label text,scopes text[],expires_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_device public.desktop_bridge_devices%ROWTYPE;
  v_project_status text;
  v_now timestamptz := clock_timestamp();
BEGIN
  IF p_credential_hash IS NULL OR octet_length(p_credential_hash) <> 32 THEN RETURN; END IF;
  SELECT d.* INTO v_device FROM public.desktop_bridge_devices AS d
  WHERE d.credential_hash = p_credential_hash FOR UPDATE;
  IF NOT FOUND OR v_device.status <> 'active' OR v_device.revoked_at IS NOT NULL THEN RETURN; END IF;
  SELECT p.status INTO v_project_status FROM public.agent_projects AS p
  WHERE p.id = v_device.project_id AND p.user_id = v_device.user_id
  FOR SHARE;
  IF NOT FOUND OR v_project_status <> 'active' THEN RETURN; END IF;
  IF v_device.expires_at <= v_now THEN
    UPDATE public.desktop_bridge_devices SET status = 'expired'
    WHERE id = v_device.id AND status = 'active';
    IF FOUND THEN
      INSERT INTO public.desktop_bridge_device_events(user_id,project_id,device_id,event_type,metadata)
      VALUES(v_device.user_id,v_device.project_id,v_device.id,'expired',jsonb_build_object('reason','credential_expired'));
    END IF;
    RETURN;
  END IF;
  UPDATE public.desktop_bridge_devices SET last_seen_at = v_now WHERE id = v_device.id;
  RETURN QUERY SELECT v_device.id,v_device.user_id,v_device.project_id,v_device.label,v_device.scopes,v_device.expires_at;
END;
$function$;
REVOKE ALL ON FUNCTION public.authenticate_desktop_bridge_device(bytea) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.authenticate_desktop_bridge_device(bytea) TO service_role;
COMMENT ON FUNCTION public.authenticate_desktop_bridge_device(bytea) IS
'Validates a hashed desktop credential, active project, expiry and revocation on every request; returns only safe identity and scopes to trusted server code.';
