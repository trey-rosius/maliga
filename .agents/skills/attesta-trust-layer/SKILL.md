---
name: attesta-trust-layer
description: Builds and maintains Attesta, a non-custodial AI audit, proof-of-delivery, and child-safeguarding trust layer for grassroots philanthropy on AWS Amplify (Gen 3), Next.js, PostgreSQL 17 with RLS and pgvector, Better Auth, Amazon S3, and Amazon Bedrock. Use when scaffolding, coding, writing SQL migrations, building verification pipelines, or preparing hackathon deliverables for this repository.
---

# Attesta — Grassroots Philanthropy Trust & Safeguarding Layer

## 1. Product Mission & Scope

Attesta is a **non-custodial, lightweight audit and child-safeguarding layer** that lets diaspora groups, corporate CSR teams, and foundations safely fund grassroots local organizations directly.

- **Non-Custodial Principle:** Attesta NEVER holds, routes, or custodies donation funds. Donors send funds directly via existing rails (Bank Transfer, Mobile Money, or direct vendor payment) and record the external reference ID. Attesta verifies **Proof of Need** before funding and **Proof of Delivery** after supplies arrive.
- **Inaugural Real-World Pilot:** Built generically for any grassroots organization (`CHILDRENS_HOME`, `COMMUNITY_KITCHEN`, `LOCAL_NGO`, `SCHOOL_PROGRAM`), launching with **3 real local orphanages** verifying recurring food and essential supply deliveries before January 15, 2027.
- **Hackathon Target:** AWS "Amplify Your Ideas" (`#social-good` category). Every technical decision must optimize for:
  1. **Technical Innovation & Originality** (Amplify Gen 3 + `pgvector` visual reuse detection + automated child-safeguarding redaction + Bedrock multimodal receipt/photo cross-audit).
  2. **Craft & Execution** (reliable public URL, resilient offline capture PWA, clean repo & runnable README, zero leaked raw photos or PII).
  3. **Usefulness & Impact** (built for real orphanage directors on low-bandwidth mobile connections and diaspora/CSR donors demanding verifiable impact).

---

## 2. Mandatory Technical Stack (AWS Amplify Gen 3)

Always defer to the official `aws-amplify` Agent Toolkit skill for exact CLI flags, safety confirmations, and deployment mechanics. Never use Amplify Gen 2 constructs (`amplify/data/resource.ts`, AppSync, DynamoDB, Cognito).

- **Framework:** Next.js (App Router, TypeScript, Tailwind CSS) deployed on **AWS Amplify (Gen 3) Basic (Free) Plan**.
- **Backend & Database:** Amplify Gen 3 managed **PostgreSQL 17** (`amplify.jsonc`, SQL migrations in `migrations/`).
  - Enable `pgvector` via migration (`create extension if not exists "vector" with schema extensions cascade;`) for multimodal visual similarity duplicate detection.
  - Enforce **Row-Level Security (RLS)** + explicit `GRANT` statements in the SAME migration for every table in `public`.
- **Authentication:** Managed **Better Auth** (built into Amplify Gen 3 backend; users stored in environment-isolated PostgreSQL branches).
- **Data Access:** `@aws-amplifygen3/backend-client-js` + `@aws-sdk/credential-providers`.
  - User-scoped reads/writes MUST pass `webTokenProvider` so PostgreSQL RLS enforces access.
  - Server-only privileged operations (verification pipeline updates, admin onboarding, public sanitized ledger publishing) use `service_role` strictly inside verified Next.js Route Handlers (`src/app/api/...`)—NEVER exposed to browser code.
- **First-Party AWS Integrations (Scoped IAM Mode — zero hardcoded credentials):**
  1. **Amazon S3 (`s3` integration):** Exposes `BUCKET_NAME` and `BUCKET_REGION`.
     - Prefix `private/raw/{submissionId}/` → original uploaded supply & receipt photos (never publicly served; accessible only to server routes and authenticated Admin/Owner checks via short-lived presigned URLs).
     - Prefix `public/sanitized/{submissionId}/` → EXIF-stripped, face-redacted/quarantined supply photos and PII-redacted receipt thumbnails for the Public Verification Ledger.
  2. **Amazon Bedrock (`bedrock` integration):** Connect with all-models access (omit `--arn`) so server code can invoke:
     - **Multimodal Vision Model** (e.g., `BEDROCK_VISION_MODEL_ID` via env var, defaulting to an available cross-region Claude/Nova vision profile on the account) for handwritten/printed receipt extraction, supply-to-receipt cross-verification, PII detection, and child-safeguarding face/minor detection.
     - **Multimodal Embedding Model** (e.g., `amazon.titan-embed-image-v1` or `amazon.nova-embed-multimodal-v1` via `BEDROCK_EMBED_MODEL_ID`) to generate image embeddings stored in PostgreSQL `pgvector` to catch re-photographed/cropped duplicate supply claims.
