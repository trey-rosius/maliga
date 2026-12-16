# Maliga — Non-Custodial AI Audit & Child-Safeguarding Trust Layer

**AWS "Amplify Your Ideas" Hackathon (`#social-good`)**

Maliga is a **non-custodial, lightweight AI audit, proof-of-delivery, and child-safeguarding trust layer** that enables diaspora groups, corporate CSR teams, and foundations to fund grassroots local organizations directly with cryptographic confidence.

- **100% Non-Custodial (`$0` Held):** Donors send money directly through existing local rails (Bank Transfer, MTN/Orange Mobile Money, or direct vendor payment) and log the external reference ID. Maliga verifies **Proof of Need** before funding and **Proof of Delivery** after supplies arrive.
- **Automated Child Safeguarding (Zero Face Leaks):** Every uploaded photo is deterministically stripped of EXIF/GPS metadata (`sharp`), screened for human faces and suspected minors via Amazon Bedrock Vision, and either blurred server-side (`REDACTED_FACES`) or hard-quarantined (`QUARANTINED_MINORS`) so raw uploads never reach the public ledger.
- **Bilingual (EN / FR) & Offline-First PWA:** Built for low-bandwidth mobile field capture across our inaugural **3-organization pilot in Douala & Yaoundé, Cameroon** (`Foyer Espoir de Bonabéri`, `Maison des Anges de Yaoundé`, and `Cantine Solidaire de New Bell`).

---

## System Architecture (AWS Amplify Gen 3)

```mermaid
flowchart TD
    subgraph Client["Bilingual EN/FR Web & Offline PWA (Next.js 16 + Tailwind v4)"]
        PUB["/ Public Ledger & Judge Sandbox"]
        CERT["/verify/[hash] QR Proof Certificate"]
        ORG["/org Field Capture PWA + IndexedDB Offline Queue"]
        DONOR["/donor Private Donor & CSR Portal"]
        ADMIN["/admin Trust Ops Console"]
    end

    subgraph Amplify["AWS Amplify Gen 3 (Basic Free Tier · Scoped IAM Mode)"]
        API["Next.js App Router API Handlers\n(/api/uploads/presign, /api/proofs/verify,\n/api/admin/review, /api/ledger, /api/verify)"]
        SHARP["sharp Deterministic Processor\n(SHA-256 · EXIF/GPS Strip · Face Blur · PII Bars)"]
        AUTH["Managed Better Auth\n(Cookie + Token Mode · Role Profiles)"]
        PG["Managed PostgreSQL 17\n(Strict RLS · Column-Level Grants · pgvector HNSW)"]
    end

    subgraph AWS["First-Party AWS Integrations (Zero Hardcoded Keys)"]
        S3RAW["Amazon S3\nprivate/raw/{submissionId}/"]
        S3PUB["Amazon S3\npublic/sanitized/{submissionId}/"]
        BEDROCK_EMB["Amazon Bedrock Embeddings\namazon.titan-embed-image-v1 (1024-dim)"]
        BEDROCK_VIS["Amazon Bedrock Vision Converse\nus.amazon.nova-pro-v1:0"]
    end

    ORG -->|"1. Presigned PUT (5m TTL)"| S3RAW
    ORG -->|"2. Trigger 5-Gate Audit"| API
    PUB & CERT & DONOR & ADMIN --> API
    API --> AUTH
    API --> SHARP
    SHARP -->|"Download raw bytes"| S3RAW
    SHARP -->|"Gate 2: 1024-dim vector"| BEDROCK_EMB
    BEDROCK_EMB -->|"public.find_similar_proofs()"| PG
    SHARP -->|"Gate 3: Vision + Safeguarding + Receipt OCR"| BEDROCK_VIS
    SHARP -->|"Upload ONLY sanitized WebP\n(Skipped if QUARANTINED_MINORS)"| S3PUB
    API -->|"Gate 4 & 5: Benchmarks + SHA-256 Certificate"| PG
```

---

## The 5-Gate Automated Verification & Safeguarding Pipeline

Every field submission (`POST /api/proofs/verify`) executes five deterministic server-side gates:

1. **Gate 1 — Tamper-Evident Hashing & Deterministic EXIF Stripping:** Computes SHA-256 on raw supply and receipt bytes, checks exact hash collisions, and converts both photos to WebP via `sharp` without `.withMetadata()` (stripping 100% of EXIF, GPS, XMP, and camera metadata).
2. **Gate 2 — Visual Reuse & Fraud Detection (`pgvector` + Bedrock):** Generates 1024-dim multimodal embeddings (`amazon.titan-embed-image-v1`) for both supply and receipt images and runs cosine similarity search via `public.find_similar_proofs(...)` (HNSW index). Cosine similarity `>= 0.90` on either image automatically flags the submission (`FLAGGED`).
3. **Gate 3 — Child Safeguarding & Receipt PII Redaction (Bedrock Vision + `sharp`):** Uses Bedrock Converse (`us.amazon.nova-pro-v1:0`) with strict Zod schema validation to detect faces, suspected minors, receipt line items, and receipt PII boxes:
   - `minors_suspected === true` → **`QUARANTINED_MINORS`** (supply photo is NEVER uploaded to `public/sanitized/`; public ledger shows an indigo safeguarding shield).
   - `faces_detected === true` → **`REDACTED_FACES`** (server-side pixelation + Gaussian blur with +15% padding, or full-frame fallback blur if boxes are missing).
   - Receipt PII (phone numbers, Mobile Money IDs, bank accounts) → masked with solid `#141816` bars.
   - Any Bedrock throttling or malformed JSON → fails safely to **`NEEDS_REVIEW`** without publishing unscreened photos.
