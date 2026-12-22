-- ============================================================================
-- Migration: Pluggable Trust Backbone — Policy Packs, Privacy-Tiered Map,
--            Trust Ladder, Overdue Clocks, Peer Vouches, Headless API Keys
--            & Signed Webhook Delivery Logs.
-- Strictly additive & idempotent; never alters existing certificate_hash chain.
-- ============================================================================

-- 1. Organizations: Expand org_type + add Policy Packs, Geo-Precision & Trust Ladder
alter table public.organizations
  drop constraint if exists organizations_org_type_check;

alter table public.organizations
  add constraint organizations_org_type_check
  check (
    org_type in (
      'CHILDRENS_HOME',
      'COMMUNITY_KITCHEN',
      'COMMUNITY',
      'EVENT_ORGANIZER',
      'LOCAL_NGO',
      'SCHOOL_PROGRAM'
    )
  );

alter table public.organizations
  add column if not exists policy_pack text not null default 'CHILD_SAFEGUARDING_FOOD'
    check (policy_pack in ('CHILD_SAFEGUARDING_FOOD', 'EVENT_SPONSORSHIP', 'COMMUNITY_MILESTONE')),
  add column if not exists geo_precision text not null default 'CITY_CLUSTER'
    check (geo_precision in ('CITY_CLUSTER', 'NEIGHBORHOOD', 'EXACT_VENUE')),
  add column if not exists lat_public double precision
    check (lat_public is null or (lat_public >= -90 and lat_public <= 90)),
  add column if not exists lng_public double precision
    check (lng_public is null or (lng_public >= -180 and lng_public <= 180)),
  add column if not exists ladder_tier text not null default 'TIER_1_STARTER'
    check (ladder_tier in ('TIER_1_STARTER', 'TIER_2_VERIFIED', 'TIER_3_ESTABLISHED'));

create index if not exists organizations_policy_pack_idx
  on public.organizations (policy_pack);

create index if not exists organizations_ladder_tier_idx
  on public.organizations (ladder_tier);

-- Backfill existing verified organizations to TIER_2_VERIFIED (or TIER_3_ESTABLISHED for TRUSTED_VOUCHER)
update public.organizations
set ladder_tier = case
  when trust_tier = 'TRUSTED_VOUCHER' then 'TIER_3_ESTABLISHED'
  when vetting_status = 'VERIFIED' then 'TIER_2_VERIFIED'
  else 'TIER_1_STARTER'
end
where ladder_tier = 'TIER_1_STARTER'
  and vetting_status = 'VERIFIED';

-- 2. Need Requests (Funding Items): Add UNVERIFIED_OVERDUE status & custom impact unit
alter table public.need_requests
  drop constraint if exists need_requests_status_check;

alter table public.need_requests
  add constraint need_requests_status_check
  check (status in ('OPEN', 'FUNDED', 'SUBMITTED', 'VERIFIED', 'UNVERIFIED_OVERDUE'));

alter table public.need_requests
  add column if not exists estimated_impact_label text;

-- 3. Funding Pledges: Add SPONSOR donor_type, supplier_name_optional & proof_due_at overdue clock
alter table public.funding_pledges
  drop constraint if exists funding_pledges_donor_type_check;

alter table public.funding_pledges
  add constraint funding_pledges_donor_type_check
  check (donor_type in ('DIASPORA_GROUP', 'CSR', 'FOUNDATION', 'SPONSOR', 'INDIVIDUAL'));

alter table public.funding_pledges
  add column if not exists supplier_name_optional text,
  add column if not exists proof_due_at timestamptz not null default (now() + interval '14 days');

create index if not exists funding_pledges_proof_due_at_idx
  on public.funding_pledges (proof_due_at);

-- 4. Workspace API Keys (Headless POST /api/v1/verifications + HMAC Webhooks)
create table if not exists public.workspace_api_keys (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  label           text not null default 'Default API Key',
  key_prefix      text not null,
  key_hash        text unique not null,
  webhook_url     text,
  webhook_secret  text,
  is_active       boolean not null default true,
  last_used_at    timestamptz,
  created_by      text,
  created_at      timestamptz not null default now()
);

create index if not exists workspace_api_keys_org_idx
  on public.workspace_api_keys (organization_id, created_at desc);

alter table public.workspace_api_keys enable row level security;

create policy "workspace_api_keys_select_auth"
  on public.workspace_api_keys
  for select
  to authenticated
  using (
    (select private.is_admin())
    or organization_id = (select private.my_organization_id())
  );

create policy "workspace_api_keys_insert_auth"
  on public.workspace_api_keys
  for insert
  to authenticated
  with check (
    (select private.is_admin())
    or organization_id = (select private.my_organization_id())
  );

create policy "workspace_api_keys_update_auth"
  on public.workspace_api_keys
  for update
  to authenticated
  using (
    (select private.is_admin())
    or organization_id = (select private.my_organization_id())
  )
  with check (
    (select private.is_admin())
    or organization_id = (select private.my_organization_id())
  );

