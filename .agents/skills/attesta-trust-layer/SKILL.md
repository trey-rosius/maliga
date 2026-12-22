---
name: attesta-trust-layer
description: Builds and maintains Maliga (formerly Attesta), a non-custodial, pluggable AI trust, proof-of-delivery, safeguarding, and public trust-map backbone for orphanages, community projects, and events on AWS Amplify (Gen 3), Next.js, PostgreSQL 17 with RLS and pgvector, passwordless Better Auth (Email OTP), Amazon S3, and Amazon Bedrock. Use when scaffolding, coding, writing SQL migrations, building verification pipelines, exposing headless APIs/webhooks, or preparing hackathon deliverables for this repository.
---

# Maliga — Pluggable Real-World Trust & Verification Backbone

## 1. Product Mission & Scope (Horizontal Engine, Vertical Launch Wedge)

Maliga is a **non-custodial, pluggable AI audit, safeguarding, and public accountability backbone** ("Stripe for real-world proof of work"). Any organization, event, or community plugs into the exact same 5-gate verification engine by selecting a **Policy Pack**, while our inaugural local orphanages serve as the live proving ground.

- **Non-Custodial Principle:** Maliga NEVER holds, routes, or custodies funds. Donors/sponsors pay directly via existing rails (`BANK_TRANSFER`, `MOBILE_MONEY`, `DIRECT_SUPPLIER`, `CASH_HANDOFF`) and log the external reference ID (plus optional PII-redacted transfer proof).
- **Swappable Policy Packs (`organizations.policy_pack`):**
  1. `CHILD_SAFEGUARDING_FOOD` *(Flagship Pilot)* — Strict child safeguarding (auto-quarantine minors, blur all faces, strip EXIF), receipt-to-supply visual match, regional commodity price-band checks, `geo_precision = 'CITY_CLUSTER'` (never exact address).
  2. `EVENT_SPONSORSHIP` — Vendor invoice vs. event setup/delivery photo match, cross-event duplicate receipt detection, public sponsor spend breakdown, `geo_precision = 'EXACT_VENUE'`.
  3. `COMMUNITY_MILESTONE` — Before/after milestone evidence, contractor receipt audit, multi-witness/peer confirmation, `geo_precision = 'NEIGHBORHOOD'`.
- **Anti-Ghosting & Credibility Mechanics:**
  - **Trust Ladder & Web of Trust:** Progressive trust tiers (`PILOT`/`TIER_1_STARTER` → `VERIFIED`/`TIER_2_VERIFIED` → `TRUSTED_VOUCHER`/`TIER_3_ESTABLISHED`) earned by closing verified proof loops, plus peer/supplier vouches (`peer_vouches` + `vouched_by_org_id` reputation staking).
  - **Direct-to-Supplier (`DIRECT_SUPPLIER` / Grossiste) Rail:** Donors/sponsors pay vetted local wholesalers directly; the organization confirms pickup and uploads delivery proof.
  - **Public Overdue Clocks:** Logged pledges set `proof_due_at` (default 7 or 14 days). Past-due items without verified proof surface publicly as `UNVERIFIED_OVERDUE`.
  - **Anonymous-by-Default Donor Attestation (`MLG-XXXX-XXXX`):** Zero donor PII written to the immutable SHA-256 chain; donors verify deliveries privately via their blinded attestation code.

---

## 2. Mandatory Technical Stack (AWS Amplify Gen 3)

Always defer to the official `aws-amplify` Agent Toolkit skill for exact CLI flags, safety confirmations, and deployment mechanics. Never use Amplify Gen 2 constructs (`amplify/data/resource.ts`, AppSync, DynamoDB, Cognito). Always invoke `/usr/local/bin/aws` (`amplifygen3`).

- **Framework:** Next.js 16 (App Router, TypeScript, Tailwind CSS v4) deployed on **AWS Amplify (Gen 3) Basic (Free) Plan** (`amplify.jsonc`, app `attesta-trust-layer`, custom production domain `https://usemaliga.com`).
- **Backend & Database:** Amplify Gen 3 managed **PostgreSQL 17** (`migrations/`).
  - `pgvector` (`extensions.vector(1024)`) for visual reuse detection (`public.find_similar_proofs`).
  - **Strict Additive Migrations Only:** Never edit applied migrations. Every new table/column migration MUST enable RLS, add explicit `GRANT`s to `anon`/`authenticated`, and add covering FK indexes (`aws amplifygen3 local db lint` = 0 warnings).
