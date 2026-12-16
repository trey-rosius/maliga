-- ============================================================================
-- Attesta Trust & Safeguarding Layer — Initial PostgreSQL 17 Schema
-- Includes: pgvector, core tables, non-recursive private RLS helpers,
-- strict RLS policies, column-level security, pgvector similarity RPC,
-- and public_verified_ledger (security_invoker = true) view.
-- ============================================================================

-- 1. Enable pgvector in the extensions schema (Amplify Gen 3 allowlist)
create extension if not exists "vector" with schema extensions cascade;

-- 2. Private schema for SECURITY DEFINER RLS helpers (never exposed by Data API)
create schema if not exists private;

-- ============================================================================
-- 3. Core Tables
-- ============================================================================

-- 3.1 Grassroots Organizations (Public-safe directory fields ONLY)
create table public.organizations (
  id                uuid primary key default gen_random_uuid(),
  slug              text unique not null,
  name              text not null,
  org_type          text not null check (org_type in ('CHILDRENS_HOME', 'COMMUNITY_KITCHEN', 'LOCAL_NGO', 'SCHOOL_PROGRAM')),
  region_public     text not null,
  vetting_status    text not null default 'PENDING' check (vetting_status in ('PENDING', 'VERIFIED', 'SUSPENDED')),
  beneficiary_count integer check (beneficiary_count is null or beneficiary_count >= 0),
  created_at        timestamptz not null default now()
);

create index organizations_vetting_status_idx on public.organizations (vetting_status);

-- 3.2 Private Organization Director Contacts (Admin & matching ORG_STAFF ONLY)
create table public.organization_private_contacts (
  organization_id        uuid primary key references public.organizations(id) on delete cascade,
  director_name_private  text not null,
  director_phone_private text not null,
  director_email_private text,
  street_address_private text,
  updated_at             timestamptz not null default now()
);

-- 3.3 User Profiles (Better Auth user IDs are text; auth.uid() returns text)
create table public.profiles (
  id              text primary key default auth.uid() references auth."user"(id) on delete cascade,
  role            text not null default 'DONOR' check (role in ('ADMIN', 'ORG_STAFF', 'DONOR')),
  full_name       text not null,
  organization_id uuid references public.organizations(id) on delete set null,
  preferred_lang  text not null default 'en' check (preferred_lang in ('en', 'fr')),
  created_at      timestamptz not null default now()
);

create index profiles_organization_id_idx on public.profiles (organization_id);
create index profiles_role_idx on public.profiles (role);

-- 3.4 Non-recursive RLS Helper Functions in private schema
create or replace function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles
    where id = (select auth.uid())
      and role = 'ADMIN'
  );
$$;

create or replace function private.my_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select role
  from public.profiles
  where id = (select auth.uid());
$$;

create or replace function private.my_organization_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select organization_id
  from public.profiles
  where id = (select auth.uid())
    and role = 'ORG_STAFF';
$$;

revoke all on schema private from public, anon;
grant usage on schema private to authenticated;
revoke execute on function private.is_admin() from public, anon;
revoke execute on function private.my_role() from public, anon;
revoke execute on function private.my_organization_id() from public, anon;
grant execute on function private.is_admin() to authenticated;
grant execute on function private.my_role() to authenticated;
grant execute on function private.my_organization_id() to authenticated;

-- 3.5 Need Requests (Proof of Need)
create table public.need_requests (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid not null references public.organizations(id) on delete cascade,
  title_en          text not null,
  title_fr          text not null,
  category          text not null default 'FOOD_SUPPLIES',
  expected_items    jsonb not null default '[]'::jsonb,
  target_amount_xaf integer not null check (target_amount_xaf > 0),
  target_amount_usd numeric(10,2) not null check (target_amount_usd > 0),
  estimated_meals   integer check (estimated_meals is null or estimated_meals >= 0),
  status            text not null default 'OPEN' check (status in ('OPEN', 'FUNDED', 'SUBMITTED', 'VERIFIED')),
  created_at        timestamptz not null default now()
);

create index need_requests_organization_id_idx on public.need_requests (organization_id);
create index need_requests_status_idx on public.need_requests (status, created_at desc);

-- 3.6 Funding Pledges (Non-Custodial External Transfer Log — Attesta holds $0)
create table public.funding_pledges (
  id              uuid primary key default gen_random_uuid(),
  need_request_id uuid not null references public.need_requests(id) on delete cascade,
  donor_user_id   text default auth.uid(),
  donor_org_name  text not null,
  donor_type      text not null check (donor_type in ('DIASPORA_GROUP', 'CSR', 'FOUNDATION', 'INDIVIDUAL')),
  amount_xaf      integer not null check (amount_xaf > 0),
  amount_usd      numeric(10,2) check (amount_usd is null or amount_usd >= 0),
  payment_rail    text not null check (payment_rail in ('BANK_TRANSFER', 'MOBILE_MONEY', 'DIRECT_SUPPLIER', 'CASH_HANDOFF')),
  external_ref_id text not null,
  is_public_donor boolean not null default false,
  created_at      timestamptz not null default now()
);

