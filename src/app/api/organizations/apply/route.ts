import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { PutObjectCommand } from "@aws-sdk/client-s3";
import { ConverseCommand } from "@aws-sdk/client-bedrock-runtime";
import { createServerAdmin } from "@aws-amplifygen3/auth-js/server";
import { z } from "zod";
import { getBackendUrl, getServiceClient } from "@/lib/amplify-server";
import { getBedrockClient, getVisionModelId } from "@/lib/bedrock";
import { NEED_CATEGORY_VALUES } from "@/lib/need-categories";
import {
  normalizeGeoPrecision,
  normalizePolicyPack,
  resolveCityCentroid,
} from "@/lib/policy-packs";
import { getBucketName, getS3Client, isS3Configured } from "@/lib/s3";

const MAX_VETTING_DOC_BYTES = 4 * 1024 * 1024; // 4 MB
const VETTING_MIME_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};

async function autoTranslateBilingualTitle(
  rawTitle: string
): Promise<{ titleEn: string; titleFr: string }> {
  const clean = rawTitle.trim();
  if (!clean) return { titleEn: "", titleFr: "" };
  try {
    const res = await getBedrockClient().send(
      new ConverseCommand({
        modelId: getVisionModelId(),
        inferenceConfig: { maxTokens: 160, temperature: 0 },
        messages: [
          {
            role: "user",
            content: [
              {
                text: [
                  "Translate this orphanage supply/facility requirement title into both natural English and natural French.",
                  'Return ONLY compact JSON: {"en":"...","fr":"..."}',
                  `Input: ${clean}`,
                ].join("\n"),
              },
            ],
          },
        ],
      })
    );
    const text =
      res.output?.message?.content
        ?.map((b) => ("text" in b && b.text ? b.text : ""))
        .join("") ?? "";
    const first = text.indexOf("{");
    const last = text.lastIndexOf("}");
    if (first !== -1 && last > first) {
      const parsed = JSON.parse(text.slice(first, last + 1)) as {
        en?: string;
        fr?: string;
      };
      if (parsed.en && parsed.fr) {
        return {
          titleEn: parsed.en.trim().slice(0, 180),
          titleFr: parsed.fr.trim().slice(0, 180),
        };
      }
    }
  } catch (err) {
    console.warn("[Maliga][Apply] Auto-translate fallback:", err);
  }
  return { titleEn: clean, titleFr: clean };
}

async function extractRegistrationNumberFromDoc(
  bytes: Buffer,
  mimeType: string
): Promise<string | null> {
  if (!mimeType.startsWith("image/")) return null;
  const format =
    mimeType === "image/png"
      ? "png"
      : mimeType === "image/webp"
        ? "webp"
        : "jpeg";
  try {
    const res = await getBedrockClient().send(
      new ConverseCommand({
        modelId: getVisionModelId(),
        inferenceConfig: { maxTokens: 120, temperature: 0 },
        messages: [
          {
            role: "user",
            content: [
              {
                text: 'Extract the official registration / Arrêté / MINAS Accord / Récépissé number from this legal document image. Return ONLY JSON: {"registration_number": string | null}.',
              },
              {
                image: { format, source: { bytes } },
              },
            ],
          },
        ],
      })
    );
    const text =
      res.output?.message?.content
        ?.map((b) => ("text" in b && b.text ? b.text : ""))
        .join("") ?? "";
    const first = text.indexOf("{");
    const last = text.lastIndexOf("}");
    if (first !== -1 && last > first) {
      const parsed = JSON.parse(text.slice(first, last + 1)) as {
        registration_number?: string | null;
      };
      return parsed.registration_number?.trim().slice(0, 120) || null;
    }
  } catch (err) {
    console.warn("[Maliga][Apply] Legal doc OCR fallback:", err);
  }
  return null;
}