4. **Gate 4 — Local Market Price Sanity Check:** Compares extracted unit prices against `public.commodity_benchmarks` for Douala and Yaoundé (XAF), flagging items `> max * 1.25` (`ABOVE_MARKET_25PCT`) or `< min * 0.50` (`BELOW_MARKET_50PCT`).
5. **Gate 5 — Deterministic Verdict & Immutable Proof Certificate:** Computes `VERIFIED` / `NEEDS_REVIEW` / `FLAGGED`, mints an immutable `certificate_hash = sha256(deliveryId + supplySha256 + receiptSha256 + JSON.stringify(extractedReceipt) + verifiedAt)`, and publishes sanitized data through `public.public_verified_ledger` (`with (security_invoker = true)`).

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
`local run` boots local PostgreSQL 17 (`pgvector`), Better Auth, Mailpit, applies all SQL migrations in `migrations/`, and launches Next.js on `http://localhost:3000`.

### 2. Seed Pilot Organizations & Douala/Yaoundé Benchmarks
```bash
aws amplifygen3 local backend seed
```

### 3. Connect First-Party S3 & Bedrock Integrations for Local Testing
```bash
aws amplifygen3 var download .env.local -e preview
```
*(Downloads `BUCKET_NAME`, `BUCKET_REGION`, `BEDROCK_REGION`, `BEDROCK_VISION_MODEL_ID`, and `BEDROCK_EMBED_MODEL_ID` into gitignored `.env.local`.)*

### 4. Run Automated Tests, Security Lint & Multi-Role RBAC Verification
```bash
# 22 unit + extreme edge-case tests (EXIF strip, face blur, minor quarantine, duplicates, Zod fallback, path traversal)
npm test

# PostgreSQL RLS, column grant, and index lint (expects 0 findings)
aws amplifygen3 local db lint --schema public,private --level performance

# TypeScript + ESLint + production build
npm run lint && npm run build

# Live 4-role RBAC & RLS verification (creates & cleans up temporary local test users)
RBAC_TEST_PASSWORD="$(openssl rand -base64 18)" node scripts/verify-rbac.mjs
```

---

## Monthly & Per-Delivery AWS Cost Breakdown

Designed so grassroots nonprofits and small diaspora groups can operate Maliga at near-zero fixed overhead:

| AWS Service | Plan / Model | Unit Rate (us-east-1) | Est. Cost per Verified Delivery | Est. Monthly Cost (100 Deliveries) |
|---|---|---|---|---|
| **AWS Amplify Gen 3 Hosting & Managed Postgres 17 + Better Auth** | Basic Plan (Free Tier) | `$0.00 / mo` | `$0.0000` | **`$0.00`** |
| **Amazon Bedrock Vision (Converse API)** | `us.amazon.nova-pro-v1:0` (2 WebP images + ~1.5K tokens) | ~$0.0008 / 1K input, ~$0.0032 / 1K output | `~$0.0080` | **`~$0.80`** |
| **Amazon Bedrock Multimodal Embeddings** | `amazon.titan-embed-image-v1` (2 images @ 1024-dim) | ~$0.00006 / image | `~$0.00012` | **`~$0.01`** |
| **Amazon S3 Storage & Presigned Requests** | Standard (`~400 KB` raw + sanitized per delivery) | `$0.023 / GB-mo`, `$0.005 / 1K PUT` | `~$0.00004` | **`~$0.01`** |
| **Total** | | | **`~$0.008 – $0.015 / delivery`** | **`~$0.82 / month`** |

Even at 1,000 verified deliveries/month across dozens of grassroots homes, total AI + storage audit cost remains **under `$10/month`** — orders of magnitude cheaper than manual field audits or custodial charity platform fees (which typically charge 3%–8% per transfer).

---

## Security & Privacy Architecture Highlights

- **Strict PostgreSQL RLS + Column-Level Security:** `delivery_proofs` grants `anon` and `authenticated` `SELECT` ONLY on non-sensitive columns; `raw_supply_s3_key`, `raw_receipt_s3_key`, and embeddings are never readable through PostgREST.
- **Separated Private Contacts:** Director names, phone numbers, and street addresses live in `public.organization_private_contacts` (zero `anon` grant; readable only by `ADMIN` and matching `ORG_STAFF`).
- **Non-Recursive Private Schema Helpers:** `private.is_admin()`, `private.my_role()`, and `private.my_organization_id()` run with `set search_path = ''` outside the Data API's `public` schema, preventing both RLS recursion and self-role escalation.
- **Scoped IAM Execution:** First-party `s3` and `bedrock` integrations inject least-privilege runtime session policies with zero static AWS keys in code or environment secrets.