- **Authentication:** Managed **Better Auth** configured for **passwordless Email 6-Digit OTP** (`emailAndPassword.enabled = false`, `plugins.emailOtp.enabled = true`).
- **First-Party AWS Integrations (Scoped IAM Mode — zero hardcoded credentials):**
  1. **Amazon S3 (`attesta_storage`):** `BUCKET_NAME` & `BUCKET_REGION`.
     - `private/raw/{submissionId}/` → original uploads (strictly private; presigned GET only for authenticated Admin/Owner).
     - `public/sanitized/{submissionId}/` → EXIF-stripped, face-redacted/quarantined evidence and PII-redacted receipts.
  2. **Amazon Bedrock (`attesta_ai`):** `BEDROCK_REGION` (`us.amazon.nova-pro-v1:0` vision + `amazon.titan-embed-image-v1` embeddings).
- **Image Processing:** `sharp` for deterministic EXIF/GPS stripping, SHA-256 hashing, server-side blur/dark-bar redaction, and WebP normalization.

---

## 3. Database Schema (Additive Extensions Over Live Schema)

Existing live tables (10 applied migrations):
- `profiles`, `organizations`, `organization_private_contacts`, `organization_payout_rails`, `need_requests`, `funding_pledges`, `delivery_proofs`, `commodity_benchmarks`, `commodity_price_bands`, `trust_audit_logs`, `public_verified_ledger` view, `public.find_similar_proofs` RPC.

Pluggable Trust Backbone additive tables/columns:
- **`organizations` extensions:** Expand `org_type` (`CHILDRENS_HOME`, `COMMUNITY_KITCHEN`, `COMMUNITY`, `EVENT_ORGANIZER`, `LOCAL_NGO`, `SCHOOL_PROGRAM`), add `policy_pack` (`CHILD_SAFEGUARDING_FOOD` | `EVENT_SPONSORSHIP` | `COMMUNITY_MILESTONE`), `geo_precision` (`CITY_CLUSTER` | `NEIGHBORHOOD` | `EXACT_VENUE`), `lat_public`, `lng_public`, and Trust Ladder cap helpers.
- **`need_requests` extensions:** Support `UNVERIFIED_OVERDUE` status + overdue evaluation from `funding_pledges.proof_due_at`.
- **`funding_pledges` extensions:** Add `supplier_name_optional` and `proof_due_at` (default `now() + interval '14 days'`).
- **`delivery_proofs` extensions:** Add `policy_pack` (default `'CHILD_SAFEGUARDING_FOOD'`), `external_metadata` jsonb (for API callers), and `api_key_id` FK.
- **`peer_vouches`:** `id`, `organization_id`, `voucher_name`, `voucher_role` (`LOCAL_SUPPLIER` | `COMMUNITY_LEAD` | `PARTNER_ORG`), `vouch_note`, `verified_by_admin`, `created_at`.
- **`workspace_api_keys`:** `id`, `organization_id`, `label`, `key_prefix`, `key_hash` (SHA-256, never stored plaintext), `webhook_url`, `webhook_secret`, `is_active`, `last_used_at`, `created_at`.
- **`webhook_deliveries`:** `id`, `api_key_id`, `organization_id`, `proof_id`, `event_type` (`verification.verified` | `verification.flagged` | `verification.needs_review`), `target_url`, `status_code`, `delivered`, `response_snippet`, `created_at`.

---

## 4. The 5-Gate Policy-Aware Verification Engine + Headless API