- **Image Processing:** `sharp` (Node.js) in server route handlers for deterministic EXIF/GPS stripping, SHA-256 hashing, server-side Gaussian blur redaction over detected face/PII bounding boxes, and WebP compression.

---

## 3. Core Database Schema & RLS Rules (PostgreSQL 17)

Every migration MUST follow Amplify Gen 3 rules: enable RLS (`alter table ... enable row level security;`), define explicit `GRANT`s to `anon` and `authenticated`, and never expose raw photos or personal contact details to `anon`.

### Tables to Create in `migrations/`

1. **`profiles`**
   - `id uuid primary key` (maps to Better Auth user ID)
   - `role text not null check (role in ('ADMIN', 'ORG_STAFF', 'DONOR')) default 'DONOR'`
   - `full_name text not null`
   - `organization_id uuid references public.organizations(id)`
   - `preferred_lang text not null default 'en' check (preferred_lang in ('en', 'fr'))`
   - `created_at timestamptz default now()`
2. **`organizations`**
   - `id uuid primary key default gen_random_uuid()`
   - `slug text unique not null`
   - `name text not null`
   - `org_type text not null check (org_type in ('CHILDRENS_HOME', 'COMMUNITY_KITCHEN', 'LOCAL_NGO', 'SCHOOL_PROGRAM'))`
   - `region_public text not null` (City/Region ONLY, e.g., `"Douala, Littoral"` — NEVER exact street address)
   - `vetting_status text not null default 'PENDING' check (vetting_status in ('PENDING', 'VERIFIED', 'SUSPENDED'))`
   - `beneficiary_count int`
   - `director_name_private text` (restricted via separate private table or column-level/view separation so `anon` never selects it)
   - `director_phone_private text`
   - `created_at timestamptz default now()`
   - _Security Rule:_ Put sensitive director contacts in a separate table `organization_private_contacts` readable ONLY by `ADMIN` and matching `ORG_STAFF` so `organizations` can safely grant public `SELECT` for verified orgs without leaking private fields.
3. **`need_requests`**
   - `id uuid primary key default gen_random_uuid()`
   - `organization_id uuid not null references public.organizations(id)`
   - `title_en text not null`
   - `title_fr text not null`
   - `category text not null default 'FOOD_SUPPLIES'`
   - `expected_items jsonb not null` (e.g., `[{"item":"rice_50kg","qty":4},{"item":"cooking_oil_5l","qty":4}]`)
   - `target_amount_xaf integer not null`
   - `target_amount_usd numeric(10,2) not null`
   - `estimated_meals integer`
   - `status text not null default 'OPEN' check (status in ('OPEN', 'FUNDED', 'SUBMITTED', 'VERIFIED'))`
   - `created_at timestamptz default now()`
4. **`funding_pledges` (Non-Custodial Transfer Log)**
   - `id uuid primary key default gen_random_uuid()`
   - `need_request_id uuid not null references public.need_requests(id)`
   - `donor_user_id uuid`
   - `donor_org_name text not null`
   - `donor_type text not null check (donor_type in ('DIASPORA_GROUP', 'CSR', 'FOUNDATION', 'INDIVIDUAL'))`
   - `amount_xaf integer not null`
   - `amount_usd numeric(10,2)`
   - `payment_rail text not null check (payment_rail in ('BANK_TRANSFER', 'MOBILE_MONEY', 'DIRECT_SUPPLIER', 'CASH_HANDOFF'))`
   - `external_ref_id text not null` (private to Donor + Admin + Org)
   - `is_public_donor boolean not null default false`
   - `created_at timestamptz default now()`