const ApplyOrgSchema = z.object({
  // Public directory details (NO street addresses or phones here)
  orgName: z.string().min(3).max(160),
  orgType: z.enum([
    "CHILDRENS_HOME",
    "COMMUNITY_KITCHEN",
    "COMMUNITY",
    "EVENT_ORGANIZER",
    "LOCAL_NGO",
    "SCHOOL_PROGRAM",
  ]),
  policyPack: z
    .enum([
      "CHILD_SAFEGUARDING_FOOD",
      "EVENT_SPONSORSHIP",
      "COMMUNITY_MILESTONE",
    ])
    .optional(),
  regionPublic: z.string().min(2).max(120),
  beneficiaryCount: z.number().int().min(1).max(50000),
  preferredLang: z.enum(["en", "fr"]).default("fr"),

  // Private director verification details (stored strictly in organization_private_contacts)
  directorNamePrivate: z.string().min(2).max(120),
  directorPhonePrivate: z.string().min(6).max(60),
  streetAddressPrivate: z.string().min(4).max(240),
  legalDocType: z
    .enum(["MINAS_ACCORD", "ARRETE", "ASSOCIATION_DECLARATION", "OTHER", ""])
    .optional(),
  legalRegistrationNumber: z.string().max(120).optional().or(z.literal("")),
  legalDocBase64: z.string().max(6_000_000).optional().or(z.literal("")),
  legalDocMimeType: z.string().max(60).optional().or(z.literal("")),

  // Better Auth passwordless email for the director (ORG_STAFF — signs in via 6-digit OTP)
  email: z.string().email(),

  // Direct Non-Custodial Receiving Details (Wholesale Supplier vs. Direct Org Account)
  preferredPayoutRoute: z
    .enum(["WHOLESALE_SUPPLIER", "DIRECT_ORG_ACCOUNT"])
    .optional()
    .default("WHOLESALE_SUPPLIER"),
  preferredSupplierName: z.string().max(160).optional().or(z.literal("")),
  preferredSupplierPhone: z.string().max(60).optional().or(z.literal("")),
  momoProvider: z
    .enum(["MTN_MOMO", "ORANGE_MONEY", "BOTH", "OTHER"])
    .optional()
    .default("MTN_MOMO"),
  momoNumber: z.string().max(60).optional().or(z.literal("")),
  momoAccountName: z.string().max(140).optional().or(z.literal("")),
  bankName: z.string().max(140).optional().or(z.literal("")),
  bankAccountHolder: z.string().max(140).optional().or(z.literal("")),
  bankAccountNumber: z.string().max(100).optional().or(z.literal("")),
  bankSwiftCode: z.string().max(40).optional().or(z.literal("")),
  paymentInstructions: z.string().max(500).optional().or(z.literal("")),

  // Optional initial Proof-of-Need requests (multiple supported; hidden until org is VERIFIED)
  initialNeeds: z
    .array(
      z.object({
        title: z.string().max(180).optional().or(z.literal("")),
        titleEn: z.string().max(180).optional().or(z.literal("")),
        titleFr: z.string().max(180).optional().or(z.literal("")),
        category: z.enum(NEED_CATEGORY_VALUES).default("FOOD_SUPPLIES"),
        targetAmountXaf: z.number().int().min(5000).max(50_000_000),
        estimatedMeals: z.number().int().min(0).max(100_000).default(0),
        notes: z.string().max(600).optional().or(z.literal("")),
      })
    )
    .max(10)
    .optional(),
  // Legacy single-need fields kept backwards-compatible
  initialNeedTitleEn: z.string().max(180).optional().or(z.literal("")),
  initialNeedTitleFr: z.string().max(180).optional().or(z.literal("")),
  initialNeedCategory: z
    .enum(NEED_CATEGORY_VALUES)
    .optional()
    .default("FOOD_SUPPLIES"),
  initialNeedTargetXaf: z.number().int().min(5000).max(50_000_000).optional(),
  initialNeedMeals: z.number().int().min(0).max(100_000).optional(),
});

function slugify(name: string): string {
  const base = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 52);
  const suffix = crypto.randomBytes(2).toString("hex");
  return `${base || "org"}-${suffix}`;
}

/**
 * Public self-registration endpoint for orphanages, community kitchens,
 * school programs, and local NGOs applying to join Maliga.
 *
 * Security invariants:
 * - ALWAYS creates organizations with vetting_status = 'PENDING' (hidden from anon/donors by RLS)
 * - ALWAYS assigns role = 'ORG_STAFF' (never ADMIN)
 * - Stores director name, phone, email, and street address strictly in organization_private_contacts
 */
