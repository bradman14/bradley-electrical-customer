# Staging Gate 0 Fresh Read-Only Baseline

Collection window: 2026-12-22 12:20:30 UTC to 2026-12-22 12:34:18 UTC. Target bo-electrical-staging (lmvxwdienyzdkrghoumd), ACTIVE_HEALTHY, PostgreSQL 17.12.0.002, region eu-west-1.

## Scope

Project identity was positively confirmed before database inspection. The account-wide project inventory response incidentally included summary metadata for other projects; no production-specific project/database call followed, and no production schema/data was read. All SQL queries were SELECT-only. No data/schema writes, migration application, history repair, or deployment occurred.

The [complete catalog snapshot](./STAGING_GATE0_CATALOG_20261222T122030Z.json) includes every public table affected by the direct-write reconciliation, relevant private/Storage tables, columns, constraints/validation states, indexes/validity, policies, effective grants, present full function definitions, trigger bindings, migrations, Storage and Edge metadata. No business row values or secrets are included.

## Current migration history

28 rows; captured for reference, not treated as schema evidence.

| Version | Name |
|---|---|
| 20261211080000 | create_customer_app_schema |
| 20261211080001 | reference_default_and_storage_policy |
| 20261211080002 | narrow_remaining_grants |
| 20261211080003 | add_power_pilot_request_compat_columns |
| 20261211080004 | connect_customer_app_to_power_pilot |
| 20261211080005 | add_power_pilot_admin_tables |
| 20261211080006 | sync_customers_from_service_requests |
| 20261211080007 | harden_service_request_trigger |
| 20261211080008 | default_customer_request_credentials |
| 20261211080009 | create_finance_baseline |
| 20261211080010 | atomic_inventory_movements |
| 20261211080011 | atomic_service_request_payments |
| 20261211080012 | atomic_document_save |
| 20261211080013 | atomic_inventory_item_creation |
| 20261211080014 | atomic_job_creation |
| 20261211080015 | add_missing_foreign_key_indexes |
| 20261211080016 | optimize_rls_policy_initplans |
| 20261211080017 | atomic_quote_conversion |
| 20261211080018 | sync_job_request_finance |
| 20261211080019 | atomic_photo_path_append |
| 20261211080020 | require_turnstile_for_public_requests |
| 20261211080021 | add_edge_api_rate_limits |
| 20261211080022 | payment_operation_idempotency |
| 20261211080023 | secure_job_finance_sync_trigger |
| 20261211080024 | admin_read_service_photos |
| 20261216120335 | harden_set_updated_at_search_path |
| 20261218184415 | revoke_elevated_public_table_privileges |
| 20261218185658 | revoke_postgres_default_public_table_privileges |

## Verified current schema and data

Exact affected business-table counts are all zero: service requests, customers, jobs, quotations, invoices, document items, payments, payment ledger, request messages, electrician locations, business expenses and notifications. Private rate-limit and nonce tables report 1 and 3 rows; values were not read.