5. **`delivery_proofs`**
   - `id uuid primary key default gen_random_uuid()`
   - `need_request_id uuid not null references public.need_requests(id)`
   - `organization_id uuid not null references public.organizations(id)`
   - `submitted_by uuid not null`
   - `raw_supply_s3_key text not null` (private — never returned on public routes)
   - `raw_receipt_s3_key text not null` (private — never returned on public routes)
   - `sanitized_supply_s3_key text` (publicly viewable only if safeguarding passed)
   - `sanitized_receipt_s3_key text` (publicly viewable only after PII redaction)
   - `supply_sha256 text not null`
   - `receipt_sha256 text not null`
   - `supply_embedding extensions.vector(1024)` (match exact dimension of chosen Bedrock embedding model)
   - `receipt_embedding extensions.vector(1024)`
   - `audit_status text not null default 'PENDING' check (audit_status in ('PENDING', 'VERIFIED', 'NEEDS_REVIEW', 'FLAGGED'))`
   - `safeguarding_status text not null default 'PENDING' check (safeguarding_status in ('PENDING', 'CLEAN', 'REDACTED_FACES', 'QUARANTINED_MINORS'))`
   - `exif_stripped boolean not null default false`
   - `duplicate_max_similarity numeric(5,4)`
   - `extracted_receipt jsonb` (structured line items, vendor, date, total_xaf, currency)
   - `visual_match_score numeric(4,2)` (0.00–1.00)
   - `price_variance_flags jsonb default '[]'::jsonb`
   - `ai_reasoning_en text`
   - `ai_reasoning_fr text`
   - `certificate_hash text unique` (SHA-256 digest of immutable proof payload)
   - `reviewed_by uuid`
   - `reviewed_notes text`
   - `verified_at timestamptz`
   - `created_at timestamptz default now()`
6. **`commodity_benchmarks`**
   - `id uuid primary key default gen_random_uuid()`
   - `region text not null` (e.g., `"Douala"`)
   - `commodity_key text not null` (e.g., `"rice_50kg"`, `"cooking_oil_5l"`, `"milk_tin_400g"`, `"sugar_1kg"`, `"spaghetti_carton"`)
   - `display_name_en text not null`
   - `display_name_fr text not null`
   - `min_price_xaf integer not null`
   - `max_price_xaf integer not null`
   - `updated_at timestamptz default now()`
7. **Public View / RPC Functions (Required for Data API)**
   - Wrap `pgvector` cosine similarity search in a PostgreSQL function in `public` (e.g., `public.find_similar_proofs(query_embedding extensions.vector, exclude_id uuid, threshold float)`) because Amplify Gen 3 Data API serves only the `public` schema.
   - Create a `public_verified_ledger` SQL view (or server API projection) exposing ONLY sanitized S3 keys, aggregate stats, anonymized org region, redacted receipt line items, verification checklist booleans, and `certificate_hash`. NEVER expose `raw_*_s3_key`, `external_ref_id`, or private phone numbers.

---

## 4. The 5-Gate Automated Verification & Safeguarding Pipeline

Implement as an idempotent server-side orchestrator at `POST /api/proofs/verify` (callable after direct upload via presigned S3 URLs or multipart upload to `private/raw/`):

1. **Gate 1 — Tamper-Evident Hashing & Deterministic EXIF Stripping**
   - Download raw supply and receipt buffers from S3 `private/raw/...`.
   - Compute `SHA-256` hashes on raw bytes and check exact hash collisions in `delivery_proofs`.
   - Use `sharp(buffer).rotate().webp({ quality: 82 }).toBuffer()` (which strips 100% of EXIF, GPS, and camera metadata by default when `.withMetadata()` is omitted).
   - Mark `exif_stripped = true`.
2. **Gate 2 — Visual Reuse & Fraud Detection (`pgvector` + Bedrock Embeddings)**
   - Generate multimodal image embeddings for both the supply photo and receipt photo via Amazon Bedrock.
   - Query `public.find_similar_proofs(...)` using cosine similarity (`1 - (embedding <=> query_embedding)`).
   - If similarity >= `0.90` against any prior submission (even if cropped or re-photographed at an angle), flag `duplicate_max_similarity` and force status to `FLAGGED` (`NEEDS_REVIEW` in Admin Queue).
