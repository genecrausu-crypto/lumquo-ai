ALTER TABLE public.videos
  ADD COLUMN title text,
  ADD COLUMN scene_count integer NOT NULL DEFAULT 1,
  ADD COLUMN scenes_done integer NOT NULL DEFAULT 0;
COMMENT ON COLUMN public.videos.job_id IS 'DEPRECATED: replaced by video_scenes.job_id';
COMMENT ON COLUMN public.videos.storage_path IS 'DEPRECATED: replaced by video_scenes.storage_path';

CREATE TABLE public.video_scenes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  video_id uuid NOT NULL REFERENCES public.videos(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  position integer NOT NULL,
  prompt text NOT NULL,
  status text NOT NULL DEFAULT 'queued',
  job_id text,
  storage_path text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (video_id, position)
);
CREATE INDEX video_scenes_user_idx ON public.video_scenes (user_id);
GRANT SELECT ON public.video_scenes TO authenticated;
GRANT ALL ON public.video_scenes TO service_role;
ALTER TABLE public.video_scenes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can view their own video scenes" ON public.video_scenes FOR SELECT TO authenticated USING (auth.uid() = user_id);