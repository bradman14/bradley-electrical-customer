/*
# Create customer app schema for B.O Electrical Solutions

1. New Tables
- `service_requests`: one row per customer job request.
  - `id` (uuid, primary key) - internal identifier.
  - `reference` (text, unique, not null) - short human-readable reference shown to customers, e.g. BO-XXXXXX.
  - `access_token` (text, unique, not null) - random secret that identifies the device/customer; also the namespace for uploaded photos.
  - `customer_name` (text, not null)
  - `customer_phone` (text, not null)
  - `service` (text, not null) - one of the ten B.O service names.
  - `property_type` (text, not null) - e.g. House, Apartment, Business, Other.
  - `location` (text, not null) - free-text address or area.
  - `description` (text) - description of the problem.
  - `photo_paths` (text[]) - object paths within the private `service-photos` storage bucket.
  - `customer_lat` / `customer_lng` (double precision) - optional GPS coordinates supplied with permission.
  - `status` (text, not null, default 'received') - one of received / review / assigned / on_the_way / in_progress / completed / cancelled.
  - `electrician_name` (text) - assigned technician, set by the business via the B.O Power Pilot admin app.
  - `created_at` / `updated_at` (timestamptz).

- `request_messages`: chat messages between the customer and the business for a request.
  - `id` (uuid, primary key)
  - `request_id` (uuid, not null, references service_requests on delete cascade)
  - `sender` (text, not null, check 'customer' or 'business')
  - `body` (text, not null)
  - `created_at` (timestamptz)

- `electrician_locations`: last known GPS position of the assigned electrician for a request.
  - `request_id` (uuid, primary key, references service_requests on delete cascade)
  - `lat` / `lng` (double precision, not null)
  - `sharing_enabled` (boolean, default true) - set false when the electrician stops sharing.
  - `updated_at` (timestamptz)

2. Security
- RLS enabled on all three tables.
- `service_requests`: full CRUD for anon + authenticated, but every policy matches the row's `access_token` against a `bo_access_token` request header, so only devices that know the secret can read or change their own request. INSERT requires the token column to be present and non-empty.
- `request_messages`: SELECT and INSERT for anon + authenticated, scoped by the parent request's `access_token` header. No UPDATE/DELETE - chat history is immutable.
- `electrician_locations`: SELECT only, scoped by the parent request's `access_token` header. The electrician app (B.O Power Pilot, service role) writes positions; customers can never write them.
- Grants limited to the roles and verbs the app uses; `service_role` retains full access for the admin app and edge function.
- Generic ownership via access token, not request UUID, so a known id alone grants nothing.

3. Notes
- No destructive operations; the database was previously empty.
- Indexes on `access_token`, `reference`, `request_messages.request_id` and `electrician_locations` parent lookups.
- `updated_at` maintained by trigger on `service_requests`.
*/

CREATE TABLE IF NOT EXISTS service_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference text NOT NULL UNIQUE,
  access_token text NOT NULL UNIQUE,
  customer_name text NOT NULL,
  customer_phone text NOT NULL,
  service text NOT NULL,
  property_type text NOT NULL,
  location text NOT NULL,
  description text,
  photo_paths text[],
  customer_lat double precision,
  customer_lng double precision,
  status text NOT NULL DEFAULT 'received'
    CHECK (status IN ('received','review','assigned','on_the_way','in_progress','completed','cancelled')),
  electrician_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS request_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES service_requests(id) ON DELETE CASCADE,
  sender text NOT NULL CHECK (sender IN ('customer','business')),
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS electrician_locations (
  request_id uuid PRIMARY KEY REFERENCES service_requests(id) ON DELETE CASCADE,
  lat double precision NOT NULL,
  lng double precision NOT NULL,
  sharing_enabled boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS service_requests_access_token_idx ON service_requests (access_token);
CREATE INDEX IF NOT EXISTS request_messages_request_id_idx ON request_messages (request_id, created_at);

CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS service_requests_set_updated_at ON service_requests;
CREATE TRIGGER service_requests_set_updated_at
BEFORE UPDATE ON service_requests
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE service_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE request_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE electrician_locations ENABLE ROW LEVEL SECURITY;

-- service_requests: token-scoped access. The bo_access_token header holds the
-- device secret; a request UUID alone grants nothing.
DROP POLICY IF EXISTS "token_select_own_request" ON service_requests;
CREATE POLICY "token_select_own_request" ON service_requests
FOR SELECT TO anon, authenticated
USING (access_token = current_setting('request.headers', true)::json->>'bo_access_token');

DROP POLICY IF EXISTS "token_insert_own_request" ON service_requests;
CREATE POLICY "token_insert_own_request" ON service_requests
FOR INSERT TO anon, authenticated
WITH CHECK (
  access_token = current_setting('request.headers', true)::json->>'bo_access_token'
  AND length(access_token) >= 32
);

DROP POLICY IF EXISTS "token_update_own_request" ON service_requests;
CREATE POLICY "token_update_own_request" ON service_requests
FOR UPDATE TO anon, authenticated
USING (access_token = current_setting('request.headers', true)::json->>'bo_access_token')
WITH CHECK (access_token = current_setting('request.headers', true)::json->>'bo_access_token');

DROP POLICY IF EXISTS "token_delete_own_request" ON service_requests;
CREATE POLICY "token_delete_own_request" ON service_requests
FOR DELETE TO anon, authenticated
USING (access_token = current_setting('request.headers', true)::json->>'bo_access_token');

DROP POLICY IF EXISTS "token_select_messages" ON request_messages;
CREATE POLICY "token_select_messages" ON request_messages
FOR SELECT TO anon, authenticated
USING (EXISTS (
  SELECT 1 FROM service_requests r
  WHERE r.id = request_messages.request_id
  AND r.access_token = current_setting('request.headers', true)::json->>'bo_access_token'
));

DROP POLICY IF EXISTS "token_insert_messages" ON request_messages;
CREATE POLICY "token_insert_messages" ON request_messages
FOR INSERT TO anon, authenticated
WITH CHECK (sender = 'customer' AND EXISTS (
  SELECT 1 FROM service_requests r
  WHERE r.id = request_messages.request_id
  AND r.access_token = current_setting('request.headers', true)::json->>'bo_access_token'
));

DROP POLICY IF EXISTS "token_select_locations" ON electrician_locations;
CREATE POLICY "token_select_locations" ON electrician_locations
FOR SELECT TO anon, authenticated
USING (EXISTS (
  SELECT 1 FROM service_requests r
  WHERE r.id = electrician_locations.request_id
  AND r.access_token = current_setting('request.headers', true)::json->>'bo_access_token'
));

GRANT SELECT, INSERT, UPDATE, DELETE ON service_requests TO anon, authenticated;
GRANT SELECT (id, body, created_at, request_id, sender) ON request_messages TO anon, authenticated;
GRANT INSERT (request_id, sender, body) ON request_messages TO anon, authenticated;
GRANT SELECT (request_id, lat, lng, sharing_enabled, updated_at) ON electrician_locations TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON service_requests TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON request_messages TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON electrician_locations TO service_role;