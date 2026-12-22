# Maliga — Pluggable AI Trust, Proof-of-Delivery & Public Trust Map Backbone

**AWS "Amplify Your Ideas" Hackathon (`#social-good`)**

Maliga is a **non-custodial, pluggable AI audit, safeguarding, and public accountability backbone** ("Stripe for real-world proof of work") built on **AWS Amplify Gen 3**. Any grassroots organization, community event, or diaspora project plugs into the exact same 5-gate verification engine by selecting a **Policy Pack**, while our inaugural local orphanages serve as the live proving ground.

- **100% Non-Custodial (`$0` Held):** Donors and sponsors transfer funds directly via Mobile Money, bank transfer, or direct-to-supplier (`DIRECT_SUPPLIER` / *Grossiste*) rails and log their external reference ID or PII-redacted payment slip.
- **One Engine, Swappable Policy Packs:**
  - `CHILD_SAFEGUARDING_FOOD` *(Flagship Pilot)* — Auto-quarantines minors, blurs faces, strips EXIF/GPS, matches supplies to market receipts, checks Douala/Yaoundé wholesale XAF price bands, and locks public map pins strictly to `CITY_CLUSTER` (never exact street addresses).
  - `EVENT_SPONSORSHIP` — Audits vendor invoices against venue setup/catering/AV photos, blocks cross-event duplicate receipts, and pins public events at `EXACT_VENUE`.
  - `COMMUNITY_MILESTONE` — Verifies boreholes, school repairs, and diaspora infrastructure via progress photos, contractor invoices, and peer/community witness vouches (`NEIGHBORHOOD` pin).
- **Two Pluggable Surfaces:**
  1. **Headless Verification API + Signed Webhooks (`/api/v1/verifications`, `/developers`):** Any external app, event site, or WhatsApp bot sends evidence with `Authorization: Bearer mlg_live_...` and receives a permanent `/verify/[certificateHash]` Proof Certificate, embeddable badge, and signed `X-Maliga-Signature` HMAC-SHA256 webhook.
  2. **Privacy-Tiered Public Trust Map (`/`, `GET /api/map`):** Interactive Leaflet/OpenStreetMap explorer showing verified organizations, city-cluster privacy circles for vulnerable homes, exact venue pins for public events, transparent audit funnel stats (`Verified`, `Review`, `Flagged`, `Overdue`), and an **Overdue & Flagged Log**.
- **Anti-Ghosting & Credibility Mechanics:** Progressive **Trust Ladder** (`TIER_1_STARTER` → `TIER_2_VERIFIED` → `TIER_3_ESTABLISHED`), **Public Overdue Clocks** (`proof_due_at` → `UNVERIFIED_OVERDUE`), **Peer & Supplier Vouches**, **Web of Trust Reputation Staking**, and **Anonymous-by-Default Donor Attestation Codes (`MLG-XXXX-XXXX`)** with zero donor PII sealed on the SHA-256 chain.

---

## System Architecture (AWS Amplify Gen 3)

```mermaid
flowchart TD
    subgraph External["External Plug-In Callers"]
        BOT["WhatsApp Bots / Event Platforms / NGO Apps\n(Authorization: Bearer mlg_live_...)"]
    end

    subgraph Client["Bilingual EN/FR Web & Offline PWA (Next.js 16 + Tailwind v4)"]
        PUB["/ Public Trust Center\n(Verified Feed · Leaflet Trust Map · Overdue Log · Sandbox)"]
        CERT["/verify/[hash] QR Certificate + Peer Vouches + HTML Badge"]
        ORG["/org Field Capture PWA + IndexedDB Offline Queue"]
        DONOR["/donor Vetted Causes · Direct Supplier · My Donations"]
        DEV["/developers Scoped API Keys & Webhook Delivery Logs"]
        ADMIN["/admin Trust Ops Queue · Vetting · Peer Vouches"]
    end

    subgraph Amplify["AWS Amplify Gen 3 (Basic Free Tier · Scoped IAM Mode)"]
        API["Next.js App Router API Handlers\n(/api/v1/verifications, /api/proofs/verify,\n/api/map, /api/ledger, /api/developers/keys)"]
        SHARP["sharp Deterministic Processor\n(SHA-256 · EXIF/GPS Strip · Face Blur · PII Bars)"]
        AUTH["Managed Better Auth\n(Passwordless Email 6-Digit OTP + Workspace API Keys)"]
        PG["Managed PostgreSQL 17\n(11 Migrations · Strict RLS · Column Grants · pgvector HNSW)"]
    end

    subgraph AWS["First-Party AWS Integrations (Zero Hardcoded Keys)"]
        S3RAW["Amazon S3\nprivate/raw/{submissionId}/"]
        S3PUB["Amazon S3\npublic/sanitized/{submissionId}/"]
        BEDROCK_EMB["Amazon Bedrock Embeddings\namazon.titan-embed-image-v1 (1024-dim)"]
        BEDROCK_VIS["Amazon Bedrock Vision Converse\nus.amazon.nova-pro-v1:0"]
    end

    BOT -->|"POST /api/v1/verifications"| API
    API -->|"Signed HMAC-SHA256 Webhook\n(X-Maliga-Signature)"| BOT
    ORG -->|"1. Presigned PUT (5m TTL)"| S3RAW
    ORG -->|"2. Trigger 5-Gate Audit"| API
    PUB & CERT & DONOR & DEV & ADMIN --> API
    API --> AUTH
    API --> SHARP
    SHARP -->|"Download raw bytes"| S3RAW
    SHARP -->|"Gate 2: 1024-dim vector"| BEDROCK_EMB
    BEDROCK_EMB -->|"public.find_similar_proofs()"| PG
    SHARP -->|"Gate 3: Policy-Aware Vision + Safeguarding + OCR"| BEDROCK_VIS
    SHARP -->|"Upload ONLY sanitized WebP\n(Skipped if QUARANTINED_MINORS)"| S3PUB
    API -->|"Gate 4 & 5: Price Bands + Trust Ladder + SHA-256 Cert"| PG
```

