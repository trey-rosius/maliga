-- ============================================================================
-- Add Direct Non-Custodial Payout Rails (Mobile Money & Bank Details)
-- Strictly hidden from anon (zero anon grant). Readable by signed-in donors
-- ONLY for VERIFIED organizations, plus matching ORG_STAFF and ADMIN.
-- ============================================================================

create table public.organization_payout_rails (
  organization_id     uuid primary key references public.organizations(id) on delete cascade,
  momo_provider       text check (momo_provider is null or momo_provider in ('MTN_MOMO', 'ORANGE_MONEY', 'BOTH', 'OTHER')),
  momo_number         text,
  momo_account_name   text,
  bank_name           text,
  bank_account_holder text,
  bank_account_number text,
  bank_swift_code     text,
  payment_instructions text,
  updated_at          timestamptz not null default now()
);

alter table public.organization_payout_rails enable row level security;

-- NO grants to anon: banking & Mobile Money numbers are never exposed publicly.
create policy "org_payout_rails_select_auth" on public.organization_payout_rails
  for select to authenticated
  using (
    (select private.is_admin())
    or organization_id = (select private.my_organization_id())
    or exists (
      select 1 from public.organizations o
      where o.id = organization_payout_rails.organization_id
        and o.vetting_status = 'VERIFIED'
    )
  );

create policy "org_payout_rails_insert_staff_or_admin" on public.organization_payout_rails
  for insert to authenticated
  with check (
    (select private.is_admin())
    or organization_id = (select private.my_organization_id())
  );

create policy "org_payout_rails_update_staff_or_admin" on public.organization_payout_rails
  for update to authenticated
  using (
    (select private.is_admin())
    or organization_id = (select private.my_organization_id())
  )
  with check (
    (select private.is_admin())
    or organization_id = (select private.my_organization_id())
  );

create policy "org_payout_rails_delete_admin" on public.organization_payout_rails
  for delete to authenticated
  using ((select private.is_admin()));

grant select, insert, update, delete on public.organization_payout_rails to authenticated;
