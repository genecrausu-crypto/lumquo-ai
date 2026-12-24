-- Bind OAuth-issued access tokens to the Lumquo MCP resource.
-- Supabase's OAuth server currently does not copy the RFC 8707 resource
-- parameter into the JWT audience automatically, so this hook supplies the
-- single canonical MCP audience only for OAuth authorization-code grants.
create or replace function public.custom_access_token_hook(event jsonb)
returns jsonb
language plpgsql
stable
as $$
declare
  claims jsonb;
begin
  claims := coalesce(event->'claims', '{}'::jsonb);

  if event->>'authentication_method' = 'oauth_provider/authorization_code' then
    claims := jsonb_set(
      claims,
      '{aud}',
      to_jsonb('https://kmpiqiofyqbdstzonpce.supabase.co/functions/v1/mcp'::text),
      true
    );
  end if;

  return jsonb_build_object('claims', claims);
end;
$$;

grant usage on schema public to supabase_auth_admin;
grant execute on function public.custom_access_token_hook(jsonb) to supabase_auth_admin;
revoke execute on function public.custom_access_token_hook(jsonb) from public, anon, authenticated;