Complete current column inventory:
- **private.bo_edge_proxy_nonces** (RLS on, forced): nonce_hash bytea NOT NULL; expires_at timestamp with time zone NOT NULL
- **private.bo_edge_rate_limits** (RLS on, forced): scope text NOT NULL; key_hash bytea NOT NULL; window_id bigint NOT NULL; hits bigint NOT NULL; expires_at timestamp with time zone NOT NULL
- **public.bo_payment_operation_ledger** (RLS on): operation_id uuid NOT NULL; service_request_id uuid NOT NULL; amount numeric NOT NULL; payment_date date NOT NULL; operation_fingerprint bytea NOT NULL; payment_history_id uuid NOT NULL; state text NOT NULL DEFAULT 'pending'::text; payment_snapshot_hash bytea; created_at timestamp with time zone NOT NULL DEFAULT now()
- **public.business_expenses** (RLS on): id uuid NOT NULL DEFAULT gen_random_uuid(); description text NOT NULL; category text NOT NULL; amount numeric(12,2) NOT NULL; expense_date date NOT NULL DEFAULT CURRENT_DATE; notes text; job_id uuid; created_at timestamp with time zone NOT NULL DEFAULT now()
- **public.business_profile** (RLS on): id integer NOT NULL DEFAULT 1; business_name text NOT NULL DEFAULT 'B.O ELECTRICAL SOLUTIONS'::text; tagline text NOT NULL DEFAULT 'POWERING THE NEXT GENERATION'::text; phone text; whatsapp_number text; email text; address text; currency text NOT NULL DEFAULT 'KSh'::text; admin_name text; notify_new_requests boolean NOT NULL DEFAULT true; notify_payments boolean NOT NULL DEFAULT true; notify_low_stock boolean NOT NULL DEFAULT true; updated_at timestamp with time zone NOT NULL DEFAULT now()
- **public.conversations** (RLS on): id uuid NOT NULL DEFAULT gen_random_uuid(); customer_id uuid; channel text NOT NULL DEFAULT 'internal'::text; subject text; last_message text; last_message_at timestamp with time zone NOT NULL DEFAULT now(); unread_count integer NOT NULL DEFAULT 0; created_at timestamp with time zone NOT NULL DEFAULT now()
- **public.customers** (RLS on): id uuid NOT NULL DEFAULT gen_random_uuid(); full_name text NOT NULL; phone text NOT NULL; email text; location text; gps_coordinates text; notes text; created_at timestamp with time zone NOT NULL DEFAULT now(); updated_at timestamp with time zone NOT NULL DEFAULT now()
- **public.document_items** (RLS on): id uuid NOT NULL DEFAULT gen_random_uuid(); document_type text NOT NULL; quotation_id uuid; invoice_id uuid; item_type text NOT NULL DEFAULT 'material'::text; description text NOT NULL; quantity numeric(12,2) NOT NULL DEFAULT 1; unit_price numeric(12,2) NOT NULL DEFAULT 0; line_total numeric(12,2) NOT NULL DEFAULT 0; sort_order integer NOT NULL DEFAULT 0
- **public.electrician_locations** (RLS on): request_id uuid NOT NULL; lat double precision NOT NULL; lng double precision NOT NULL; sharing_enabled boolean NOT NULL DEFAULT true; updated_at timestamp with time zone NOT NULL DEFAULT now()
- **public.inventory_items** (RLS on): id uuid NOT NULL DEFAULT gen_random_uuid(); name text NOT NULL; category text NOT NULL DEFAULT 'materials'::text; unit text NOT NULL DEFAULT 'pcs'::text; quantity numeric(12,2) NOT NULL DEFAULT 0; low_stock_threshold numeric(12,2) NOT NULL DEFAULT 5; purchase_price numeric(12,2) NOT NULL DEFAULT 0; selling_price numeric(12,2) NOT NULL DEFAULT 0; supplier text; created_at timestamp with time zone NOT NULL DEFAULT now(); updated_at timestamp with time zone NOT NULL DEFAULT now()
- **public.invoices** (RLS on): id uuid NOT NULL DEFAULT gen_random_uuid(); invoice_number text NOT NULL; customer_id uuid; job_id uuid; quotation_id uuid; status text NOT NULL DEFAULT 'unpaid'::text; subtotal numeric(12,2) NOT NULL DEFAULT 0; tax_rate numeric(5,2) NOT NULL DEFAULT 0; tax_amount numeric(12,2) NOT NULL DEFAULT 0; total numeric(12,2) NOT NULL DEFAULT 0; amount_paid numeric(12,2) NOT NULL DEFAULT 0; due_date date; notes text; created_at timestamp with time zone NOT NULL DEFAULT now(); updated_at timestamp with time zone NOT NULL DEFAULT now()
- **public.jobs** (RLS on): id uuid NOT NULL DEFAULT gen_random_uuid(); job_number text NOT NULL; customer_id uuid; service_request_id uuid; technician_id uuid; service_category text NOT NULL; description text; location text; gps_coordinates text; scheduled_date date; job_price numeric(12,2) NOT NULL DEFAULT 0; labour_cost numeric(12,2) NOT NULL DEFAULT 0; material_cost numeric(12,2) NOT NULL DEFAULT 0; amount_paid numeric(12,2) NOT NULL DEFAULT 0; payment_status text NOT NULL DEFAULT 'unpaid'::text; status text NOT NULL DEFAULT 'new'::text; internal_notes text; created_at timestamp with time zone NOT NULL DEFAULT now(); updated_at timestamp with time zone NOT NULL DEFAULT now()
- **public.messages** (RLS on): id uuid NOT NULL DEFAULT gen_random_uuid(); conversation_id uuid NOT NULL; sender text NOT NULL; body text NOT NULL; created_at timestamp with time zone NOT NULL DEFAULT now()
- **public.notifications** (RLS on): id uuid NOT NULL DEFAULT gen_random_uuid(); type text NOT NULL DEFAULT 'general'::text; title text NOT NULL; body text; link text; is_read boolean NOT NULL DEFAULT false; created_at timestamp with time zone NOT NULL DEFAULT now()
- **public.payment_history** (RLS on): id uuid NOT NULL DEFAULT gen_random_uuid(); service_request_id uuid NOT NULL; amount numeric(12,2) NOT NULL; payment_date date NOT NULL DEFAULT CURRENT_DATE; notes text; created_at timestamp with time zone NOT NULL DEFAULT now(); operation_id uuid
- **public.quotations** (RLS on): id uuid NOT NULL DEFAULT gen_random_uuid(); quote_number text NOT NULL; customer_id uuid; status text NOT NULL DEFAULT 'draft'::text; subtotal numeric(12,2) NOT NULL DEFAULT 0; tax_rate numeric(5,2) NOT NULL DEFAULT 0; tax_amount numeric(12,2) NOT NULL DEFAULT 0; total numeric(12,2) NOT NULL DEFAULT 0; valid_until date; notes text; created_at timestamp with time zone NOT NULL DEFAULT now(); updated_at timestamp with time zone NOT NULL DEFAULT now()
- **public.request_messages** (RLS on): id uuid NOT NULL DEFAULT gen_random_uuid(); request_id uuid NOT NULL; sender text NOT NULL; body text NOT NULL; created_at timestamp with time zone NOT NULL DEFAULT now()
- **public.service_requests** (RLS on): id uuid NOT NULL DEFAULT gen_random_uuid(); reference text NOT NULL DEFAULT ('BO-'::text || upper(substr(replace((gen_random_uuid())::text, '-'::text, ''::text), 1, 8))); access_token text NOT NULL DEFAULT (replace((gen_random_uuid())::text, '-'::text, ''::text) || replace((gen_random_uuid())::text, '-'::text, ''::text)); customer_name text NOT NULL; customer_phone text NOT NULL; service text NOT NULL; property_type text NOT NULL; location text NOT NULL; description text; photo_paths text[]; customer_lat double precision; customer_lng double precision; status text NOT NULL DEFAULT 'received'::text; electrician_name text; created_at timestamp with time zone NOT NULL DEFAULT now(); updated_at timestamp with time zone NOT NULL DEFAULT now(); phone text; problem text; photo_url text; latitude double precision; longitude double precision; job_price numeric(12,2); amount_paid numeric(12,2) NOT NULL DEFAULT 0; payment_status text NOT NULL DEFAULT 'unpaid'::text; customer_notes text; customer_user_id uuid; customer_email text; assigned_electrician text
- **public.services** (RLS on): id uuid NOT NULL DEFAULT gen_random_uuid(); name text NOT NULL; description text; category text NOT NULL DEFAULT 'electrical'::text; pricing_type text NOT NULL DEFAULT 'quotation'::text; fixed_price numeric(12,2); is_available boolean NOT NULL DEFAULT true; image_url text; created_at timestamp with time zone NOT NULL DEFAULT now()
- **public.stock_movements** (RLS on): id uuid NOT NULL DEFAULT gen_random_uuid(); item_id uuid NOT NULL; movement_type text NOT NULL; quantity numeric(12,2) NOT NULL; reason text; job_id uuid; created_at timestamp with time zone NOT NULL DEFAULT now()
- **public.technicians** (RLS on): id uuid NOT NULL DEFAULT gen_random_uuid(); full_name text NOT NULL; phone text; email text; skills text[] NOT NULL DEFAULT '{}'::text[]; availability text NOT NULL DEFAULT 'available'::text; created_at timestamp with time zone NOT NULL DEFAULT now()
- **storage.buckets** (RLS on): id text NOT NULL; name text NOT NULL; owner uuid; created_at timestamp with time zone DEFAULT now(); updated_at timestamp with time zone DEFAULT now(); public boolean DEFAULT false; avif_autodetection boolean DEFAULT false; file_size_limit bigint; allowed_mime_types text[]; owner_id text; type storage.buckettype NOT NULL DEFAULT 'STANDARD'::storage.buckettype; versioning_status text NOT NULL DEFAULT 'DISABLED'::text; lifecycle_configuration jsonb; lifecycle_configuration_generation uuid
- **storage.objects** (RLS on): id uuid NOT NULL DEFAULT gen_random_uuid(); bucket_id text; name text; owner uuid; created_at timestamp with time zone DEFAULT now(); updated_at timestamp with time zone DEFAULT now(); last_accessed_at timestamp with time zone DEFAULT now(); metadata jsonb; path_tokens text[] DEFAULT string_to_array(name, '/'::text); version text; owner_id text; user_metadata jsonb; archived_at timestamp with time zone; is_delete_marker boolean NOT NULL DEFAULT false; is_versioned boolean NOT NULL DEFAULT false

