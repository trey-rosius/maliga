-- ============================================================================
-- Pseudonymous Proof Pattern: Blinded Attestation Codes & 3-State Visibility
-- Zero donor PII is ever written into delivery_proofs.certificate_hash.
-- Real donor identity stays in RLS-protected funding_pledges / auth."user";
-- public verifiers see ONLY the attestation code + chosen off-chain display mode.
-- ============================================================================

alter table public.funding_pledges
  add column if not exists attestation_code text,
  add column if not exists visibility_mode text not null default 'ANONYMOUS',
  add column if not exists public_alias text;

-- Backfill deterministic unique ATT-XXXX-XXXX codes for any existing pledges
update public.funding_pledges
set attestation_code = 'ATT-'
  || upper(substr(md5(id::text || '-a'), 1, 4))
  || '-'
  || upper(substr(md5(id::text || '-b'), 1, 4))
where attestation_code is null;

-- Preserve opt-in public visibility for any previously flagged public CSR pledges;
-- all other pledges stay strictly ANONYMOUS by default.
update public.funding_pledges
set visibility_mode = 'PUBLIC'
where is_public_donor = true
  and visibility_mode = 'ANONYMOUS';

alter table public.funding_pledges
  alter column attestation_code set not null,
  alter column attestation_code set default (
    'ATT-'
    || upper(substr(md5(gen_random_uuid()::text), 1, 4))
    || '-'
    || upper(substr(md5(gen_random_uuid()::text), 5, 4))
  );

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'funding_pledges_visibility_mode_check'
  ) then
    alter table public.funding_pledges
      add constraint funding_pledges_visibility_mode_check
      check (visibility_mode in ('ANONYMOUS', 'ALIAS', 'PUBLIC'));
  end if;
end $$;

create unique index if not exists idx_funding_pledges_attestation_code
  on public.funding_pledges (attestation_code);

-- Existing policy funding_pledges_update_own_or_admin already scopes authenticated
-- updates to own pledges or ADMIN; grant column-level update for off-chain visibility.
grant update (visibility_mode, public_alias, is_public_donor)
  on public.funding_pledges to authenticated;
