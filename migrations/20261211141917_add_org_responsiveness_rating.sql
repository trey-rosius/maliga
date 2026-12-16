-- ============================================================================
-- Trust Ops Responsiveness Rating (1.0 - 5.0) + Note for Vetted Organizations
-- Combined with objective pledge-to-proof turnaround hours to rank responsive
-- homes higher in the Donor Directory without shaming newly onboarded homes.
-- ============================================================================

alter table public.organizations
  add column if not exists responsiveness_rating numeric(2,1),
  add column if not exists responsiveness_note text,
  add column if not exists responsiveness_rated_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'organizations_responsiveness_rating_check'
  ) then
    alter table public.organizations
      add constraint organizations_responsiveness_rating_check
      check (
        responsiveness_rating is null
        or (responsiveness_rating >= 1.0 and responsiveness_rating <= 5.0)
      );
  end if;
end $$;