3. **Gate 3 — Automated Child Safeguarding & PII Detection (Bedrock Vision + `sharp`)**
   - Run a dedicated safeguarding + audit vision call on the supply photo and receipt photo returning strict JSON:
     - `faces_detected`: boolean
     - `minors_suspected`: boolean
     - `face_boxes`: normalized `[x, y, w, h]` coordinates (0..1)
     - `pii_boxes_on_receipt`: normalized `[x, y, w, h]` for phone numbers, bank accounts, personal IDs
     - `receipt_data`: `{ vendor_name, receipt_date, currency, line_items: [{ raw_text, matched_commodity_key, quantity, unit_price_xaf, total_xaf }], grand_total_xaf, is_handwritten, legibility_score }`
     - `supply_items_visible`: array of visible goods
     - `visual_match_score`: 0.0–1.0 (do photographed supplies match receipt items?)
     - `reasoning_en` & `reasoning_fr`: concise 1–2 sentence audit explanation.
   - **Hard Safeguarding Enforcement (Non-Negotiable):**
     - If `minors_suspected === true`: set `safeguarding_status = 'QUARANTINED_MINORS'`. Do NOT publish the supply photo to `public/sanitized/`. Public ledger displays a privacy-protected placeholder badge (`"Photo Quarantined — Child Safeguarding Policy"`).
     - Else if `faces_detected === true`: apply heavy server-side pixelation/blur using `sharp` composite over every bounding box (with 15% safety padding), upload blurred copy to `public/sanitized/`, and set `safeguarding_status = 'REDACTED_FACES'`.
     - Else: upload EXIF-stripped copy to `public/sanitized/` and set `safeguarding_status = 'CLEAN'`.
   - Always redact `pii_boxes_on_receipt` with solid dark bars via `sharp` before saving `sanitized_receipt_s3_key`.
4. **Gate 4 — Local Market Price Sanity Check**
   - Compare extracted `line_items` against `commodity_benchmarks` for the organization's region.
   - Flag any item whose unit price exceeds `max_price_xaf * 1.25` or falls suspiciously below `min_price_xaf * 0.50` into `price_variance_flags`.
5. **Gate 5 — Deterministic Verdict & Cryptographic Proof Certificate**
   - `VERIFIED`: exact hash unique AND `duplicate_max_similarity < 0.90` AND `visual_match_score >= 0.70` AND `legibility_score >= 0.60` AND `price_variance_flags.length === 0` AND `safeguarding_status !== 'QUARANTINED_MINORS'`.
   - `FLAGGED`: exact hash collision OR `duplicate_max_similarity >= 0.90` OR `visual_match_score < 0.45`.
   - `NEEDS_REVIEW`: all intermediate edge cases (e.g., handwritten receipt low legibility, price spike >25%, or quarantined minor photo awaiting manual supply-only re-upload).
   - Generate immutable `certificate_hash = sha256(deliveryId + supplySha256 + receiptSha256 + JSON.stringify(extractedReceipt) + verifiedAt)` and update `need_requests.status = 'VERIFIED'` when verified.

---

## 5. The Four User Portals & UX Standards

### Design & Accessibility Requirements

- **Bilingual EN / FR Toggle:** First-class language switcher persisted in localStorage/profile across every screen (essential for Cameroon pilot orphanages and global diaspora/CSR donors).
- **Visual Identity:** High-trust institutional clarity—clean crisp surfaces, daylight-readable contrast for mobile field capture, optional dark mode for desktop dashboards, warm accent gradient (`#FF7A18` → `#FF3D81`) reserved for primary CTAs, and semantic verification pills (Emerald `VERIFIED`, Amber `NEEDS REVIEW`, Rose `FLAGGED`, Indigo `SAFEGUARDING PROTECTED`).
- **Offline-Resilient Field Capture (PWA):** Orphanage upload form stores pending submissions (compressed images + metadata) in **IndexedDB** (`idb-keyval` or custom wrapper) when offline, shows a clear `"Saved Offline — Will Auto-Sync"` queue badge, and automatically flushes when `navigator.onLine` returns.

### Portal Routes