create index funding_pledges_need_request_id_idx on public.funding_pledges (need_request_id);
create index funding_pledges_donor_user_id_idx on public.funding_pledges (donor_user_id);

-- 3.7 Delivery Proofs (5-Gate AI Verification & Child Safeguarding Records)
create table public.delivery_proofs (
  id                       uuid primary key default gen_random_uuid(),
  need_request_id          uuid not null references public.need_requests(id) on delete cascade,
  organization_id          uuid not null references public.organizations(id) on delete cascade,
  submitted_by             text not null default auth.uid(),
  raw_supply_s3_key        text not null,
  raw_receipt_s3_key       text not null,
  sanitized_supply_s3_key  text,
  sanitized_receipt_s3_key text,
  supply_sha256            text not null,
  receipt_sha256           text not null,
  supply_embedding         extensions.vector(1024),
  receipt_embedding        extensions.vector(1024),
  audit_status             text not null default 'PENDING' check (audit_status in ('PENDING', 'VERIFIED', 'NEEDS_REVIEW', 'FLAGGED')),
  safeguarding_status      text not null default 'PENDING' check (safeguarding_status in ('PENDING', 'CLEAN', 'REDACTED_FACES', 'QUARANTINED_MINORS')),
  exif_stripped            boolean not null default false,
  duplicate_max_similarity numeric(5,4),
  extracted_receipt        jsonb,
  visual_match_score       numeric(4,2),
  price_variance_flags     jsonb not null default '[]'::jsonb,
  ai_reasoning_en          text,
  ai_reasoning_fr          text,
  certificate_hash         text unique,
  is_demo                  boolean not null default false,
  reviewed_by              text,
  reviewed_notes           text,
  verified_at              timestamptz,
  created_at               timestamptz not null default now()
);

create index delivery_proofs_need_request_id_idx on public.delivery_proofs (need_request_id);
create index delivery_proofs_organization_id_idx on public.delivery_proofs (organization_id);
create index delivery_proofs_submitted_by_idx on public.delivery_proofs (submitted_by);
create index delivery_proofs_audit_status_idx on public.delivery_proofs (audit_status, is_demo, verified_at desc);
create index delivery_proofs_supply_sha256_idx on public.delivery_proofs (supply_sha256);
create index delivery_proofs_receipt_sha256_idx on public.delivery_proofs (receipt_sha256);
create index delivery_proofs_supply_embedding_hnsw_idx
  on public.delivery_proofs using hnsw (supply_embedding extensions.vector_cosine_ops);
create index delivery_proofs_receipt_embedding_hnsw_idx
  on public.delivery_proofs using hnsw (receipt_embedding extensions.vector_cosine_ops);

-- 3.8 Regional Commodity Benchmarks (Local Market Price Sanity Checks)
create table public.commodity_benchmarks (
  id              uuid primary key default gen_random_uuid(),
  region          text not null,
  commodity_key   text not null,
  display_name_en text not null,
  display_name_fr text not null,
  min_price_xaf   integer not null check (min_price_xaf > 0),
  max_price_xaf   integer not null check (max_price_xaf >= min_price_xaf),
  updated_at      timestamptz not null default now(),
  constraint commodity_benchmarks_region_key_uniq unique (region, commodity_key)
);

create index commodity_benchmarks_region_idx on public.commodity_benchmarks (region);

-- ============================================================================
-- 4. Row-Level Security (RLS) & Explicit Grants
-- ============================================================================

-- 4.1 organizations
alter table public.organizations enable row level security;

create policy "organizations_select_anon" on public.organizations
  for select to anon
  using (vetting_status = 'VERIFIED');

create policy "organizations_select_authenticated" on public.organizations
  for select to authenticated
  using (
    vetting_status = 'VERIFIED'
    or (select private.is_admin())
    or id = (select private.my_organization_id())
  );

create policy "organizations_insert_admin" on public.organizations
  for insert to authenticated
  with check ((select private.is_admin()));

create policy "organizations_update_admin" on public.organizations
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

create policy "organizations_delete_admin" on public.organizations
  for delete to authenticated
  using ((select private.is_admin()));

grant select on public.organizations to anon, authenticated;
grant insert, update, delete on public.organizations to authenticated;

-- 4.2 organization_private_contacts (NEVER granted to anon)
alter table public.organization_private_contacts enable row level security;

