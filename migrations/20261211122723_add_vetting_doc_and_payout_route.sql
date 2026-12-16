-- Add private MINAS / Arrêté / Association legal vetting document columns
-- (strictly inside RLS-protected organization_private_contacts — Admin & matching Staff ONLY)
alter table public.organization_private_contacts
  add column if not exists legal_doc_type text,
  add column if not exists legal_registration_number text,
  add column if not exists legal_doc_s3_key text;

alter table public.organization_private_contacts
  drop constraint if exists org_private_contacts_legal_doc_s3_key_check;

alter table public.organization_private_contacts
  add constraint org_private_contacts_legal_doc_s3_key_check
  check (
    legal_doc_s3_key is null
    or legal_doc_s3_key like 'private/vetting/%'
  );

-- Add Preferred Payout Route toggle (Wholesale Supplier / Grossiste vs Verified Org MoMo/Bank)
alter table public.organization_payout_rails
  add column if not exists preferred_payout_route text not null default 'WHOLESALE_SUPPLIER',
  add column if not exists preferred_supplier_name text,
  add column if not exists preferred_supplier_phone text;

alter table public.organization_payout_rails
  drop constraint if exists org_payout_rails_preferred_route_check;

alter table public.organization_payout_rails
  add constraint org_payout_rails_preferred_route_check
  check (preferred_payout_route in ('WHOLESALE_SUPPLIER', 'DIRECT_ORG_ACCOUNT'));