1. **`/` — Public Verification Ledger (No Login Required — Primary Judge Landing Page)**
   - Hero strip explaining the non-custodial trust layer + live aggregate KPIs (Verified Deliveries, Estimated Meals Accounted For, Active Vetted Organizations, Safeguarding Checks Passed).
   - Filterable feed of verified deliveries showing sanitized supply thumbnails, region only, itemized receipt summary, and verification checklist pills (`Unique Image ✓`, `EXIF Stripped ✓`, `Safeguarding Passed ✓`, `Receipt Matched ✓`, `Market Price Normal ✓`).
   - **Interactive Demo Sandbox Banner:** Clearly labeled button for judges to explore live verified pilot certificates OR jump into a guided **Safeguarding & Fraud Simulator** (where judges can test uploading a duplicate or face-containing sample without polluting real pilot totals).
2. **`/verify/[certificateHash]` — Shareable Cryptographic Proof Certificate**
   - Permanent, print/ESG-report-friendly certificate page with QR code, SHA-256 tamper-evident fingerprint, sanitized supply image, redacted receipt line-item table, AI audit confidence breakdown, and plain-language bilingual audit summary.
3. **`/org` — Orphanage Field Capture App (Mobile-First PWA, Role: `ORG_STAFF`)**
   - Large tap targets, minimal text, EN/FR toggle.
   - 3-step flow: (1) Pick active Need Request → (2) Snap/upload Supply Delivery Photo → (3) Snap/upload Local Market Receipt (printed or handwritten) → Submit (online or queued offline in IndexedDB).
   - Live status tracker showing AI verification progress (`Pending` → `Verified` / `Needs Review`).
4. **`/donor` — Private Donor & CSR Audit Dashboard (Role: `DONOR`)**
   - Browse vetted organizations' open Need Requests.
   - Log a non-custodial **Funding Pledge** (amount, payment rail, external transaction ref, public/anonymous toggle).
   - Inspect full audit logs, itemized receipts, AI confidence scores, and Proof Certificate links for funded needs.
5. **`/admin` — Trust Ops Console (Role: `ADMIN`)**
   - Vet/approve Organizations and create pilot `ORG_STAFF` accounts.
   - Review `FLAGGED` and `NEEDS_REVIEW` submissions side-by-side (presigned private images, similarity match warning, price benchmark comparison, one-click Approve / Reject / Request Re-upload with audit note).
   - Manage regional `commodity_benchmarks` (seeded for Douala/Yaoundé in XAF).

---

## 6. Guardrails, Security & Operational Rules

1. **Zero Child Exploitation / Privacy Leaks:** Raw images NEVER leave `private/raw/` without authenticated `ADMIN` authorization. Public routes NEVER query raw S3 keys, GPS data, exact orphanage addresses, or director phone numbers.
2. **Production Deployment Guard:** NEVER run `aws amplifygen3 deploy --env production` or delete environments/integrations without explicit user confirmation (consistent with the official `aws-amplify` skill). Always iterate in local (`aws amplifygen3 local run`) and `preview` (`aws amplifygen3 deploy`) first.
3. **Graceful Error Handling & Fallbacks:** Every Bedrock call must enforce strict JSON validation (`zod`), handle throttling/malformed output gracefully by routing the submission to `NEEDS_REVIEW` (never crashing the UI), and log structured server diagnostics.
4. **Pilot Data Separation:** Include an `is_demo boolean default false` column on `delivery_proofs` so real pilot deliveries from the 3 orphanages are clearly distinguished from judge sandbox test submissions.
5. **Hackathon Repo Deliverables:** Maintain an exemplary `README.md` containing:
   - Architecture diagram (Mermaid) showing Amplify Gen 3, PostgreSQL 17 (`pgvector` + RLS), Better Auth, S3, and Bedrock.
   - Exact step-by-step local setup instructions (`aws amplifygen3 local run`, `aws amplifygen3 var download .env.local --env preview`).
   - Monthly running cost breakdown proving Amplify Basic Free Tier ($0) + per-verification Bedrock/S3 micro-costs (~$0.01–$0.03 per verified delivery).
   - Dedicated `docs/HACKATHON_SUBMISSION.md` draft covering the 500+ word Builder Center article sections and <3 min demo video script.

## Design System & Visual Tokens (Tailwind CSS v4)

