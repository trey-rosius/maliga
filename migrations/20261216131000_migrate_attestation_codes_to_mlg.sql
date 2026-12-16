-- ============================================================================
-- Migration: Rebrand blinded attestation code prefix from ATT- to MLG-
-- Strictly idempotent; preserves zero PII on the public ledger.
-- ============================================================================

update public.funding_pledges
set attestation_code = 'MLG-' || substring(attestation_code from 5)
where attestation_code like 'ATT-%';
