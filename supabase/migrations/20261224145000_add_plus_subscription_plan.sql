-- Add the Plus tier while preserving existing Free/Pro subscription rows.
ALTER TABLE public.subscriptions DROP CONSTRAINT IF EXISTS subscriptions_plan_check;
ALTER TABLE public.subscriptions
  ADD CONSTRAINT subscriptions_plan_check CHECK (plan IN ('standard', 'plus', 'premium'));