Missing target columns: service_requests.customer_id, customers.auth_user_id, jobs.quotation_id, document_items.original_unit_price/discount_rate/discount_amount, revision_history on quotations/invoices. service_requests.customer_user_id/customer_email are present. All captured constraints are validated. Payment operation uniqueness is present and valid. invoices.quotation_id has only a non-unique index; invoice-per-quotation uniqueness is absent. jobs.quotation_id and its unique index are absent.

## RLS, grants and defaults

public.bo_payment_operation_ledger: bo_payment_operation_ledger_deny_all ALL public
public.business_expenses: bo_admin_manage_business_expenses ALL authenticated
public.business_profile: bo_admin_only ALL authenticated
public.conversations: bo_admin_only ALL authenticated
public.customers: bo_admin_only ALL authenticated
public.document_items: bo_admin_only ALL authenticated
public.electrician_locations: bo_admin_manage_electrician_locations ALL authenticated; customer_token_can_read_electrician_location SELECT anon; token_select_locations SELECT anon/authenticated
public.inventory_items: bo_admin_only ALL authenticated
public.invoices: bo_admin_only ALL authenticated
public.jobs: bo_admin_only ALL authenticated
public.messages: bo_admin_only ALL authenticated
public.notifications: bo_admin_only ALL authenticated
public.payment_history: bo_admin_manage_payment_history ALL authenticated
public.quotations: bo_admin_only ALL authenticated
public.request_messages: bo_admin_manage_request_messages ALL authenticated; customer_token_can_read_request_messages SELECT anon; token_select_messages SELECT anon/authenticated
public.service_requests: customer_token_can_read_own_request SELECT anon; token_delete_own_request DELETE anon/authenticated; token_insert_own_request INSERT anon/authenticated; token_select_own_request SELECT anon/authenticated
public.services: bo_admin_only ALL authenticated
public.stock_movements: bo_admin_only ALL authenticated
public.technicians: bo_admin_only ALL authenticated
storage.objects: bo_admin_read_service_photos SELECT authenticated

