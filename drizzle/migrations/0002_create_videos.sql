CREATE TABLE public.videos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  prompt text NOT NULL,
  style text NOT NULL,
  duration_seconds integer NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  job_id text,
  storage_path text,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX videos_user_created_idx ON public.videos (user_id, created_at DESC);
GRANT SELECT, DELETE ON public.videos TO authenticated;
GRANT ALL ON public.videos TO service_role;
ALTER TABLE public.videos ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can view their own videos" ON public.videos FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Users can delete their own videos" ON public.videos FOR DELETE TO authenticated USING (auth.uid() = user_id);