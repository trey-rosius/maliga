# Maliga — AWS "Amplify Your Ideas" Hackathon Submission Package (`#social-good`)

> **Live Production App:** https://usemaliga.com  
> **Multi-Vertical Preview Showcase:** https://preview-t2bx--attesta-trust-layer.amplify.app  
> **Solutions Architecture (Draw.io):** [`docs/architecture/maliga-solutions-architecture.drawio`](architecture/maliga-solutions-architecture.drawio)  
> **Core Tagline:** *Privacy for the child. Anonymity for the donor. Public proof for every \$1.*

---

## Part 1: AWS Builder Center Article Draft

### Title
**Building Maliga: A Pluggable AI Trust API, Safeguarding Pipeline, and Public Trust Map — Built on AWS Amplify Gen 3**

### 1. The Problem: Donor Fear of Misuse Is One of Philanthropy's Biggest Bottlenecks
Many people have had the exact same instinct: wanting to help a local children's home, community event, or hometown project, yet delivering supplies personally because they do not want their contribution quietly funding someone's lifestyle.

**2025–2026 sector data proves donor fear of misuse is a massive global bottleneck** starving legitimate grassroots operators of funding:

- **Insider misuse is real and widespread:** In the **2026 BDO Charity Fraud Report**, **38%** of charity fraud perpetrators were insiders working within the organization. Misappropriation of cash or assets (**34%**) was the #1 fraud type—followed by payment diversion (**27%**) and expenses fraud (**25%**).
- **Lost donations almost never come back:** **73%** of fraud-affected charities suffered direct financial losses, and only **32%** ever recovered the funds. Nearly half (**45%**) of charity leaders admitted an *"over-reliance on trust"* remains a major barrier to stopping fraud, while **48%** cited a lack of resources to build real audit controls.
- **Everyday donors are walking away:** According to the **Fundraising Effectiveness Project (Q2 2026)**, micro-donors (**\$1 to \$100**) dropped **4.2%**, and only **11.3%** of first-time donors ever give a second time—meaning nearly **9 out of 10** new donors give once and vanish.
- **A painful privacy trap on both sides:** When well-meaning homes *do* try to prove delivery, they often post WhatsApp photos of children holding sacks of food (exposing minors' faces and exact GPS coordinates in EXIF metadata)—while donors who prefer to give quietly are forced onto public crowdfunding walls that expose their real names.

---

### 2. Our Solution: Horizontal Verification Engine, Vertical Launch Wedge
**Maliga** is a **non-custodial, pluggable AI trust backbone and Public Trust Map** ("Stripe for real-world proof of work") that gives any donor or sponsor worldwide the same certainty as driving to the site themselves—**without Maliga ever holding a single dollar**.

Instead of hardcoding rules for only one vertical, every organization, community project, or event plugs into the exact same **5-gate AI pipeline** by selecting a **Verification Policy Pack**, with our inaugural local orphanages proving the engine under messy real-world conditions:

| Policy Pack | What Gets Verified | Core Ruleset | Map Privacy Precision |
|---|---|---|---|
| **`CHILD_SAFEGUARDING_FOOD`** *(Flagship Pilot)* | Food & supply deliveries against donor transfers | Auto-quarantine minors, blur faces, strip EXIF, match supply photo to market receipt, check regional wholesale XAF price bands | `CITY_CLUSTER` (2.2 km shaded circle — never exact address) |
| **`EVENT_SPONSORSHIP`** | Community event & meetup sponsor budgets (venue, catering, AV, swag) | Match vendor invoices to setup/delivery photos, cross-event duplicate receipt block, public sponsor spend breakdown | `EXACT_VENUE` (publicly shareable venue pin) |
| **`COMMUNITY_MILESTONE`** | Boreholes, school repairs, medical drives, diaspora projects | Progress/before-after photos, contractor receipts, multi-witness peer vouches | `NEIGHBORHOOD` (550 m neighborhood circle) |

#### Anti-Ghosting & Institutional Trust Mechanics
- **Zero Custody (`$0` Held) & Direct-to-Supplier (`DIRECT_SUPPLIER` / Grossiste):** Donors pay vetted wholesalers or verified accounts directly and upload PII-redacted payment slips.
- **Public Overdue Clocks:** Every logged pledge sets a 7- or 14-day `proof_due_at` deadline. Past-due items without verified proof flip publicly to **`UNVERIFIED_OVERDUE`** on the **Overdue & Flagged Log** so donors inspect honest funnel stats (`Verified`, `Review`, `Blocked`, `Overdue`) rather than a black box.
- **Trust Ladder & Web of Trust:** Workspaces start at `TIER_1_STARTER` and unlock `TIER_2_VERIFIED` and `TIER_3_ESTABLISHED` / `TRUSTED_VOUCHER` by closing clean proof loops, backed by **Local Peer & Supplier Vouches** and automatic **Reputation Staking** downgrades if a vouched org triggers confirmed fraud.
- **Pseudonymous Donor Attestation (`MLG-XXXX-XXXX`):** Donors are anonymous by default with zero PII ever sealed into the SHA-256 certificate chain.
- **Two Pluggable Surfaces:**
  - **Headless API + Signed Webhooks (`/api/v1/verifications`, `/developers`):** Any external app, event site, or WhatsApp bot submits evidence with a scoped `mlg_live_...` key and receives a permanent `/verify/[certificateHash]` link, embeddable HTML/Markdown badge, and `X-Maliga-Signature` HMAC-SHA256 webhook.
  - **Privacy-Tiered Public Trust Map (`GET /api/map`, Leaflet/OSM):** Lets donors and corporate sponsors filter cities by vertical and inspect verified track records without compromising children's safety.

---

### 3. Solutions Architecture on AWS Amplify Gen 3
- **AWS Amplify Gen 3 Hosting + Next.js 16 (App Router):** Serves bilingual (`EN` / `FR`) portals (`/`, `/donor`, `/org` offline PWA with IndexedDB sync, `/admin`, `/verify/[hash]`, `/apply`, `/developers`), SSR-safe dynamic Leaflet Trust Map, and embeddable SVG seals (`GET /api/seal`).
- **Managed PostgreSQL 17 + `pgvector` + Strict RLS:** 11 additive SQL migrations passing `aws amplifygen3 local db lint` with **0 findings**. Private contacts, legal vetting docs, API key hashes, webhook secrets, and raw S3 keys have **zero `anon` access**.
- **Passwordless Managed Better Auth (Email 6-Digit OTP):** Eliminates password friction for busy field directors while enforcing RBAC (`ANON`, `DONOR`, `ORG_STAFF`, `ADMIN`).
- **First-Party Passwordless AWS Integrations (Scoped IAM Mode):**
  - **Amazon S3 (`attesta_storage`):** Strictly isolated `private/raw/`, `private/vetting/`, and `public/sanitized/` prefixes.
  - **Amazon Bedrock Runtime (`attesta_ai`):** **Amazon Nova Pro (`us.amazon.nova-pro-v1:0`)** for multimodal policy-aware receipt OCR, visual matching, and safeguarding detection + **Amazon Titan Multimodal Embeddings (`amazon.titan-embed-image-v1`)** for 1,024-dim `pgvector` visual duplicate detection.

---

### 4. Unit Economics & Global Impact
Running on the **AWS Amplify Gen 3 Basic Free Tier (`$0/month`)**, each end-to-end verified proof costs **`~$0.008–$0.015`** across Bedrock Nova Pro, Titan Embeddings, and S3—making institutional-grade fraud prevention, child safeguarding, and public accountability affordable for every orphanage, meetup, and community project worldwide.

---

## Part 2: <3-Minute Demo Video Shot List (Target: 2m 45s)

| Time | Screen / Route | Action on Screen | Voiceover Talking Points |
|---|---|---|---|
| **0:00 – 0:25** | `/` (Public Trust Center) | Show Hero (*"Privacy for the child · Anonymity for the donor · Public proof for every \$1"*), **Live Ledger Totals** + **Transparent Audit Funnel** (`Verified`, `Review`, `Blocked`, `Overdue`), and multi-vertical cards (**Child Safety & Food** + **Event Sponsorship**). Toggle **EN ↔ FR**. | "In 2026, 38% of charity fraud is insider misuse and nearly 9 in 10 first-time donors never give again. Meet **Maliga**—a non-custodial, pluggable AI trust API and Public Trust Map on **AWS Amplify Gen 3** that turns any delivery, event budget, or community milestone into cryptographic proof of work." |
| **0:25 – 0:55** | `/` → **Public Trust Map** & **Overdue & Flagged Log** | Switch to **Public Trust Map**: highlight the dashed **City Cluster** privacy circle protecting children's homes vs. the **Exact Venue** gold pin for **Douala Tech & Builders Summit**. Click **Overdue & Flagged Log** showing an overdue proof clock and a blocked duplicate receipt. | "Every workspace picks a Policy Pack. Orphanages lock to city-cluster privacy circles with strict minor quarantine, while public events pin exact venues. And instead of hiding bad news, our anti-ghosting overdue clocks and blocked duplicate log stay public." |
| **0:55 – 1:25** | `/` → **Fraud & Privacy Sandbox** | Click **Fraud & Privacy Sandbox** (no login): run **Inflated Receipt** (`1 sac riz 50kg @ 36,000 XAF` → `PRICE_VARIANCE_ALERT`), **Duplicate Blocked** (`pgvector` catch), and **Child Privacy Guard** (`QUARANTINED_MINORS`, supply photo withheld + dark PII bar on real Douala receipt). | "Every submission passes 5 deterministic gates using Amazon Bedrock Nova Pro, Titan Multimodal Embeddings, `pgvector`, and `sharp`—stripping EXIF/GPS, catching cropped duplicates, auditing regional XAF prices, and quarantining any photo with a child." |
| **1:25 – 1:55** | `/verify/[hash]` + `/developers` | Open a verified certificate showing the serrated tactile receipt, QR code, **Local Peer & Supplier Vouches**, and 1-click **Copy HTML Badge**. Jump to `/developers` to generate a scoped `mlg_live_...` API key and show the copyable `POST /api/v1/verifications` `curl` + signed HMAC-SHA256 webhook logs. | "Any WhatsApp bot, event platform, or NGO site plugs straight into `POST /api/v1/verifications` with a scoped workspace key, receives signed HMAC-SHA256 webhooks, and embeds a permanent verified badge." |
| **1:55 – 2:25** | `/donor` & `/org` | Show `/donor` filtered by Policy Pack, opening the **Fund** modal with `Direct Supplier Payment`, PII-redacted MoMo receipt upload, **7d/14d Proof-Due Clock**, and **Anonymous-by-default** `MLG-XXXX-XXXX` code. Flash `/org` offline PWA queue. | "Donors pay vetted wholesalers directly, stay anonymous by default with private `MLG-XXXX-XXXX` codes, and set proof-due clocks—while field teams can capture proofs even offline on 2G/3G." |
| **2:25 – 2:45** | `/admin` + Architecture Slide | Show Trust Ops review queue, Peer Vouches manager, and Draw.io Solutions Architecture with **`~$0.01/verification`** cost on Amplify Gen 3 Free Tier. | "One horizontal trust engine on AWS Amplify Gen 3, PostgreSQL 17 `pgvector`, passwordless Better Auth, S3, and Bedrock—costing about one cent per verified proof." |