---

## Headless Verification API (`/api/v1/verifications`)

Generate a scoped `mlg_live_...` workspace key and optional HTTPS webhook URL at `/developers`:

```bash
curl -X POST https://usemaliga.com/api/v1/verifications \
  -H "Authorization: Bearer mlg_live_YOUR_WORKSPACE_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "policyPack": "EVENT_SPONSORSHIP",
    "title": "Community Summit Catering & AV Setup",
    "declaredAmountXaf": 450000,
    "evidenceUrls": [
      "https://example.org/photos/event-setup.jpg",
      "https://example.org/receipts/vendor-invoice.jpg"
    ],
    "metadata": { "eventId": "summit-2026" }
  }'
```

- **Webhook Events:** `verification.verified`, `verification.needs_review`, `verification.flagged`
- **Signature Header:** `X-Maliga-Signature: sha256=<hmac-sha256(rawBody, webhookSecret)>`
- **Public Certificate Lookup:** `GET /api/v1/verifications/[certificateHash]` (returns full verified JSON + copyable HTML/Markdown embed badge snippets)

---

## The 5-Gate Policy-Aware Verification & Safeguarding Pipeline

1. **Gate 1 — Tamper-Evident Hashing & Deterministic EXIF Stripping:** Computes SHA-256 on raw bytes, checks exact hash collisions, and normalizes images to WebP via `sharp` without `.withMetadata()` (stripping 100% of EXIF/GPS metadata).
2. **Gate 2 — Cross-Ledger Visual Reuse Detection (`pgvector` + Bedrock):** Generates 1024-dim embeddings (`amazon.titan-embed-image-v1`) and runs cosine similarity search via `public.find_similar_proofs(...)`. Similarity `>= 0.90` forces `FLAGGED` across organizations and events.
3. **Gate 3 — Policy-Aware Safeguarding & Multimodal Receipt Audit (Bedrock Vision + `sharp`):** Uses Bedrock Converse (`us.amazon.nova-pro-v1:0`) with strict Zod validation and policy-pack prompt guidance:
   - `minors_suspected === true` → **`QUARANTINED_MINORS`** (supply photo never reaches `public/sanitized/`).
   - `faces_detected === true` (under safeguarding packs) → **`REDACTED_FACES`** (server-side blur with +15% padding).
   - Receipt PII (vendor phones, Mobile Money numbers, bank accounts) → masked with solid `#141816` dark bars.
   - Any Bedrock throttling or malformed JSON → fails safely to **`NEEDS_REVIEW`** without publishing unscreened photos.
4. **Gate 4 — Deterministic Math, Unit Normalization & Regional Price Bands:** Verifies line-item arithmetic (`±50 XAF`), checks receipt date recency (14-day window), normalizes local descriptions (`"1 sac riz 50kg"`, `"bidon huile 20L"`) into standard units (`kg`, `L`, `bar`), and flags spikes `> +25%` above Douala/Yaoundé `commodity_price_bands` with non-accusatory `PRICE_VARIANCE_ALERT` notices.
5. **Gate 5 — Verdict, Trust Ladder, SHA-256 Certificate & Signed Webhooks:** Computes deterministic `VERIFIED` / `NEEDS_REVIEW` / `FLAGGED`, seals `certificate_hash`, evaluates Trust Ladder & Web of Trust tier upgrades, updates funding item status, and dispatches signed HMAC-SHA256 webhooks.