Fresh evidence confirms token_delete_own_request and effective authenticated DELETE on service_requests, correcting the previous note that no request DELETE grant was observed. token_insert_own_request remains, though current anon/authenticated column grants do not provide a direct request INSERT path. Authenticated has full table writes on request_messages and electrician_locations; RLS policies also apply.

storage.objects has broad effective anon/authenticated table privileges but only application policy bo_admin_read_service_photos (authenticated). Bucket is private. Default ACLs for public objects created by supabase_admin grant anon/authenticated/service_role broad table rights and function EXECUTE; Storage defaults are also broad. Full privilege matrices and default ACLs are in the snapshot.

## Routines and triggers

Complete definitions and security/config/ACL for present routines are in the snapshot.
- public.bo_append_customer_photo(p_request_id uuid, p_access_token text, p_photo_path text): SECURITY INVOKER, config=["search_path=\"\""], ACL=["postgres=X/postgres","service_role=X/postgres"]
- public.bo_append_customer_photos(p_request_id uuid, p_access_token text, p_photo_paths text[]): SECURITY DEFINER, config=["search_path=\"\""], ACL=["postgres=X/postgres","service_role=X/postgres"]
- public.bo_consume_edge_proxy_nonce(p_nonce_hash text): SECURITY DEFINER, config=["search_path=\"\""], ACL=["postgres=X/postgres","service_role=X/postgres"]
- public.bo_consume_edge_rate_limits(p_checks jsonb): SECURITY DEFINER, config=["search_path=\"\""], ACL=["postgres=X/postgres","service_role=X/postgres"]
- public.bo_convert_quotation(p_quotation_id uuid, p_target text): SECURITY INVOKER, config=["search_path=\"\""], ACL=["postgres=X/postgres","authenticated=X/postgres"]
- public.bo_enforce_payment_operation_ledger(): SECURITY DEFINER, config=["search_path=\"\""], ACL=["postgres=X/postgres"]
- public.bo_mark_payment_operation_recorded(): SECURITY DEFINER, config=["search_path=\"\""], ACL=["postgres=X/postgres"]
- public.bo_prevent_payment_operation_mutation(): SECURITY INVOKER, config=["search_path=\"\""], ACL=["postgres=X/postgres"]
- public.bo_record_service_request_payment(p_operation_id uuid, p_service_request_id uuid, p_amount numeric, p_payment_date date, p_payment_method text, p_reference text, p_notes text): SECURITY DEFINER, config=["search_path=\"\""], ACL=["postgres=X/postgres","authenticated=X/postgres","service_role=X/postgres"]
- public.bo_record_service_request_payment(p_service_request_id uuid, p_amount numeric, p_payment_date date, p_payment_method text, p_reference text, p_notes text): SECURITY INVOKER, config=["search_path=\"\""], ACL=["postgres=X/postgres"]
- public.bo_save_document(p_document_type text, p_document_id uuid, p_customer_id uuid, p_tax_rate numeric, p_valid_until date, p_due_date date, p_notes text, p_items jsonb): SECURITY INVOKER, config=["search_path=\"\""], ACL=["postgres=X/postgres","authenticated=X/postgres"]

