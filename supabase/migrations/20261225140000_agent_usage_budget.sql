-- Server-controlled usage budgets and atomic reservations for paid AI/build jobs.
-- All limits default to zero and disabled: no worker can spend until an operator
-- explicitly provisions a budget for that user.

CREATE TABLE public.agent_usage_budgets (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT false,
  per_run_limit_micro_usd bigint NOT NULL DEFAULT 0 CHECK (per_run_limit_micro_usd >= 0),
  daily_limit_micro_usd bigint NOT NULL DEFAULT 0 CHECK (daily_limit_micro_usd >= 0),
  monthly_limit_micro_usd bigint NOT NULL DEFAULT 0 CHECK (monthly_limit_micro_usd >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (enabled = false)
    OR (
      per_run_limit_micro_usd > 0
      AND daily_limit_micro_usd >= per_run_limit_micro_usd
      AND monthly_limit_micro_usd >= daily_limit_micro_usd
    )
  )
);

CREATE TABLE public.agent_usage_reservations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  project_id uuid,
  task_id uuid,
  provider text NOT NULL CHECK (provider IN ('openrouter', 'vercel_sandbox', 'other')),
  operation text NOT NULL CHECK (operation IN ('text_generation', 'code_generation', 'sandbox_build', 'media_generation', 'other')),
  idempotency_key text NOT NULL CHECK (char_length(btrim(idempotency_key)) BETWEEN 8 AND 160),
  status text NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved', 'settled', 'released')),
  reserved_micro_usd bigint NOT NULL CHECK (reserved_micro_usd > 0),
  actual_micro_usd bigint NOT NULL DEFAULT 0 CHECK (actual_micro_usd >= 0),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  settled_at timestamptz,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metadata) = 'object'),
  UNIQUE (user_id, idempotency_key),
  FOREIGN KEY (project_id, user_id)
    REFERENCES public.agent_projects (id, user_id) ON DELETE CASCADE,
  FOREIGN KEY (task_id, project_id, user_id)
    REFERENCES public.agent_tasks (id, project_id, user_id) ON DELETE CASCADE,
  CHECK (
    (status = 'reserved' AND settled_at IS NULL)
    OR (status <> 'reserved' AND settled_at IS NOT NULL)
  )
);

CREATE INDEX agent_usage_reservations_user_created_idx
  ON public.agent_usage_reservations (user_id, created_at DESC);
CREATE INDEX agent_usage_reservations_expiry_idx
  ON public.agent_usage_reservations (expires_at)
  WHERE status = 'reserved';

ALTER TABLE public.agent_usage_budgets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_usage_reservations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own usage budget"
  ON public.agent_usage_budgets FOR SELECT TO authenticated
  USING ((select auth.uid()) = user_id);

CREATE POLICY "Users can view their own usage reservations"
  ON public.agent_usage_reservations FOR SELECT TO authenticated
  USING ((select auth.uid()) = user_id);

GRANT SELECT ON public.agent_usage_budgets TO authenticated;
GRANT SELECT ON public.agent_usage_reservations TO authenticated;
GRANT ALL ON public.agent_usage_budgets TO service_role;
GRANT ALL ON public.agent_usage_reservations TO service_role;

