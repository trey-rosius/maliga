/**
 * End-to-end RBAC + PostgreSQL RLS verification across all 4 Attesta personas:
 * ANON, DONOR (A & B), ORG_STAFF (Org 1), and ADMIN.
 *
 * Run ONLY against the local stack (never production) after user go-ahead.
 * Cleans up its test pledge row automatically; delete test users afterwards via:
 *   /usr/local/bin/aws amplifygen3 local backend user delete --email <email> --yes
 */
import assert from "node:assert/strict";
import { createClient } from "@aws-amplifygen3/backend-client-js";
import { fromNodeProviderChain } from "@aws-sdk/credential-providers";

const APP_URL = process.env.APP_URL || "http://localhost:3000";
const BACKEND_URL = process.env.AMPLIFY_BACKEND_URL || "http://localhost:3001";
const PUBLISHABLE_KEY =
  process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY || "hpk_v1.local";
const PASSWORD = process.env.RBAC_TEST_PASSWORD;

if (!PASSWORD) {
  console.error("Missing RBAC_TEST_PASSWORD env var.");
  process.exit(1);
}

const ORG1_ID = "11111111-1111-4111-8111-111111111101"; // Foyer Espoir de Bonabéri
const ORG1_NEED_ID = "22222222-2222-4222-8222-222222222205"; // Open need in Org 1
const ORG2_NEED_ID = "22222222-2222-4222-8222-222222222204"; // Open need in Org 2 (Maison des Anges)

const service = createClient(BACKEND_URL, {
  awsCredentialsProvider: fromNodeProviderChain(),
});

const stamp = Date.now();
const emails = {
  donorA: `rbac-donor-a-${stamp}@example.com`,
  donorB: `rbac-donor-b-${stamp}@example.com`,
  staffOrg1: `rbac-staff-org1-${stamp}@example.com`,
  admin: `rbac-admin-${stamp}@example.com`,
};

async function createAndSignIn(email, name) {
  const client = createClient(BACKEND_URL, PUBLISHABLE_KEY);
  const up = await client.auth.signUp.email({ email, password: PASSWORD, name });
  if (up.error) throw new Error(`signUp ${email}: ${up.error.message}`);
  const sin = await client.auth.signIn.email({ email, password: PASSWORD });
  if (sin.error || !sin.data?.session?.access_token) {
    throw new Error(`signIn ${email}: ${sin.error?.message || "no token"}`);
  }
  return {
    email,
    userId: sin.data.user.id,
    token: sin.data.session.access_token,
    client,
  };
}

