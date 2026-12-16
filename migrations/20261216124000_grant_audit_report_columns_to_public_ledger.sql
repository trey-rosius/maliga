-- ============================================================================
-- Migration: Grant column-level SELECT on non-PII delivery_proofs columns
-- (`audit_report`, `counter_signed_at`) so `public_verified_ledger`
-- (security_invoker = true) resolves cleanly for anon and authenticated roles.
-- `raw_*_s3_key`, embeddings, and `counter_signed_by` remain strictly private.
-- ============================================================================

grant select (audit_report, counter_signed_at)
  on public.delivery_proofs
  to anon, authenticated;
