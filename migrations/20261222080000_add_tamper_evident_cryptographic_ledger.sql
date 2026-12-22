-- ============================================================================
-- Migration: 4-Layer Tamper-Evident Cryptographic Ledger
--   - public.ledger_events  (strictly append-only hash chain + ECDSA P-256 sig)
--   - public.ledger_anchors (external Sigstore Rekor transparency checkpoints)
--   - BEFORE UPDATE OR DELETE immutability triggers on BOTH tables
--   - Advisory-locked concurrency-safe RPCs (zero chain forks under concurrency)
--   - Strict RLS + SELECT-only grants for anon/authenticated
-- ============================================================================

-- 1. Append-Only Cryptographic Event Log
create table if not exists public.ledger_events (
  seq               bigint generated always as identity primary key,
  id                uuid not null unique default gen_random_uuid(),
  event_type        text not null check (
    event_type in (
      'PLEDGE_LOGGED',
      'PROOF_SUBMITTED',
      'PROOF_VERIFIED',
      'PROOF_NEEDS_REVIEW',
      'PROOF_FLAGGED',
      'ADMIN_OVERRIDE',
      'PLEDGE_OVERDUE'
    )
  ),
  entity_type       text not null check (
    entity_type in ('FUNDING_PLEDGE', 'DELIVERY_PROOF', 'ORGANIZATION')
  ),
  entity_id         uuid not null,
  certificate_hash  text,
  payload           jsonb not null,
  canonical_payload text not null,
  prev_hash         text not null,
  entry_hash        text not null unique,
  signing_key_id    text not null,
  signature_b64     text not null,
  event_timestamp   timestamptz not null default now()
);

create index if not exists ledger_events_certificate_hash_idx
  on public.ledger_events (certificate_hash)
  where certificate_hash is not null;

create index if not exists ledger_events_entity_idx
  on public.ledger_events (entity_type, entity_id, seq asc);

create index if not exists ledger_events_event_type_idx
  on public.ledger_events (event_type, seq desc);

-- 2. External Public Transparency Log Checkpoints (Sigstore Rekor)
create table if not exists public.ledger_anchors (
  id                  uuid primary key default gen_random_uuid(),
  from_seq            bigint not null check (from_seq > 0),
  to_seq              bigint not null check (to_seq >= from_seq),
  head_hash           text not null,
  anchor_provider     text not null default 'SIGSTORE_REKOR',
  external_log_index  bigint,
  external_entry_uuid text,
  external_verify_url text,
  inclusion_proof     jsonb,
  anchored_at         timestamptz not null default now()
);

create index if not exists ledger_anchors_to_seq_idx
  on public.ledger_anchors (to_seq desc, anchored_at desc);

-- 3. Database-Enforced Immutability Triggers (Unconditionally block UPDATE & DELETE)
create or replace function public.prevent_ledger_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Cryptographic ledger is strictly append-only: UPDATE and DELETE are forbidden on %', TG_TABLE_NAME;
end;
$$;

drop trigger if exists ledger_events_prevent_mutation on public.ledger_events;
create trigger ledger_events_prevent_mutation
  before update or delete on public.ledger_events
  for each row
  execute function public.prevent_ledger_mutation();

drop trigger if exists ledger_anchors_prevent_mutation on public.ledger_anchors;
create trigger ledger_anchors_prevent_mutation
  before update or delete on public.ledger_anchors
  for each row
  execute function public.prevent_ledger_mutation();

-- 4. Concurrency-Safe Advisory-Locked Chain Helpers (service_role only)
create or replace function public.get_ledger_head_locked()
returns table (
  head_seq bigint,
  head_hash text
)
language plpgsql
set search_path = ''
as $$
declare
  v_seq bigint;
  v_hash text;
begin
  perform pg_advisory_xact_lock(hashtext('public.ledger_events'));

  select le.seq, le.entry_hash
  into v_seq, v_hash
  from public.ledger_events le
  order by le.seq desc
  limit 1;

  return query
  select coalesce(v_seq, 0::bigint), coalesce(v_hash, 'GENESIS');
end;
$$;

create or replace function public.insert_ledger_event_locked(
  p_event_type        text,
  p_entity_type       text,
  p_entity_id         uuid,
  p_certificate_hash  text,
  p_payload           jsonb,
  p_canonical_payload text,
  p_expected_prev_hash text,
  p_entry_hash        text,
  p_signing_key_id    text,
  p_signature_b64     text,
  p_event_timestamp   timestamptz
)
returns table (
  seq bigint,
  id uuid,
  prev_hash text,
  entry_hash text,
  signing_key_id text,
  signature_b64 text,
  event_timestamp timestamptz
)
language plpgsql
set search_path = ''
as $$
declare
  v_actual_prev text;
begin
  -- Serialize every append transactionally so concurrent writers can NEVER fork the chain
  perform pg_advisory_xact_lock(hashtext('public.ledger_events'));

  select le.entry_hash
  into v_actual_prev
  from public.ledger_events le
  order by le.seq desc
  limit 1;

  v_actual_prev := coalesce(v_actual_prev, 'GENESIS');

  if v_actual_prev <> p_expected_prev_hash then
    raise exception 'LEDGER_HEAD_CONFLICT: expected %, actual %', p_expected_prev_hash, v_actual_prev
      using errcode = 'P0001';
  end if;

  return query
  insert into public.ledger_events (
    event_type,
    entity_type,
    entity_id,
    certificate_hash,
    payload,
    canonical_payload,
    prev_hash,
    entry_hash,
    signing_key_id,
    signature_b64,
    event_timestamp
  )
  values (
    p_event_type,
    p_entity_type,
    p_entity_id,
    p_certificate_hash,
    p_payload,
    p_canonical_payload,
    v_actual_prev,
    p_entry_hash,
    p_signing_key_id,
    p_signature_b64,
    p_event_timestamp
  )
  returning
    public.ledger_events.seq,
    public.ledger_events.id,
    public.ledger_events.prev_hash,
    public.ledger_events.entry_hash,
    public.ledger_events.signing_key_id,
    public.ledger_events.signature_b64,
    public.ledger_events.event_timestamp;
end;
$$;

revoke execute on function public.get_ledger_head_locked() from public, anon, authenticated;
revoke execute on function public.insert_ledger_event_locked(
  text, text, uuid, text, jsonb, text, text, text, text, text, timestamptz
) from public, anon, authenticated;

-- 5. Strict Row-Level Security & SELECT-Only Grants (Zero UPDATE/DELETE/INSERT for anon & authenticated)
alter table public.ledger_events enable row level security;
alter table public.ledger_anchors enable row level security;

create policy "ledger_events_select_anon"
  on public.ledger_events
  for select
  to anon
  using (seq > 0);

create policy "ledger_events_select_authenticated"
  on public.ledger_events
  for select
  to authenticated
  using (seq > 0);

create policy "ledger_anchors_select_anon"
  on public.ledger_anchors
  for select
  to anon
  using (to_seq > 0);

create policy "ledger_anchors_select_authenticated"
  on public.ledger_anchors
  for select
  to authenticated
  using (to_seq > 0);

revoke insert, update, delete on public.ledger_events from anon, authenticated;
revoke insert, update, delete on public.ledger_anchors from anon, authenticated;
grant select on public.ledger_events to anon, authenticated;
grant select on public.ledger_anchors to anon, authenticated;