1. **`POST /api/uploads/presign`** — Scoped S3 presigned PUT URLs under `private/raw/{submissionId}/`.
2. **`POST /api/proofs/verify`** — Policy-aware 5-gate pipeline:
   - **Gate 1 (Hash + EXIF Strip):** SHA-256 on raw bytes + `sharp` EXIF/GPS strip.
   - **Gate 2 (Cross-Ledger Dedup):** Exact SHA-256 + `pgvector` cosine similarity (`>= 0.90` → `FLAGGED`).
   - **Gate 3 (Policy-Aware Safeguarding + Vision Audit):** Bedrock Vision (`zod`-validated JSON).
     - `CHILD_SAFEGUARDING_FOOD`: strict minor quarantine (`QUARANTINED_MINORS`, never published to `public/sanitized/`), face blur (`REDACTED_FACES`), receipt PII dark bars.
     - `EVENT_SPONSORSHIP`: invoice vs. event setup/venue match, cross-event duplicate receipt detection, vendor PII redaction, minor safeguard still respected if minors appear.
     - `COMMUNITY_MILESTONE`: before/after milestone comparison, contractor invoice audit, receipt PII redaction.
   - **Gate 4 (Math + Unit Normalization + Price Bands):** Deterministic arithmetic (`±50 XAF`), 14-day receipt date check, regional `commodity_price_bands` variance check (`>125% max` → non-accusatory `PRICE_VARIANCE_ALERT`).
   - **Gate 5 (Verdict, Certificate, Trust Ladder & Signed Webhooks):** Deterministic verdict, SHA-256 `certificate_hash`, Trust Ladder evaluation, and signed HMAC-SHA256 webhook dispatch (`X-Maliga-Signature: sha256=...`) with delivery log persistence.
3. **`POST /api/v1/verifications` & `GET /api/v1/verifications/[certificateHash]`** — Public developer API authenticated via `Authorization: Bearer mlg_live_...`.
4. **`GET /api/map`** — Privacy-tiered GeoJSON/pin endpoint obeying each workspace's `geo_precision` (`CITY_CLUSTER` rounds coordinates to city centroid with privacy radius; `EXACT_VENUE` returns venue pin).
5. **`GET /api/ledger`** — Returns verified feed, transparent audit funnel telemetry (`verified`, `needsReview`, `flagged`, `overdue`), and overdue/flagged accountability log.

---

## 5. Portals & UX Architecture

1. **`/` — Public Trust Center & Ledger:** 4-card KPI bento (with honest funnel counts), tabs for **Verified Feed**, **Public Trust Map** (interactive Leaflet/OSM map respecting `geo_precision`), **Overdue & Flagged Log**, plus **Attestation Code Lookup (`MLG-XXXX-XXXX`)** and **In-Memory Verification Sandbox**.
2. **`/verify/[certificateHash]` — Shareable Cryptographic Proof Certificate:** Tactile `.receipt-serrated` header, SHA-256 digest, QR code, sanitized evidence, redacted receipt table, 4-layer audit report, peer vouches, bilingual AI reasoning, and copyable HTML/Markdown embed badge.
3. **`/org` — Mobile-First Field Capture PWA (`ORG_STAFF`):** Profile/vetting, Needs, Payouts, Proof of Delivery with IndexedDB offline auto-sync queue, two-party counter-sign, and Peer Vouching.
4. **`/donor` — Donor / Sponsor / CSR Portal (`DONOR`):** Vetted organizations directory (filterable by Policy Pack & Trust Tier) + **My Donations & Receipts** tab with `DIRECT_SUPPLIER` rail, PII-redacted payment receipt upload, and proof-due countdown.
5. **`/admin` — Trust Ops Console (`ADMIN`):** Side-by-side anomaly review queue, organization vetting & Trust Tier/Peer Vouch management, responsiveness ratings, and regional `commodity_benchmarks` editor.
6. **`/developers` — Pluggable Trust API & Webhooks Console:** Generate/revoke scoped `workspace_api_keys`, configure webhook URL + signing secret, copy ready-to-run `curl` for `POST /api/v1/verifications`, and inspect live webhook delivery logs.

---

## 6. Guardrails & Safety Rules

1. **Zero Child Exploitation / Privacy Leaks:** Raw images NEVER leave `private/raw/` without authenticated `ADMIN` authorization. `CHILD_SAFEGUARDING_FOOD` workspaces NEVER expose exact street addresses or exact GPS pins (`geo_precision = 'CITY_CLUSTER'`).
2. **Production Guard:** NEVER run `aws amplifygen3 deploy --env production`, delete environments/integrations, or wipe production data without explicit user confirmation. Work locally and in `preview` (`aws amplifygen3 deploy`).
3. **Never Commit Secrets:** Never commit `.env.local`, `.secrets/`, or plaintext API keys (`workspace_api_keys` stores only `key_prefix` + `SHA-256(key)`).
