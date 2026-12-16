-- ============================================================================
-- Migration: Feature B (commodity_price_bands + 4-layer audit_report + counter-sign)
--            & Feature D (Web of Trust: trust_tier, vouched_by_org_id, trust_audit_logs)
-- Strictly additive & idempotent; never alters existing certificate_hash chain.
-- ============================================================================

-- 1. Regional Standardized-Unit Commodity Price Bands (Douala & Yaoundé wholesale)
create table if not exists public.commodity_price_bands (
  id                  uuid primary key default gen_random_uuid(),
  commodity_key       text not null,
  display_name_en     text not null,
  display_name_fr     text not null,
  region              text not null,
  standard_unit       text not null check (standard_unit in ('kg', 'L', 'bar', 'unit')),
  min_unit_price_xaf  integer not null check (min_unit_price_xaf > 0),
  max_unit_price_xaf  integer not null check (max_unit_price_xaf >= min_unit_price_xaf),
  updated_at          timestamptz not null default now(),
  constraint commodity_price_bands_region_key_uniq unique (region, commodity_key)
);

create index if not exists commodity_price_bands_region_idx
  on public.commodity_price_bands (region);

alter table public.commodity_price_bands enable row level security;

create policy "commodity_price_bands_select_anon"
  on public.commodity_price_bands
  for select
  to anon
  using (min_unit_price_xaf > 0);

create policy "commodity_price_bands_select_authenticated"
  on public.commodity_price_bands
  for select
  to authenticated
  using (min_unit_price_xaf > 0);

create policy "commodity_price_bands_insert_admin"
  on public.commodity_price_bands
  for insert
  to authenticated
  with check ((select private.is_admin()));

create policy "commodity_price_bands_update_admin"
  on public.commodity_price_bands
  for update
  to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

create policy "commodity_price_bands_delete_admin"
  on public.commodity_price_bands
  for delete
  to authenticated
  using ((select private.is_admin()));

grant select on public.commodity_price_bands to anon, authenticated;
grant insert, update, delete on public.commodity_price_bands to authenticated;

-- Idempotent seed: Douala (Littoral) wholesale baseline + ~5% Yaoundé (Centre) transport buffer
insert into public.commodity_price_bands (
  commodity_key,
  display_name_en,
  display_name_fr,
  region,
  standard_unit,
  min_unit_price_xaf,
  max_unit_price_xaf
)
values
  -- Douala, Littoral (Port wholesale baseline)
  ('rice',         'Parboiled / White Rice', 'Riz étuvé / blanc',    'Douala, Littoral', 'kg',  400,  560),
  ('cooking_oil',  'Refined Cooking Oil',    'Huile végétale',       'Douala, Littoral', 'L',  1200, 1550),
  ('beans',        'Dry Beans',              'Haricots secs',        'Douala, Littoral', 'kg',  650,  950),
  ('sugar',        'Granulated Sugar',       'Sucre granulé',        'Douala, Littoral', 'kg',  750, 1000),
  ('laundry_soap', 'Laundry Soap Bar',       'Savon de ménage',      'Douala, Littoral', 'bar', 300,  500),
  -- Yaoundé, Centre (~5% inland transport buffer)
  ('rice',         'Parboiled / White Rice', 'Riz étuvé / blanc',    'Yaoundé, Centre',  'kg',  420,  588),
  ('cooking_oil',  'Refined Cooking Oil',    'Huile végétale',       'Yaoundé, Centre',  'L',  1260, 1628),
  ('beans',        'Dry Beans',              'Haricots secs',        'Yaoundé, Centre',  'kg',  683,  998),
  ('sugar',        'Granulated Sugar',       'Sucre granulé',        'Yaoundé, Centre',  'kg',  788, 1050),
  ('laundry_soap', 'Laundry Soap Bar',       'Savon de ménage',      'Yaoundé, Centre',  'bar', 315,  525)
on conflict (region, commodity_key) do update set
  display_name_en    = excluded.display_name_en,
  display_name_fr    = excluded.display_name_fr,
  standard_unit      = excluded.standard_unit,
  min_unit_price_xaf = excluded.min_unit_price_xaf,
  max_unit_price_xaf = excluded.max_unit_price_xaf,
  updated_at         = now();

-- 2. Delivery Proofs: 4-Layer Triangulated Audit Report & Two-Party Counter-Sign
alter table public.delivery_proofs
  add column if not exists audit_report jsonb,
  add column if not exists counter_signed_by text,
  add column if not exists counter_signed_at timestamptz;

-- 3. Organizations: Peer Vetting / Web of Trust & Reputation Staking
alter table public.organizations
  add column if not exists vouched_by_org_id uuid references public.organizations(id) on delete set null,
  add column if not exists trust_tier text not null default 'PILOT'
    check (trust_tier in ('PILOT', 'VERIFIED', 'TRUSTED_VOUCHER'));

