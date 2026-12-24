-- Preserve Supabase's authenticated audience while binding the token to Lumquo MCP.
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
      to_jsonb(array[
        'authenticated',
        'https://kmpiqiofyqbdstzonpce.supabase.co/functions/v1/mcp'
      ]),
      true
    );
  end if;

  return jsonb_build_object('claims', claims);
end;
$$;
