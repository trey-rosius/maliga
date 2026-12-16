-- ============================================================================
-- Add PII-Redacted Donor Transfer Proof Column (MoMo Screenshot / Bank Slip)
-- Raw unredacted screenshots are NEVER stored; only EXIF-stripped, PII-redacted
-- WebPs under public/sanitized/transfers/% may be referenced here.
-- ============================================================================

alter table public.funding_pledges
  add column if not exists sanitized_payment_receipt_s3_key text,
  add column if not exists payment_receipt_pii_redacted boolean not null default false;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'funding_pledges_sanitized_receipt_prefix_check'
  ) then
    alter table public.funding_pledges
      add constraint funding_pledges_sanitized_receipt_prefix_check
      check (
        sanitized_payment_receipt_s3_key is null
        or sanitized_payment_receipt_s3_key like 'public/sanitized/transfers/%'
      );
  end if;
end $$;
