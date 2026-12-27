UPDATE storage.buckets
SET public = false,
    file_size_limit = 52428800,
    allowed_mime_types = ARRAY['video/*']::text[]
WHERE id = 'videos';