CREATE OR REPLACE FUNCTION public.reserve_agent_usage(
  p_user_id uuid,
  p_project_id uuid,
  p_task_id uuid,
  p_provider text,
  p_operation text,
  p_reserved_micro_usd bigint,
  p_idempotency_key text,
  p_ttl_seconds integer DEFAULT 900
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $reserve$
DECLARE
  budget public.agent_usage_budgets%ROWTYPE;
  existing public.agent_usage_reservations%ROWTYPE;
  daily_committed bigint;
  monthly_committed bigint;
  reservation public.agent_usage_reservations%ROWTYPE;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'SERVICE_ROLE_REQUIRED';
  END IF;

  IF p_user_id IS NULL
    OR p_reserved_micro_usd <= 0
    OR p_reserved_micro_usd > 100000000
    OR p_ttl_seconds < 30
    OR p_ttl_seconds > 3600
    OR p_idempotency_key IS NULL
    OR char_length(btrim(p_idempotency_key)) NOT BETWEEN 8 AND 160
  THEN
    RAISE EXCEPTION 'INVALID_USAGE_RESERVATION';
  END IF;

  INSERT INTO public.agent_usage_budgets (user_id)
  VALUES (p_user_id)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT * INTO budget
  FROM public.agent_usage_budgets
  WHERE user_id = p_user_id
  FOR UPDATE;

  SELECT * INTO existing
  FROM public.agent_usage_reservations
  WHERE user_id = p_user_id
    AND idempotency_key = p_idempotency_key;

  IF FOUND THEN
    IF existing.reserved_micro_usd <> p_reserved_micro_usd
      OR existing.provider <> p_provider
      OR existing.operation <> p_operation
    THEN
      RAISE EXCEPTION 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST';
    END IF;
    IF existing.status = 'reserved' AND existing.expires_at > now() THEN
      RETURN jsonb_build_object(
        'reservation_id', existing.id,
        'status', existing.status,
        'reserved_micro_usd', existing.reserved_micro_usd,
        'idempotent_replay', true
      );
    END IF;
    RAISE EXCEPTION 'IDEMPOTENCY_KEY_ALREADY_CONSUMED';
  END IF;

  IF NOT budget.enabled
    OR budget.per_run_limit_micro_usd <= 0
    OR budget.daily_limit_micro_usd <= 0
    OR budget.monthly_limit_micro_usd <= 0
  THEN
    RAISE EXCEPTION 'USAGE_BUDGET_DISABLED';
  END IF;

  IF p_reserved_micro_usd > budget.per_run_limit_micro_usd THEN
    RAISE EXCEPTION 'PER_RUN_BUDGET_EXCEEDED';
  END IF;

  UPDATE public.agent_usage_reservations
  SET status = 'released',
      settled_at = now()
  WHERE user_id = p_user_id
    AND status = 'reserved'
    AND expires_at <= now();

  SELECT coalesce(sum(
    CASE WHEN status = 'reserved' THEN reserved_micro_usd ELSE actual_micro_usd END
  ), 0)::bigint
  INTO daily_committed
  FROM public.agent_usage_reservations
  WHERE user_id = p_user_id
    AND created_at >= date_trunc('day', now())
    AND status IN ('reserved', 'settled');

  SELECT coalesce(sum(
    CASE WHEN status = 'reserved' THEN reserved_micro_usd ELSE actual_micro_usd END
  ), 0)::bigint
  INTO monthly_committed
  FROM public.agent_usage_reservations
  WHERE user_id = p_user_id
    AND created_at >= date_trunc('month', now())
    AND status IN ('reserved', 'settled');

  IF daily_committed + p_reserved_micro_usd > budget.daily_limit_micro_usd THEN
    RAISE EXCEPTION 'DAILY_USAGE_BUDGET_EXCEEDED';
  END IF;
  IF monthly_committed + p_reserved_micro_usd > budget.monthly_limit_micro_usd THEN
    RAISE EXCEPTION 'MONTHLY_USAGE_BUDGET_EXCEEDED';
  END IF;

  INSERT INTO public.agent_usage_reservations (
    user_id, project_id, task_id, provider, operation,
    idempotency_key, reserved_micro_usd, expires_at
  )
  VALUES (
    p_user_id, p_project_id, p_task_id, p_provider, p_operation,
    p_idempotency_key, p_reserved_micro_usd,
    now() + make_interval(secs => p_ttl_seconds)
  )
  RETURNING * INTO reservation;

  RETURN jsonb_build_object(
    'reservation_id', reservation.id,
    'status', reservation.status,
    'reserved_micro_usd', reservation.reserved_micro_usd,
    'daily_remaining_micro_usd', budget.daily_limit_micro_usd - daily_committed - p_reserved_micro_usd,
    'monthly_remaining_micro_usd', budget.monthly_limit_micro_usd - monthly_committed - p_reserved_micro_usd,
    'idempotent_replay', false
  );
END;
$reserve$;

CREATE OR REPLACE FUNCTION public.settle_agent_usage(
  p_reservation_id uuid,
  p_actual_micro_usd bigint
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $settle$
DECLARE
  reservation public.agent_usage_reservations%ROWTYPE;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'SERVICE_ROLE_REQUIRED';
  END IF;
  IF p_actual_micro_usd < 0 OR p_actual_micro_usd > 1000000000 THEN
    RAISE EXCEPTION 'INVALID_ACTUAL_USAGE';
  END IF;

  UPDATE public.agent_usage_reservations
  SET status = 'settled',
      actual_micro_usd = p_actual_micro_usd,
      settled_at = now()
  WHERE id = p_reservation_id
    AND status = 'reserved'
  RETURNING * INTO reservation;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'RESERVATION_NOT_ACTIVE';
  END IF;

  RETURN jsonb_build_object(
    'reservation_id', reservation.id,
    'status', reservation.status,
    'reserved_micro_usd', reservation.reserved_micro_usd,
    'actual_micro_usd', reservation.actual_micro_usd,
    'over_budget', reservation.actual_micro_usd > reservation.reserved_micro_usd
  );
END;
$settle$;

CREATE OR REPLACE FUNCTION public.release_agent_usage(p_reservation_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $release$
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'SERVICE_ROLE_REQUIRED';
  END IF;

  UPDATE public.agent_usage_reservations
  SET status = 'released',
      settled_at = now()
  WHERE id = p_reservation_id
    AND status = 'reserved';

  RETURN FOUND;
END;
$release$;

REVOKE ALL ON FUNCTION public.reserve_agent_usage(uuid, uuid, uuid, text, text, bigint, text, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.settle_agent_usage(uuid, bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.release_agent_usage(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_agent_usage(uuid, uuid, uuid, text, text, bigint, text, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.settle_agent_usage(uuid, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_agent_usage(uuid) TO service_role;
