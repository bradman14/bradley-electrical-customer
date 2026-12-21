# Document workflow notes

The Power-Pilot editor saves quotations and invoices through
`bo_save_document_priced`. That RPC validates the admin session, document type,
edit status, discount/tax rates and line inputs, then delegates the actual
document write and total calculation to the existing `bo_save_document` RPC.
It records line-level pricing inputs after the save and returns the document ID
and number.

## Pricing representation

Power-Pilot migration `20261221140000_document_pricing_history.sql` adds
nullable pricing inputs to `document_items`:

- `original_unit_price`
- `discount_rate`
- `discount_amount`

Documents continue to store subtotal, tax rate, tax amount and total. The
priced save path computes discounted net unit prices from each line's original
unit price and the document discount rate, then `bo_save_document` calculates
totals and tax on the discounted subtotal. Line items retain the original
price, discount rate and discount amount. Existing documents keep null pricing
inputs until edited through the priced save path; no historical values are
invented. The frontend helper `src/lib/documentPricing.ts` applies the same
rounding and tax ordering for the preview.

## Revision history

`quotations` and `invoices` have a `revision_history jsonb not null default
'[]'` column. Before a tracked header update (customer, status, subtotal, tax
rate, tax amount, total, and validity/due date), the
`bo_snapshot_document_revision` trigger appends the previous financial state to
`revision_history`, including the previous line items and pricing inputs.
Existing records start with an empty history.

Snapshots start at migration installation and do not reconstruct earlier edits.
No-op updates (including a lifecycle trigger cancelling a status change) do not
create snapshots. The snapshots cover header updates through the document
workflow and do not provide a complete audit log of direct line-item changes or
notes. Customer reassignment between two existing customers is rejected; the
existing nullable customer-deletion behavior is preserved. The Documents UI
also disables customer reassignment when editing an existing document.

## RPC validation and permissions

`bo_save_document_priced(text,uuid,uuid,numeric,date,date,text,jsonb,numeric)`:

- Runs as `SECURITY INVOKER` with `search_path = ''`.
- Requires the administrator `auth.uid()` and raises `42501` otherwise.
- Rejects invalid document types, discount rates outside 0-100 (more than two
  decimals), tax rates outside 0-999.99 (more than two decimals), empty item
  arrays, non-positive/invalid quantities, and negative/invalid unit prices.
- Restricts quotation edits to `draft`/`sent` and invoice edits outside
  `paid`/`cancelled`.
- Revokes execute from `public` and `anon`; grants execute to `authenticated`
  while retaining the administrator check.
- Delegates totals/line replacement to `bo_save_document`, then reconciles the
  saved lines with the original pricing inputs.

The legacy `bo_save_document` path remains compatible. Older clients continue to
work without populating the new pricing inputs, and existing legacy documents
can later be edited through the priced save path.

## Conversion and lifecycle

Power-Pilot migrations `20261221120000_invoice_quotation_integrity.sql`,
`20261221130000_quotation_downstream_lifecycle.sql`, and
`20261221140000_document_pricing_history.sql` implement the downstream rules:

- `bo_invoices_quotation_unique` prevents more than one invoice per non-null
  quotation ID. The existing `bo_jobs_quotation_unique` index does the same for
  jobs.
- The `bo_invoice_quotation_job_link` trigger verifies quotation/customer/job
  relationships and fills an existing linked job on the invoice.
- New linked invoices/jobs accept `draft`, `sent`, or `approved` quotations and
  reject `converted`/`rejected` quotations. This preserves the existing legacy
  `sent` conversion workflow while blocking new links to historical converted
  records.
- `bo_keep_approved_quotation_lifecycle` keeps newly approved quotations
  approved when the legacy conversion routine marks them converted. Draft and
  sent conversions retain the legacy `converted` status. Historical converted
  quotations are not rewritten.
- `bo_check_quotation_job` enforces job/quotation/customer integrity;
  `bo_link_invoice_to_new_quotation_job` links an existing invoice to a
  subsequently created job for the same quotation and customer.
- The existing hardened `bo_convert_quotation(uuid,text)` RPC from
  `20261218090000` remains authoritative. Duplicate conversion is prevented by
  its row lock/checks plus the unique indexes.
- `bo_copy_quotation_price_inputs` copies known pricing inputs to invoice lines
  when quotation conversion creates matching invoice lines.
- Customer deletion keeps its nullable foreign-key behavior (`SET NULL`).

## Local verification

The fresh isolated local rehearsal applied all 29 standard migrations in dependency order
and passed:

- Power-Pilot SQL suites in `tests/`:
  - `document-priced-workflow.sql` - priced quotation/invoice create/edit,
    discounts/tax/totals, line inputs, revision snapshots, customer reassignment
    rejection, validation, status guards, legacy save compatibility, conversion
    price copy, approved lifecycle preservation, duplicate invoice/job
    prevention, and RPC security/privileges.
  - `document-workflow.sql` - save, edit, approval, conversion, retry, copied
    items and existing job relationship.
  - `document-integrity.sql` - unique invoice quotation index, job link and
    nullable customer-deletion behavior.
  - `quotation-lifecycle.sql` - approved lifecycle preservation, invoice/job
    link order, duplicate rejection, legacy `sent` conversion compatibility and
    historical converted quotation immutability.
- Customer-App SQL suites `00` through `07` and all 4 concurrency checks.
- Power-Pilot JS tests 19/19, typecheck, lint (0 errors, 2 existing warnings),
  and production build.
- Idempotent payment bridge reapplication, legacy six-argument wrapper coverage,
  and separate loading/reapplication of the release-gated retirement draft.

These tests run against isolated PostgreSQL with Supabase-compatible stubs and
roll back their fixtures. They do not establish hosted Supabase Auth/PostgREST/
Storage/Edge behavior, production schema equivalence, historical production
data validity, or hosted browser behavior for the Documents UI.
