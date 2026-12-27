ALTER TABLE public.videos ADD COLUMN kind text NOT NULL DEFAULT 'ai';
ALTER TABLE public.videos ADD COLUMN storyboard jsonb;
ALTER TABLE public.videos ADD CONSTRAINT videos_kind_check CHECK (kind IN ('ai', 'animated'));