create policy "org_private_contacts_select_auth" on public.organization_private_contacts
  for select to authenticated
  using (
    (select private.is_admin())
    or organization_id = (select private.my_organization_id())
  );

create policy "org_private_contacts_insert_admin" on public.organization_private_contacts
  for insert to authenticated
  with check ((select private.is_admin()));

create policy "org_private_contacts_update_admin" on public.organization_private_contacts
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

create policy "org_private_contacts_delete_admin" on public.organization_private_contacts
  for delete to authenticated
  using ((select private.is_admin()));

grant select, insert, update, delete on public.organization_private_contacts to authenticated;

-- 4.3 profiles (NEVER granted to anon; prevents self-role escalation)
alter table public.profiles enable row level security;

create policy "profiles_select_own_or_admin" on public.profiles
  for select to authenticated
  using (
    id = (select auth.uid())
    or (select private.is_admin())
  );

create policy "profiles_insert_self_donor_or_admin" on public.profiles
  for insert to authenticated
  with check (
    (id = (select auth.uid()) and role = 'DONOR' and organization_id is null)
    or (select private.is_admin())
  );

create policy "profiles_update_own_safe_or_admin" on public.profiles
  for update to authenticated
  using (
    id = (select auth.uid())
    or (select private.is_admin())
  )
  with check (
    (select private.is_admin())
    or (
      id = (select auth.uid())
      and role = (select private.my_role())
      and organization_id is not distinct from (select private.my_organization_id())
    )
  );

create policy "profiles_delete_admin" on public.profiles
  for delete to authenticated
  using ((select private.is_admin()));

grant select, insert, update, delete on public.profiles to authenticated;

-- 4.4 need_requests
alter table public.need_requests enable row level security;

create policy "need_requests_select_anon" on public.need_requests
  for select to anon
  using (
    exists (
      select 1 from public.organizations o
      where o.id = need_requests.organization_id
        and o.vetting_status = 'VERIFIED'
    )
  );

create policy "need_requests_select_authenticated" on public.need_requests
  for select to authenticated
  using (
    exists (
      select 1 from public.organizations o
      where o.id = need_requests.organization_id
        and o.vetting_status = 'VERIFIED'
    )
    or (select private.is_admin())
    or organization_id = (select private.my_organization_id())
  );

create policy "need_requests_insert_staff_or_admin" on public.need_requests
  for insert to authenticated
  with check (
    (select private.is_admin())
    or organization_id = (select private.my_organization_id())
  );

create policy "need_requests_update_staff_or_admin" on public.need_requests
  for update to authenticated
  using (
    (select private.is_admin())
    or organization_id = (select private.my_organization_id())
  )
  with check (
    (select private.is_admin())
    or organization_id = (select private.my_organization_id())
  );

create policy "need_requests_delete_admin" on public.need_requests
  for delete to authenticated
  using ((select private.is_admin()));

grant select on public.need_requests to anon, authenticated;
grant insert, update, delete on public.need_requests to authenticated;

-- 4.5 funding_pledges (NEVER granted to anon; external_ref_id stays private)
alter table public.funding_pledges enable row level security;

create policy "funding_pledges_select_auth" on public.funding_pledges
  for select to authenticated
  using (
    donor_user_id = (select auth.uid())
    or (select private.is_admin())
    or exists (
      select 1 from public.need_requests nr
      where nr.id = funding_pledges.need_request_id
        and nr.organization_id = (select private.my_organization_id())
    )
  );

create policy "funding_pledges_insert_auth" on public.funding_pledges
  for insert to authenticated
  with check (
    donor_user_id = (select auth.uid())
    or (select private.is_admin())
  );

create policy "funding_pledges_update_own_or_admin" on public.funding_pledges
  for update to authenticated
  using (
    donor_user_id = (select auth.uid())
    or (select private.is_admin())
  )
  with check (
    donor_user_id = (select auth.uid())
    or (select private.is_admin())
  );

create policy "funding_pledges_delete_admin" on public.funding_pledges
  for delete to authenticated
  using ((select private.is_admin()));

grant select, insert, update, delete on public.funding_pledges to authenticated;

-- 4.6 delivery_proofs
-- Strict column-level SELECT grants: raw_*_s3_key and embeddings are NEVER
-- granted to anon or authenticated. Only verified server routes (service_role)
-- read raw S3 keys or mutate delivery_proofs through the 5-gate pipeline.
alter table public.delivery_proofs enable row level security;

create policy "delivery_proofs_select_anon" on public.delivery_proofs
  for select to anon
  using (audit_status = 'VERIFIED');

