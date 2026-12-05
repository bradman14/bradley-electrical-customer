# Project memory

## Product intent & audience

- **B.O Electrical Solutions Customer App** — premium customer-facing app for a 10-service electrical/solar/security business (tagline: "Powering the Next Generation").
- Core flows: browse services → book a service (step-by-step) → track request status with live map → chat with business/electrician.
- Trust-first design; no invented certifications, reviews, or guarantees. Contact details are placeholders (+27 11 000 0000 / info@boelectrical.co.za) until real ones provided.
- Framework: Vite + React. Fully working PWA with offline fallback; Capacitor Android compatibility preserved. Mobile-first.

## Brand personality & voice

- Professional technology-company feel: modern, trustworthy, premium — not tradesy or cluttered.
- Voice: confident, clear, customer-reassuring.

## Visual design & UX direction

- Premium dark navy (#081426) + electric blue accents; clean white/light sections for readable content.
- Custom app icon: electric-blue lightning bolt on navy, generated in all PWA/browser sizes.
- Cards with subtle shadows, rounded corners, elegant icons, smooth transitions, modern typography.
- Home: hero with electrical imagery, logo, personalized welcome line ("Welcome — Professional Electrical Solutions You Can Trust."), dual CTAs (Request a Service / Explore Services), quick categories, "Why Choose B.O?", testimonials, emergency call banner, contact + social links.
- Service cards: unique professional photo per service (no repeats), name, short description, Explore + Request buttons; mobile-optimized images.
- Booking: multi-step form (name, phone, service, property type, location, description, optional photos, optional GPS) → confirmation screen with reference `BO-XXXXXX`.
- Tracking: animated 6-stage timeline (Request Received → Under Review → Electrician Assigned → On The Way → Work In Progress → Completed) that updates in realtime without reload; Leaflet + OpenStreetMap live technician tracking with distance and last-update timestamp; clear messaging when sharing is unavailable.
- Messaging: modern chat, timestamps, sent/delivery indicators, realtime updates, unread dot on Messages tab cleared on read.
- Service worker caches previously viewed photos, map tiles, and fonts; registers automatically on startup.

## Decisions, constraints & rationale

- Supabase integration preserved; `service_requests` table compatibility kept; no records discarded (database was empty pre-build).
- **Admin dashboard removed from Customer App** — B.O Power Pilot is a separate private admin app.
- Cloudflare production deployment untouched during development.
- No secrets/service-role keys in frontend; only anonymous-key access from the app.
- **Security model:** each request tied to a secret device token (deployed token endpoint), not just UUID/reference; customers cannot write status, electrician name, or technician locations; photo uploads locked to customer's own storage folder; table-wide grants on messages (update/delete) and locations (writes) revoked.
- Photo upload storage bucket created; requires storage policies.
- Realtime subscription effects must depend on stable ids only (fixed a resubscribe loop that depended on the whole updated object) — keep this pattern.
- No WhatsApp API integration (unless separately requested).
- Build and lint pass with zero errors/warnings (TypeScript-checked).

## Open questions & assumptions

- Real business phone number and email needed to replace placeholders.
- B.O Power Pilot admin app must be built with: status updates, electrician assignment, technician GPS writes, business-side chat replies, photo viewing (service-role key); must call the token endpoint when issuing device tokens.
- Live tracking only works once electricians actually share GPS from the admin app — no static/fake coordinates used.
- Realtime messaging/status updates depend on Supabase realtime being enabled.
- Backend may need additional configuration for storage policies/token endpoint in production.