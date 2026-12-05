/*
# Narrow remaining grants

1. Security
- `request_messages`: removes table-wide UPDATE and DELETE grants from anon and
  authenticated. Customers only ever read and insert messages; no policy allowed
  updates or deletes anyway, so this changes no app behavior.
- `electrician_locations`: removes INSERT, UPDATE and DELETE grants from anon and
  authenticated. Only the business app (service_role) writes technician positions;
  customers have read-only access, enforced by the existing SELECT policy.

2. Notes
- No data is changed. service_role keeps full access for the admin app.
*/

REVOKE UPDATE, DELETE ON request_messages FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON electrician_locations FROM anon, authenticated;