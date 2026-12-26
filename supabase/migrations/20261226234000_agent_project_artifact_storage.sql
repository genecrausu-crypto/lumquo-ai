INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'agent-project-artifacts',
  'agent-project-artifacts',
  false,
  10485760,
  ARRAY[
    'text/plain', 'text/markdown', 'application/pdf', 'application/json',
    'application/zip', 'text/csv', 'application/xml', 'text/html',
    'text/css', 'text/javascript', 'text/x-python'
  ]
)
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  public = false,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

GRANT SELECT ON storage.objects TO authenticated;

DROP POLICY IF EXISTS "Users read their own project artifact uploads" ON storage.objects;
CREATE POLICY "Users read their own project artifact uploads"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'agent-project-artifacts'
    AND (storage.foldername(name))[1] = (select auth.uid())::text
  );