create policy "delivery_proofs_select_authenticated" on public.delivery_proofs
  for select to authenticated
  using (
    audit_status = 'VERIFIED'
    or (select private.is_admin())
    or organization_id = (select private.my_organization_id())
    or exists (
      select 1 from public.funding_pledges fp
      where fp.need_request_id = delivery_proofs.need_request_id
        and fp.donor_user_id = (select auth.uid())
    )
  );

grant select (
  id,
  need_request_id,
  organization_id,
  sanitized_supply_s3_key,
  sanitized_receipt_s3_key,
  supply_sha256,
  receipt_sha256,
  audit_status,
  safeguarding_status,
  exif_stripped,
  duplicate_max_similarity,
  extracted_receipt,
  visual_match_score,
  price_variance_flags,
  ai_reasoning_en,
  ai_reasoning_fr,
  certificate_hash,
  is_demo,
  verified_at,
  created_at
) on public.delivery_proofs to anon;

grant select (
  id,
  need_request_id,
  organization_id,
  submitted_by,
  sanitized_supply_s3_key,
  sanitized_receipt_s3_key,
  supply_sha256,
  receipt_sha256,
  audit_status,
  safeguarding_status,
  exif_stripped,
  duplicate_max_similarity,
  extracted_receipt,
  visual_match_score,
  price_variance_flags,
  ai_reasoning_en,
  ai_reasoning_fr,
  certificate_hash,
  is_demo,
  reviewed_by,
  reviewed_notes,
  verified_at,
  created_at
) on public.delivery_proofs to authenticated;

-- 4.7 commodity_benchmarks (Public reference pricing, Admin-managed)
alter table public.commodity_benchmarks enable row level security;

create policy "commodity_benchmarks_select_anon" on public.commodity_benchmarks
  for select to anon
  using (min_price_xaf > 0);

create policy "commodity_benchmarks_select_authenticated" on public.commodity_benchmarks
  for select to authenticated
  using (min_price_xaf > 0);

create policy "commodity_benchmarks_insert_admin" on public.commodity_benchmarks
  for insert to authenticated
  with check ((select private.is_admin()));

create policy "commodity_benchmarks_update_admin" on public.commodity_benchmarks
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

create policy "commodity_benchmarks_delete_admin" on public.commodity_benchmarks
  for delete to authenticated
  using ((select private.is_admin()));

grant select on public.commodity_benchmarks to anon, authenticated;
grant insert, update, delete on public.commodity_benchmarks to authenticated;

-- ============================================================================
-- 5. pgvector Visual Reuse Detection RPC (Server-side service_role only)
-- ============================================================================

create or replace function public.find_similar_proofs(
  query_embedding extensions.vector(1024),
  exclude_id      uuid default null,
  threshold       double precision default 0.90,
  target_kind     text default 'supply'
)
returns table (
  proof_id        uuid,
  organization_id uuid,
  similarity      double precision,
  certificate_hash text,
  is_demo         boolean,
  created_at      timestamptz
)
language sql
stable
set search_path = ''
as $$
  select
    dp.id as proof_id,
    dp.organization_id,
    (
      case
        when target_kind = 'receipt' then 1.0 - (dp.receipt_embedding operator(extensions.<=>) query_embedding)
        else 1.0 - (dp.supply_embedding operator(extensions.<=>) query_embedding)
      end
    )::double precision as similarity,
    dp.certificate_hash,
    dp.is_demo,
    dp.created_at
  from public.delivery_proofs dp
  where (exclude_id is null or dp.id <> exclude_id)
    and (
      (target_kind = 'receipt'
        and dp.receipt_embedding is not null
        and (1.0 - (dp.receipt_embedding operator(extensions.<=>) query_embedding)) >= threshold)
      or
      (target_kind <> 'receipt'
        and dp.supply_embedding is not null
        and (1.0 - (dp.supply_embedding operator(extensions.<=>) query_embedding)) >= threshold)
    )
  order by similarity desc
  limit 5;
$$;

revoke execute on function public.find_similar_proofs(extensions.vector, uuid, double precision, text)
  from public, anon, authenticated;

-- ============================================================================
-- 6. Public Verified Ledger View (security_invoker = true)
-- Exposes ONLY sanitized S3 keys, city/region, redacted receipt summary,
-- checklist booleans, and certificate_hash. NEVER exposes raw S3 keys or PII.
-- ============================================================================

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
  (jsonb_array_length(coalesce(dp.price_variance_flags, '[]'::jsonb)) = 0) as check_price_normal
from public.delivery_proofs dp
join public.organizations o on o.id = dp.organization_id
join public.need_requests nr on nr.id = dp.need_request_id
where dp.audit_status = 'VERIFIED'
  and o.vetting_status = 'VERIFIED';

grant select on public.public_verified_ledger to anon, authenticated;