### Aesthetic Direction: "Institutional Ledger + Tactile Receipt"

Blend institutional compliance clarity (crisp white cards, 1px hairline borders, deep forest green actions, muted cool-stone canvas) with tactile receipt proof motifs (high-contrast charcoal summary headers, perforated dividers, serrated bottom receipt edges, and vibrant emerald verification badges).

- **Default Theme:** Light Mode across all desktop portals (`/`, `/donor`, `/admin`) and field capture (`/org`), with full Dark Mode toggle (`#0D100E` canvas / `#151A17` cards) prioritized on `/org` and `/verify/[hash]`.
- **Child Safeguarding Visual Rule:** NEVER render human or child faces on public cards. Public cards display sanitized supply photos, redacted receipt thumbnails, or an indigo `Safeguarding Protected` shield placeholder.

### Typography (`next/font/google`)

- **UI & Headings (`--font-sans`):** `Plus Jakarta Sans` (Weights: 400, 500, 600, 700). Headings use tight tracking (`-0.02em`).
- **Financials, Hashes & Receipts (`--font-mono`):** `JetBrains Mono` (Weights: 400, 500, 600) with `tabular-nums` strictly applied to all XAF/USD totals, percentages, timestamps, and SHA-256 certificate fingerprints.

### Tailwind CSS v4 Theme Tokens (`src/app/globals.css`)

```css
@import "tailwindcss";

@custom-variant dark (&:where(.dark, .dark *));

@theme {
  /* Fonts */
  --font-sans: var(--font-plus-jakarta), ui-sans-serif, system-ui, sans-serif;
  --font-mono: var(--font-jetbrains-mono), ui-monospace, monospace;

  /* Brand & Action Palette (Amanah Forest + Doneta Teal + Reimburse Emerald) */
  --color-forest-950: #0b2920;
  --color-forest-900: #113c2e; /* Primary desktop CTA & brand mark */
  --color-forest-800: #0f5246; /* Sidebar active pill */
  --color-emerald-500: #22c55e; /* Verified stamp, mobile FAB, receipt totals */
  --color-emerald-600: #16a34a;
  --color-emerald-50: #ecfdf3; /* Tinted positive pill surface */

  /* Neutral Surfaces (Light Mode) */
  --color-canvas: #f6f8f7; /* Main app background */
  --color-surface: #ffffff; /* Card surface */
  --color-surface-sub: #f2f4f3; /* Inset 4-column metric strip inside cards */
  --color-border: #e4e8e6; /* 1px crisp card hairline */
  --color-ink-900: #111815; /* Primary text */
  --color-ink-500: #5c6862; /* Secondary labels & metadata */

  /* Tactile Receipt & Dark Mode Surfaces */
  --color-receipt-bg: #141816; /* High-contrast receipt header card */
  --color-receipt-sub: #1f2522; /* Inner stat tiles on receipt card */
  --color-dark-canvas: #0d100e;
  --color-dark-surface: #151a17;
  --color-dark-border: #252d28;

  /* Semantic Audit Status Colors */
  --color-status-verified: #16a34a;
  --color-status-review: #d97706; /* Amber — Needs Review / Price variance */
  --color-status-flagged: #dc2626; /* Rose/Red — Duplicate / Fraud flagged */
  --color-status-safeguarding: #4f46e5; /* Indigo — Face blurred / Minor quarantined */

  /* Radii & Shadows */
  --radius-card: 1rem; /* 16px */
  --radius-pill: 9999px;
  --shadow-card: 0 1px 2px rgba(17, 24, 21, 0.04);
  --shadow-fab: 0 8px 20px rgba(34, 197, 94, 0.35);
}

/* Signature Tactile Receipt Serrated Bottom Edge (for /org hero & /verify/[hash]) */
.receipt-serrated {
  position: relative;
}
.receipt-serrated::after {
  content: "";
  position: absolute;
  left: 0;
  right: 0;
  bottom: -8px;
  height: 8px;
  background:
    linear-gradient(135deg, var(--color-receipt-bg) 50%, transparent 50%) 0 0 /
      12px 8px repeat-x,
    linear-gradient(225deg, var(--color-receipt-bg) 50%, transparent 50%) 0 0 /
      12px 8px repeat-x;
}
```