export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const parsed = ApplyOrgSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Please check all required organization and director fields.",
        issues: parsed.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const data = parsed.data;
  const service = getServiceClient();
  const serverAdmin = createServerAdmin({
    baseUrl: `${getBackendUrl()}/auth`,
  });

  // 1. Create passwordless Better Auth account for the organization director (signs in via Email OTP)
  const createdUser = await serverAdmin.createUser({
    email: data.email.trim().toLowerCase(),
    name: data.directorNamePrivate.trim(),
  });

  if (createdUser.error || !createdUser.data?.user?.id) {
    const code = createdUser.error?.code;
    return NextResponse.json(
      {
        error:
          code === "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL"
            ? "An account with this email already exists. Please sign in or use another email."
            : createdUser.error?.message || "Unable to create organization staff account.",
      },
      { status: 409 }
    );
  }

  const userId = createdUser.data.user.id;
  const slug = slugify(data.orgName);

  // 2. Insert organization as PENDING (hidden from public ledger & donors until Admin approves)
  const resolvedPolicyPack = normalizePolicyPack(
    data.policyPack ??
      (data.orgType === "EVENT_ORGANIZER"
        ? "EVENT_SPONSORSHIP"
        : data.orgType === "COMMUNITY"
          ? "COMMUNITY_MILESTONE"
          : "CHILD_SAFEGUARDING_FOOD")
  );
  const resolvedGeoPrecision = normalizeGeoPrecision(null, resolvedPolicyPack);
  const centroid = resolveCityCentroid(data.regionPublic);

  const { data: org, error: orgErr } = await service
    .from("organizations")
    .insert({
      name: data.orgName.trim(),
      slug,
      org_type: data.orgType,
      policy_pack: resolvedPolicyPack,
      geo_precision: resolvedGeoPrecision,
      lat_public: centroid.lat,
      lng_public: centroid.lng,
      ladder_tier: "TIER_1_STARTER",
      region_public: data.regionPublic.trim(),
      beneficiary_count: data.beneficiaryCount,
      vetting_status: "PENDING",
    })
    .select("id, slug, name, org_type, region_public, vetting_status")
    .single();

  if (orgErr || !org) {
    await serverAdmin.deleteUser({ userId }).catch(() => {});
    return NextResponse.json(
      { error: orgErr?.message || "Failed to register organization." },
      { status: 500 }
    );
  }

  // 3. Optional private legal/vetting document upload (MINAS Accord / Arrêté / Association)
  let legalDocS3Key: string | null = null;
  let extractedRegNum = (data.legalRegistrationNumber ?? "").trim() || null;

  if (data.legalDocBase64 && data.legalDocMimeType && isS3Configured()) {
    const ext = VETTING_MIME_EXT[data.legalDocMimeType];
    if (ext) {
      const cleanedBase64 = data.legalDocBase64.includes(",")
        ? data.legalDocBase64.split(",")[1] ?? ""
        : data.legalDocBase64;
      const docBuffer = Buffer.from(cleanedBase64, "base64");
      if (docBuffer.length > 0 && docBuffer.length <= MAX_VETTING_DOC_BYTES) {
        legalDocS3Key = `private/vetting/${org.id}/doc.${ext}`;
        try {
          await getS3Client().send(
            new PutObjectCommand({
              Bucket: getBucketName(),
              Key: legalDocS3Key,
              Body: docBuffer,
              ContentType: data.legalDocMimeType,
            })
          );
          if (!extractedRegNum) {
            extractedRegNum = await extractRegistrationNumberFromDoc(
              docBuffer,
              data.legalDocMimeType
            );
          }
        } catch (err) {
          console.warn("[Maliga][Apply] Private legal doc upload skipped:", err);
          legalDocS3Key = null;
        }
      }
    }
  }

  // Store private director verification details in RLS-protected table
  const { error: contactErr } = await service
    .from("organization_private_contacts")
    .insert({
      organization_id: org.id,
      director_name_private: data.directorNamePrivate.trim(),
      director_phone_private: data.directorPhonePrivate.trim(),
      director_email_private: data.email.trim().toLowerCase(),
      street_address_private: data.streetAddressPrivate.trim(),
      legal_doc_type: data.legalDocType || null,
      legal_registration_number: extractedRegNum,
      legal_doc_s3_key: legalDocS3Key,
    });

  if (contactErr) {
    await service.from("organizations").delete().eq("id", org.id);
    await serverAdmin.deleteUser({ userId }).catch(() => {});
    return NextResponse.json(
      { error: "Failed to store private director verification contact." },
      { status: 500 }
    );
  }

  // 3b. Store preferred payout route (Wholesale Supplier vs. Direct Org Account) & details
  const momoNum = (data.momoNumber ?? "").trim() || null;
  const bankNum = (data.bankAccountNumber ?? "").trim() || null;
  const supplierName = (data.preferredSupplierName ?? "").trim() || null;
  const supplierPhone = (data.preferredSupplierPhone ?? "").trim() || null;
  await service.from("organization_payout_rails").upsert(
    {
      organization_id: org.id,
      preferred_payout_route: data.preferredPayoutRoute,
      preferred_supplier_name: supplierName,
      preferred_supplier_phone: supplierPhone,
      momo_provider: momoNum ? data.momoProvider : null,
      momo_number: momoNum,
      momo_account_name: (data.momoAccountName ?? "").trim() || null,
      bank_name: (data.bankName ?? "").trim() || null,
      bank_account_holder: (data.bankAccountHolder ?? "").trim() || null,
      bank_account_number: bankNum,
      bank_swift_code: (data.bankSwiftCode ?? "").trim() || null,
      payment_instructions: (data.paymentInstructions ?? "").trim() || null,
    },
    { onConflict: "organization_id" }
  );

  // 4. Link director's profile as ORG_STAFF for this organization
  const { error: profileErr } = await service.from("profiles").upsert(
    {
      id: userId,
      role: "ORG_STAFF",
      full_name: data.directorNamePrivate.trim(),
      organization_id: org.id,
      preferred_lang: data.preferredLang,
    },
    { onConflict: "id" }
  );

  if (profileErr) {
    await service.from("organizations").delete().eq("id", org.id);
    await serverAdmin.deleteUser({ userId }).catch(() => {});
    return NextResponse.json(
      { error: "Failed to create organization staff profile." },
      { status: 500 }
    );
  }

  // 5. Optional initial Proof-of-Need requests (multiple supported; invisible to public until org is VERIFIED)
  const needsToInsert: Array<{
    organization_id: string;
    title_en: string;
    title_fr: string;
    category: string;
    expected_items: [];
    target_amount_xaf: number;
    target_amount_usd: number;
    estimated_meals: number;
    notes: string | null;
    status: "OPEN";
  }> = [];

  if (Array.isArray(data.initialNeeds) && data.initialNeeds.length > 0) {
    for (const item of data.initialNeeds) {
      const singleTitle = (item.title ?? "").trim();
      let tEn = (item.titleEn ?? "").trim();
      let tFr = (item.titleFr ?? "").trim();

      if (singleTitle.length >= 4 && !tEn && !tFr) {
        const translated = await autoTranslateBilingualTitle(singleTitle);
        tEn = translated.titleEn;
        tFr = translated.titleFr;
      } else {
        tEn = tEn || tFr || singleTitle;
        tFr = tFr || tEn || singleTitle;
      }

      if (tEn.length >= 4 && item.targetAmountXaf >= 5000) {
        needsToInsert.push({
          organization_id: org.id,
          title_en: tEn,
          title_fr: tFr,
          category: item.category,
          expected_items: [],
          target_amount_xaf: item.targetAmountXaf,
          target_amount_usd: Number((item.targetAmountXaf / 600).toFixed(2)),
          estimated_meals: item.estimatedMeals ?? 0,
          notes: item.notes?.trim() || null,
          status: "OPEN",
        });
      }
    }
  } else {
    const titleEn = (data.initialNeedTitleEn || data.initialNeedTitleFr || "").trim();
    const titleFr = (data.initialNeedTitleFr || data.initialNeedTitleEn || "").trim();
    if (titleEn.length >= 4 && data.initialNeedTargetXaf) {
      needsToInsert.push({
        organization_id: org.id,
        title_en: titleEn,
        title_fr: titleFr,
        category: data.initialNeedCategory,
        expected_items: [],
        target_amount_xaf: data.initialNeedTargetXaf,
        target_amount_usd: Number((data.initialNeedTargetXaf / 600).toFixed(2)),
        estimated_meals: data.initialNeedMeals ?? 0,
        notes: null,
        status: "OPEN",
      });
    }
  }

  let createdNeedIds: string[] = [];
  if (needsToInsert.length > 0) {
    const { data: insertedNeeds } = await service
      .from("need_requests")
      .insert(needsToInsert)
      .select("id");
    createdNeedIds = (insertedNeeds ?? []).map((n) => n.id);
  }

  return NextResponse.json(
    {
      organization: org,
      initialNeedId: createdNeedIds[0] ?? null,
      initialNeedIds: createdNeedIds,
      vettingStatus: "PENDING",
      message:
        "Application submitted! Sign in to track your Trust Ops verification status.",
    },
    { status: 201 }
  );
}