create policy "workspace_api_keys_delete_auth"
  on public.workspace_api_keys
  for delete
  to authenticated
  using (
    (select private.is_admin())
    or organization_id = (select private.my_organization_id())
  );

grant select, insert, update, delete on public.workspace_api_keys to authenticated;

-- 5. Delivery Proofs: Add policy_pack, external_metadata & api_key_id
alter table public.delivery_proofs
  add column if not exists policy_pack text not null default 'CHILD_SAFEGUARDING_FOOD'
    check (policy_pack in ('CHILD_SAFEGUARDING_FOOD', 'EVENT_SPONSORSHIP', 'COMMUNITY_MILESTONE')),
  add column if not exists external_metadata jsonb not null default '{}'::jsonb,
  add column if not exists api_key_id uuid references public.workspace_api_keys(id) on delete set null;

create index if not exists delivery_proofs_api_key_id_idx
  on public.delivery_proofs (api_key_id);

create index if not exists delivery_proofs_policy_pack_idx
  on public.delivery_proofs (policy_pack);

-- Explicit column-level SELECT grants for security_invoker public_verified_ledger view
grant select (policy_pack) on public.delivery_proofs to anon, authenticated;
grant select (external_metadata, api_key_id) on public.delivery_proofs to authenticated;

-- 6. Peer & Supplier Vouches (Local wholesalers, community leads, partner orgs)
create table if not exists public.peer_vouches (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid not null references public.organizations(id) on delete cascade,
  voucher_name      text not null,
  voucher_role      text not null check (voucher_role in ('LOCAL_SUPPLIER', 'COMMUNITY_LEAD', 'PARTNER_ORG')),
  vouch_note        text not null,
  verified_by_admin boolean not null default false,
  created_by        text,
  created_at        timestamptz not null default now()
);

create index if not exists peer_vouches_org_idx
  on public.peer_vouches (organization_id, created_at desc);

alter table public.peer_vouches enable row level security;

create policy "peer_vouches_select_anon"
  on public.peer_vouches
  for select
  to anon
  using (verified_by_admin = true);

create policy "peer_vouches_select_authenticated"
  on public.peer_vouches
  for select
  to authenticated
  using (
    verified_by_admin = true
    or (select private.is_admin())
    or organization_id = (select private.my_organization_id())
  );

create policy "peer_vouches_insert_admin"
  on public.peer_vouches
  for insert
  to authenticated
  with check ((select private.is_admin()));

create policy "peer_vouches_update_admin"
  on public.peer_vouches
  for update
  to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

create policy "peer_vouches_delete_admin"
  on public.peer_vouches
  for delete
  to authenticated
  using ((select private.is_admin()));

grant select on public.peer_vouches to anon, authenticated;
grant insert, update, delete on public.peer_vouches to authenticated;

-- 7. Signed Webhook Delivery Logs (Admin & matching Workspace Staff only)
create table if not exists public.webhook_deliveries (
  id               uuid primary key default gen_random_uuid(),
  api_key_id       uuid references public.workspace_api_keys(id) on delete set null,
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  proof_id         uuid references public.delivery_proofs(id) on delete set null,
  event_type       text not null check (
    event_type in (
      'verification.verified',
      'verification.flagged',
      'verification.needs_review'
    )
  ),
  target_url       text not null,
  status_code      integer,
  delivered        boolean not null default false,
  response_snippet text,
  created_at       timestamptz not null default now()
);

create index if not exists webhook_deliveries_org_idx
  on public.webhook_deliveries (organization_id, created_at desc);

create index if not exists webhook_deliveries_api_key_idx
  on public.webhook_deliveries (api_key_id);

create index if not exists webhook_deliveries_proof_idx
  on public.webhook_deliveries (proof_id);

alter table public.webhook_deliveries enable row level security;

create policy "webhook_deliveries_select_auth"
  on public.webhook_deliveries
  for select
  to authenticated
  using (
    (select private.is_admin())
    or organization_id = (select private.my_organization_id())
  );

create policy "webhook_deliveries_insert_admin"
  on public.webhook_deliveries
  for insert
  to authenticated
  with check ((select private.is_admin()));

grant select, insert on public.webhook_deliveries to authenticated;

-- 8. Extend Public Verified Ledger View (appending new non-PII columns at the end)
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
  v.name as vouched_by_org_name,
  o.policy_pack,
  o.geo_precision,
  o.lat_public,
  o.lng_public,
  o.ladder_tier,
  dp.policy_pack as proof_policy_pack
from public.delivery_proofs dp
join public.organizations o on o.id = dp.organization_id
left join public.organizations v on v.id = o.vouched_by_org_id
join public.need_requests nr on nr.id = dp.need_request_id
where dp.audit_status = 'VERIFIED'
  and o.vetting_status = 'VERIFIED';

grant select on public.public_verified_ledger to anon, authenticated;