create index if not exists organizations_vouched_by_idx
  on public.organizations (vouched_by_org_id);

create index if not exists organizations_trust_tier_idx
  on public.organizations (trust_tier);

-- Backfill existing verified organizations to 'VERIFIED' tier (keep PENDING/SUSPENDED as 'PILOT')
update public.organizations
set trust_tier = 'VERIFIED'
where vetting_status = 'VERIFIED'
  and trust_tier = 'PILOT';

-- Seed pilot Web of Trust demonstration (idempotent; only touches seed pilot UUIDs if present)
update public.organizations
set trust_tier = 'TRUSTED_VOUCHER'
where id = '11111111-1111-4111-8111-111111111101'
  and vetting_status = 'VERIFIED';

update public.organizations
set vouched_by_org_id = '11111111-1111-4111-8111-111111111101'
where id = '11111111-1111-4111-8111-111111111103'
  and vouched_by_org_id is null
  and exists (
    select 1 from public.organizations
    where id = '11111111-1111-4111-8111-111111111101'
  );

-- 4. Trust Ops Reputation & Vouching Audit Log (Zero PII on public hash chain)
create table if not exists public.trust_audit_logs (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid not null references public.organizations(id) on delete cascade,
  related_org_id    uuid references public.organizations(id) on delete set null,
  related_proof_id  uuid references public.delivery_proofs(id) on delete set null,
  event_type        text not null check (
    event_type in (
      'AUTO_PROMOTED_TRUSTED_VOUCHER',
      'VOUCH_GRANTED',
      'REPUTATION_STAKING_DOWNGRADE',
      'MANUAL_TIER_UPDATE'
    )
  ),
  previous_tier     text,
  new_tier          text,
  reason            text not null,
  actor_user_id     text,
  created_at        timestamptz not null default now()
);

create index if not exists trust_audit_logs_org_idx
  on public.trust_audit_logs (organization_id, created_at desc);

create index if not exists trust_audit_logs_related_org_idx
  on public.trust_audit_logs (related_org_id);

create index if not exists trust_audit_logs_related_proof_idx
  on public.trust_audit_logs (related_proof_id);

alter table public.trust_audit_logs enable row level security;

create policy "trust_audit_logs_select_admin"
  on public.trust_audit_logs
  for select
  to authenticated
  using ((select private.is_admin()));

create policy "trust_audit_logs_insert_admin"
  on public.trust_audit_logs
  for insert
  to authenticated
  with check ((select private.is_admin()));

grant select, insert on public.trust_audit_logs to authenticated;

-- 5. Extend Public Verified Ledger View (appending new non-PII columns at the end)
create or replace view public.public_verified_ledger
with (security_invoker = true)
as
select
  dp.id as proof_id,
  dp.certificate_hash,
  dp.verified_at,
  dp.created_at,
  dp.is_demo,
  o.id as organization_id,
  o.slug as organization_slug,
  o.name as organization_name,
  o.org_type,
  o.region_public,
  o.beneficiary_count,
  nr.id as need_request_id,
  nr.title_en as need_title_en,
  nr.title_fr as need_title_fr,
  nr.category,
  nr.target_amount_xaf,
  nr.target_amount_usd,
  nr.estimated_meals,
  case
    when dp.safeguarding_status = 'QUARANTINED_MINORS' then null
    else dp.sanitized_supply_s3_key
  end as sanitized_supply_s3_key,
  dp.sanitized_receipt_s3_key,
  dp.supply_sha256,
  dp.receipt_sha256,
  dp.audit_status,
  dp.safeguarding_status,
  dp.exif_stripped,
  dp.duplicate_max_similarity,
  dp.visual_match_score,
  dp.price_variance_flags,
  dp.extracted_receipt,
  dp.ai_reasoning_en,
  dp.ai_reasoning_fr,
  (coalesce(dp.duplicate_max_similarity, 0) < 0.90) as check_unique_image,
  dp.exif_stripped as check_exif_stripped,
  (dp.safeguarding_status in ('CLEAN', 'REDACTED_FACES', 'QUARANTINED_MINORS')) as check_safeguarding_passed,
  (coalesce(dp.visual_match_score, 0) >= 0.70) as check_receipt_matched,
  (jsonb_array_length(coalesce(dp.price_variance_flags, '[]'::jsonb)) = 0) as check_price_normal,
  dp.audit_report,
  dp.counter_signed_at,
  o.trust_tier as organization_trust_tier,
  o.vouched_by_org_id,
  v.name as vouched_by_org_name
from public.delivery_proofs dp
join public.organizations o on o.id = dp.organization_id
left join public.organizations v on v.id = o.vouched_by_org_id
join public.need_requests nr on nr.id = dp.need_request_id
where dp.audit_status = 'VERIFIED'
  and o.vetting_status = 'VERIFIED';

grant select on public.public_verified_ledger to anon, authenticated;