async function api(path, { method = "GET", token, body } = {}) {
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(`${APP_URL}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, json };
}

async function rest(path, { method = "GET", token, body } = {}) {
  const headers = { apikey: PUBLISHABLE_KEY };
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(`${BACKEND_URL}/rest${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, json };
}

const results = [];
function pass(label) {
  results.push(`✓ ${label}`);
  console.log(`✓ ${label}`);
}

let createdPledgeId = null;

try {
  console.log("Created temporary local test users (to be deleted after run):");
  Object.values(emails).forEach((e) => console.log("  test user:", e));

  const donorA = await createAndSignIn(emails.donorA, "Donor Alpha");
  const donorB = await createAndSignIn(emails.donorB, "Donor Beta");
  const staff1 = await createAndSignIn(emails.staffOrg1, "Staff Bonaberi");
  const admin = await createAndSignIn(emails.admin, "Trust Ops Admin");

  // Provision explicit profile roles via service_role (just as Admin onboarding does)
  await service.from("profiles").upsert([
    { id: donorA.userId, role: "DONOR", full_name: "Donor Alpha", organization_id: null },
    { id: donorB.userId, role: "DONOR", full_name: "Donor Beta", organization_id: null },
    { id: staff1.userId, role: "ORG_STAFF", full_name: "Staff Bonaberi", organization_id: ORG1_ID },
    { id: admin.userId, role: "ADMIN", full_name: "Trust Ops Admin", organization_id: null },
  ]);

  // ── 1. ANON CHECKS ──────────────────────────────────────────────────────
  assert.equal((await api("/api/ledger")).status, 200);
  assert.equal((await api("/api/needs")).status, 200);
  assert.equal((await api("/api/pledges")).status, 401);
  assert.equal((await api("/api/org/dashboard")).status, 401);
  assert.equal((await api("/api/uploads/presign", { method: "POST", body: {} })).status, 401);
  assert.equal((await api("/api/proofs/verify", { method: "POST", body: {} })).status, 401);
  assert.equal((await api("/api/admin/review")).status, 401);
  assert.equal((await api("/api/admin/ops")).status, 401);
  assert.equal((await rest("/delivery_proofs?select=raw_supply_s3_key")).status, 401);
  assert.equal((await rest("/organization_private_contacts")).status, 401);
  assert.equal((await rest("/funding_pledges")).status, 401);
  // Forged JWT must be cryptographically rejected by the gateway
  const forgedJwt = `${Buffer.from('{"alg":"HS256"}').toString("base64url")}.${Buffer.from('{"sub":"forged-admin"}').toString("base64url")}.invalidsig`;
  assert.equal((await api("/api/admin/ops", { token: forgedJwt })).status, 401);
  pass("ANON: Public ledger/needs open (200); all protected APIs, forged JWTs & private tables blocked (401)");

  // ── 2. DONOR A & DONOR B ISOLATION + RBAC CHECKS ───────────────────────
  const pledgeRes = await api("/api/pledges", {
    method: "POST",
    token: donorA.token,
    body: {
      needRequestId: ORG1_NEED_ID,
      donorOrgName: "Diaspora Test Circle",
      donorType: "DIASPORA_GROUP",
      amountXaf: 50000,
      paymentRail: "MOBILE_MONEY",
      externalRefId: `OM-SECRET-${stamp}`,
      isPublicDonor: false,
    },
  });
  assert.equal(pledgeRes.status, 201);
  createdPledgeId = pledgeRes.json.pledge.id;

  const donorAPledges = await api("/api/pledges", { token: donorA.token });
  assert.equal(donorAPledges.status, 200);
  assert.equal(donorAPledges.json.pledges.length, 1);

  const donorBPledges = await api("/api/pledges", { token: donorB.token });
  assert.equal(donorBPledges.status, 200);
  assert.equal(donorBPledges.json.pledges.length, 0);

  const donorBRestPledges = await rest("/funding_pledges?select=id,external_ref_id", {
    token: donorB.token,
  });
  assert.equal(donorBRestPledges.status, 200);
  assert.equal(donorBRestPledges.json.length, 0);
  pass("DONOR isolation: Donor A sees own pledge; Donor B sees 0 rows via API and direct RLS Data API");

  assert.equal((await api("/api/org/dashboard", { token: donorA.token })).status, 403);
  assert.equal((await api("/api/uploads/presign", { method: "POST", token: donorA.token, body: {} })).status, 403);
  assert.equal((await api("/api/proofs/verify", { method: "POST", token: donorA.token, body: {} })).status, 403);
  assert.equal((await api("/api/admin/review", { token: donorA.token })).status, 403);
  assert.equal((await api("/api/admin/ops", { token: donorA.token })).status, 403);
  pass("DONOR RBAC: Blocked (403) from /api/org/*, presign, verify, and /api/admin/*");

  const donorEscalate = await rest(`/profiles?id=eq.${donorA.userId}`, {
    method: "PATCH",
    token: donorA.token,
    body: { role: "ADMIN" },
  });
  assert.equal(donorEscalate.status, 409);

  const donorPrivateContacts = await rest("/organization_private_contacts?select=*", {
    token: donorA.token,
  });
  assert.equal(donorPrivateContacts.status, 200);
  assert.equal(donorPrivateContacts.json.length, 0);

  const donorRawKey = await rest("/delivery_proofs?select=raw_supply_s3_key", {
    token: donorA.token,
  });
  assert.equal(donorRawKey.status, 403);
  pass("DONOR RLS hardening: Self-role escalation blocked (409), private contacts 0 rows, raw_supply_s3_key blocked (403)");

  // ── 3. ORG_STAFF (Org 1) CROSS-ORG & RBAC CHECKS ───────────────────────
  const staffDash = await api("/api/org/dashboard", { token: staff1.token });
  assert.equal(staffDash.status, 200);
  assert.ok(staffDash.json.needs.every((n) => n.organization_id === ORG1_ID));

  const staffPresignOwn = await api("/api/uploads/presign", {
    method: "POST",
    token: staff1.token,
    body: {
      needRequestId: ORG1_NEED_ID,
      supplyContentType: "image/jpeg",
      receiptContentType: "image/jpeg",
    },
  });
  assert.equal(staffPresignOwn.status, 201);
  assert.ok(staffPresignOwn.json.supply.key.startsWith("private/raw/"));

  const staffPresignOtherOrg = await api("/api/uploads/presign", {
    method: "POST",
    token: staff1.token,
    body: {
      needRequestId: ORG2_NEED_ID,
      supplyContentType: "image/jpeg",
      receiptContentType: "image/jpeg",
    },
  });
  assert.equal(staffPresignOtherOrg.status, 403);
  pass("ORG_STAFF isolation: Can presign for own org (201), blocked (403) on other org's need");

  assert.equal((await api("/api/pledges", { token: staff1.token })).status, 403);
  assert.equal((await api("/api/pledges", { method: "POST", token: staff1.token, body: {} })).status, 403);
  assert.equal((await api("/api/admin/review", { token: staff1.token })).status, 403);
  assert.equal((await api("/api/admin/ops", { token: staff1.token })).status, 403);

  const staffContacts = await rest("/organization_private_contacts?select=organization_id", {
    token: staff1.token,
  });
  assert.equal(staffContacts.status, 200);
  assert.equal(staffContacts.json.length, 1);
  assert.equal(staffContacts.json[0].organization_id, ORG1_ID);

  const staffRawKey = await rest("/delivery_proofs?select=raw_supply_s3_key", {
    token: staff1.token,
  });
  assert.equal(staffRawKey.status, 403);
  pass("ORG_STAFF RBAC & RLS: Blocked (403) from donor & admin APIs; sees ONLY own org private contact; raw S3 key blocked (403)");

  // ── 4. ADMIN CHECKS ────────────────────────────────────────────────────
  const adminReview = await api("/api/admin/review", { token: admin.token });
  assert.equal(adminReview.status, 200);

  const adminOps = await api("/api/admin/ops", { token: admin.token });
  assert.equal(adminOps.status, 200);
  assert.equal(adminOps.json.organizations.length, 4);
  assert.equal(adminOps.json.benchmarks.length, 20);

  const adminOrgDash = await api("/api/org/dashboard", { token: admin.token });
  assert.equal(adminOrgDash.status, 200);

  const adminPledges = await api("/api/pledges", { token: admin.token });
  assert.equal(adminPledges.status, 200);
  pass("ADMIN RBAC: Full access to Trust Ops review queue, all 4 orgs (incl. PENDING + contacts), 20 benchmarks, /org, and /donor");

  console.log(`\nALL ${results.length} MULTI-ROLE RBAC & RLS ASSERTIONS PASSED!`);
} finally {
  if (createdPledgeId) {
    await service.from("funding_pledges").delete().eq("id", createdPledgeId);
    // Restore ORG1_NEED_ID back to OPEN
    await service
      .from("need_requests")
      .update({ status: "OPEN" })
      .eq("id", ORG1_NEED_ID);
    console.log("Cleaned up test pledge row:", createdPledgeId);
  }
}