The 7-argument payment RPC is SECURITY DEFINER with empty search_path and authenticated/service_role execute; its body uses the operation ledger for retry checks. The legacy 6-argument overload is the stale direct-write body, omits operation_id, is SECURITY INVOKER, and has no authenticated/service_role execute. It is not the intended wrapper. All three payment triggers are enabled and correctly bound.

Absent: bo_claim_customer_records, bo_claim_request, bo_customer_portal_data, bo_force_service_request_ownership, bo_edge_claim_customer_request, bo_save_document_priced, and a request ownership trigger. Base bo_save_document/bo_convert_quotation and quote/invoice/job sequences exist. Conversion creates jobs without jobs.quotation_id and lacks target duplicate/customer/status guards. Base save lacks priced/revision/lifecycle protections. Rate-limit, nonce and plural photo-append functions exist, fixed search_path, service_role-only.

## Storage and Edge

Bucket service-photos is private, STANDARD, max 5,242,880 bytes, JPEG/PNG/WebP allowlist, versioning disabled. Inventory is zero objects/bytes. Only application Storage policy found is authenticated admin-read; no customer token read policy was found.

bo-api is ACTIVE v6, updated 2026-12-12T12:44:20.439Z; verify_jwt=false, import map disabled. No secret values were read. Source equivalence and required environment configuration remain unverified.

## Operation-by-operation difference

| Gate | Fresh evidence | Difference/disposition |
|---|---|---|
| 0 Baseline | Identity, PG 17.12.0.002, 28 history rows, catalog/Storage/Edge captured. | Inspection complete; no history edits. |
| 1 Admin request | Admin tables and Storage admin-read exist; admin request SELECT/UPDATE policies absent; some admin/notification triggers absent. | Partial/incompatible; review policy/grant/trigger changes and broad defaults. |
| 2 Portal/booking | customer_user_id/email present; customer_id/auth_user_id/jobs.quotation_id, portal/claim RPCs, ownership trigger, owner SELECT absent. | Missing; business-table integrity checks are vacuous at zero current rows. |
| 3 Linkage/payment | Link and document price/revision columns absent; base RPCs present; ledger/triggers/index present. | Add missing schema after checks; correct stale 6-arg payment routine. |
| 4 Idempotent payment | 7-arg RPC, ledger, unique operation index and three enabled triggers present; payment/ledger counts zero. | Mostly present; recheck fingerprints and fix legacy overload/grants. |
| 5 Edge/direct write | Private nonce/rate-limit primitives and service-only RPCs present. Token INSERT/DELETE policies, authenticated DELETE, broad defaults remain. | Correct direct-write/default privileges; resolve intended customer photo-read path. |
| 6 Ownership/claim | Ownership/claim functions/trigger and owner SELECT absent; token DELETE remains. | Missing; reconciliation prerequisites unmet. |
| 7 Documents | Base save/convert and sequences exist; priced-save, price/revision fields, unique invoice quote index, job quote link/lifecycle triggers absent. Conversion omits job quote link. | Missing/corrective; repeat duplicate/mismatch checks before DDL. |
| 8 App smoke | bo-api v6 active; source/config unverified. | Unresolved; separate approval; no deploy. |
| Recovery | No backup/PITR inventory or restore evidence exposed; Storage versioning disabled and no objects. | Gate 1 blocked pending database and Storage recovery evidence. |

## Recovery evidence missing

Available connectors exposed no backup IDs, retention, PITR status, recovery point, RPO/RTO, restore-test outcome, or Storage recovery inventory. Zero objects/versioning disabled do not prove recoverability. Obtain and test database and Storage recovery evidence before any DDL.

Staging is not declared ready. No Gate 1 operation was attempted. Fresh findings supersede older notes, particularly authenticated request DELETE, broad default ACLs, and current customer_user_id/customer_email columns.

