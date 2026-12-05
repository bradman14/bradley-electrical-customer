/*
# Reference default, storage policies, and column-level write security

1. Modified Tables
- `service_requests`: the `reference` column now gets a database-generated default
  (BO- followed by 6 random characters), so customers can submit a request without
  supplying a reference themselves.
  - UPDATE privileges for anon/authenticated are narrowed to only the columns a
    customer may edit (their own details, description, photos, GPS). Business fields
    (status, electrician_name, reference, access_token) can no longer be written
    directly by the customer app.
  - The INSERT policy now also requires a new request to start in the
    'received' state with no electrician assigned, preventing forged status values.

2. Storage
- Creates a row-level security policy on the private `service-photos` bucket:
  a device may only upload into the folder named after a request whose
  `access_token` matches the `bo_access_token` request header. Uploads into any
  other folder are rejected. No public read access.

3. Notes
- No existing data is changed or removed.
*/

ALTER TABLE service_requests ALTER COLUMN reference
  SET DEFAULT 'BO-' || upper(substr(md5(gen_random_uuid()::text), 1, 6));

REVOKE UPDATE ON service_requests FROM anon, authenticated;
GRANT UPDATE (customer_name, customer_phone, service, property_type, location, description, photo_paths, customer_lat, customer_lng)
  ON service_requests TO anon, authenticated;

DROP POLICY IF EXISTS "token_insert_own_request" ON service_requests;
CREATE POLICY "token_insert_own_request" ON service_requests
FOR INSERT TO anon, authenticated
WITH CHECK (
  access_token = current_setting('request.headers', true)::json->>'bo_access_token'
  AND length(access_token) >= 32
  AND status = 'received'
  AND electrician_name IS NULL
);

DROP POLICY IF EXISTS "customers_upload_own_photos" ON storage.objects;
CREATE POLICY "customers_upload_own_photos" ON storage.objects
FOR INSERT TO anon, authenticated
WITH CHECK (
  bucket_id = 'service-photos'
  AND EXISTS (
    SELECT 1 FROM service_requests r
    WHERE r.access_token = current_setting('request.headers', true)::json->>'bo_access_token'
    AND (storage.foldername(name))[1] = r.id::text
  )
);