---

## Local Development Setup

### Prerequisites
- **Node.js 22.12+** (tested on Node 24)
- **AWS CLI v2** with `aws amplifygen3` (`2.43+`)
- **Docker Desktop** (or Finch) running locally

### 1. Install Dependencies & Start the Local Amplify Gen 3 Stack
```bash
npm install
aws amplifygen3 local run
```
`local run` boots local PostgreSQL 17 (`pgvector`), passwordless Better Auth (Email OTP), Mailpit (`http://localhost:8025`), applies all 11 SQL migrations in `migrations/`, and launches Next.js on `http://localhost:3000`.

### 2. Seed Multi-Vertical Local/Preview Demo Data (3 Pilot Orphanages + 1 Community Event)
```bash
aws amplifygen3 local backend seed
```

### 3. Connect First-Party S3 & Bedrock Integrations for Local Testing
```bash
aws amplifygen3 var download .env.local -e preview
```
*(Downloads `BUCKET_NAME`, `BUCKET_REGION`, `BEDROCK_REGION`, `BEDROCK_VISION_MODEL_ID`, and `BEDROCK_EMBED_MODEL_ID` into gitignored `.env.local`.)*

### 4. Run Automated Tests, Security Lint & Build
```bash
# 45 unit & edge-case tests (5-gate pipeline, policy packs, geo-privacy, Trust Ladder, overdue clocks, HMAC webhooks, SSRF guard)
npm test

# PostgreSQL RLS, column grant, and index lint (expects 0 rows)
aws amplifygen3 local db lint

# TypeScript + ESLint + production build
npx tsc --noEmit && npm run lint && npm run build
```

---

## Monthly & Per-Verification AWS Cost Breakdown

Designed so grassroots nonprofits, community events, and diaspora projects can operate Maliga at near-zero fixed overhead:

| AWS Service | Plan / Model | Unit Rate (`us-east-1`) | Est. Cost / Verification | Est. Monthly Cost (100 Verifications) |
|---|---|---|---|---|
| **AWS Amplify Gen 3 Hosting, Postgres 17 & Better Auth** | Basic Plan (Free Tier) | `$0.00 / mo` | `$0.0000` | **`$0.00`** |
| **Amazon Bedrock Vision (Converse API)** | `us.amazon.nova-pro-v1:0` (2 WebP images + ~1.5K tokens) | ~$0.0008 / 1K input, ~$0.0032 / 1K output | `~$0.0080` | **`~$0.80`** |
| **Amazon Bedrock Multimodal Embeddings** | `amazon.titan-embed-image-v1` (2 images @ 1024-dim) | ~$0.00006 / image | `~$0.00012` | **`~$0.01`** |
| **Amazon S3 Storage & Presigned Requests** | Standard (`~400 KB` raw + sanitized per proof) | `$0.023 / GB-mo`, `$0.005 / 1K PUT` | `~$0.00004` | **`~$0.01`** |
| **Total** | | | **`~$0.008 – $0.015 / proof`** | **`~$0.82 / month`** |

Even at 1,000 verified proofs/month across orphanages, events, and community drives, total AI + storage audit cost remains **under `$10/month`** — orders of magnitude cheaper than manual field audits or custodial charity platform fees (3%–8%).

---

## Security & Privacy Architecture Highlights

- **Strict PostgreSQL RLS + Column-Level Security:** `delivery_proofs` grants `anon` `SELECT` ONLY on sanitized public columns; raw S3 keys, embeddings, and private API metadata are never readable publicly.
- **Privacy-Tiered Geo-Pinning:** `CHILD_SAFEGUARDING_FOOD` workspaces are locked server-side to `CITY_CLUSTER` (~2.2 km grid rounding) so exact orphanage coordinates are never transmitted to the browser.
- **Hashed API Keys & SSRF-Guarded Webhooks:** `workspace_api_keys` stores only `key_prefix` + `SHA-256(rawKey)` verified via `crypto.timingSafeEqual`; outbound webhook and external evidence URLs reject AWS IMDS (`169.254.169.254`) and RFC1918 private networks.
- **Scoped IAM Execution:** First-party `s3` and `bedrock` integrations inject least-privilege runtime session policies with zero static AWS keys in code or secrets.
