import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { PutObjectCommand } from "@aws-sdk/client-s3";
import { ConverseCommand } from "@aws-sdk/client-bedrock-runtime";
import { z } from "zod";
import type { Database } from "@/db.types";
import {
  getAuthenticatedActor,
  getServiceClient,
} from "@/lib/amplify-server";
import { getBedrockClient, getVisionModelId } from "@/lib/bedrock";
import { getBucketName, getS3Client, isS3Configured } from "@/lib/s3";

const MAX_VETTING_DOC_BYTES = 4 * 1024 * 1024;
const VETTING_MIME_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};

const UpdateOrgProfileSchema = z.object({
  name: z.string().min(3).max(140).optional(),
  orgType: z
    .enum([
      "CHILDRENS_HOME",
      "COMMUNITY_KITCHEN",
      "LOCAL_NGO",
      "SCHOOL_PROGRAM",
    ])
    .optional(),
  regionPublic: z.string().min(3).max(120).optional(),
  beneficiaryCount: z.number().int().min(1).max(10000).nullable().optional(),
  directorName: z.string().min(2).max(120).optional(),
  directorPhone: z.string().min(6).max(60).optional(),
  directorEmail: z.string().email().max(140).nullable().optional(),
  exactAddress: z.string().max(300).nullable().optional(),
  legalDocType: z
    .enum([
      "MINAS_ACCORD",
      "ARRETE",
      "ASSOCIATION_DECLARATION",
      "OTHER",
    ])
    .nullable()
    .optional(),
  legalRegistrationNumber: z.string().max(140).nullable().optional(),
  legalDocFileBase64: z.string().max(6_500_000).optional(),
  legalDocMimeType: z
    .enum(["image/jpeg", "image/png", "image/webp", "application/pdf"])
    .optional(),
});

function cleanStr(v: string | null | undefined): string | null {
  const s = (v ?? "").trim();
  return s.length > 0 ? s : null;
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
      if (parsed.registration_number?.trim()) {
        return parsed.registration_number.trim().slice(0, 120);
      }
    }
  } catch (err) {
    console.warn("[Maliga][OrgProfile] Doc extraction fallback:", err);
  }
  return null;
}

export async function PATCH(request: Request) {
  const actor = await getAuthenticatedActor(request);
  if (!actor) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 }
    );
  }
  if (actor.role !== "ORG_STAFF" && actor.role !== "ADMIN") {
    return NextResponse.json(
      { error: "ORG_STAFF or ADMIN role required." },
      { status: 403 }
    );
  }
  if (!actor.organizationId) {
    return NextResponse.json(
      { error: "No organization linked to your account." },
      { status: 400 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = UpdateOrgProfileSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid organization profile fields.",
        issues: parsed.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const service = getServiceClient();

  const orgUpdates: Database["public"]["Tables"]["organizations"]["Update"] = {};
  if (d.name !== undefined) orgUpdates.name = d.name.trim();
  if (d.orgType !== undefined) orgUpdates.org_type = d.orgType;
  if (d.regionPublic !== undefined) orgUpdates.region_public = d.regionPublic.trim();
  if (d.beneficiaryCount !== undefined)
    orgUpdates.beneficiary_count = d.beneficiaryCount;

  if (Object.keys(orgUpdates).length > 0) {
    const { error: orgErr } = await service
      .from("organizations")
      .update(orgUpdates)
      .eq("id", actor.organizationId);
    if (orgErr) {
      return NextResponse.json({ error: orgErr.message }, { status: 500 });
    }
  }

  let uploadedDocS3Key: string | undefined;
  let extractedRegNo: string | null = null;

  if (d.legalDocFileBase64 && d.legalDocMimeType) {
    const rawBytes = Buffer.from(d.legalDocFileBase64, "base64");
    if (rawBytes.length > MAX_VETTING_DOC_BYTES) {
      return NextResponse.json(
        { error: "Vetting document must be 4 MB or smaller." },
        { status: 400 }
      );
    }
    const ext = VETTING_MIME_EXT[d.legalDocMimeType] ?? "bin";
    const key = `private/vetting/${actor.organizationId}/${crypto.randomUUID()}.${ext}`;
    if (isS3Configured()) {
      await getS3Client().send(
        new PutObjectCommand({
          Bucket: getBucketName(),
          Key: key,
          Body: rawBytes,
          ContentType: d.legalDocMimeType,
          ServerSideEncryption: "AES256",
        })
      );
      uploadedDocS3Key = key;
    }
    if (!cleanStr(d.legalRegistrationNumber)) {
      extractedRegNo = await extractRegistrationNumberFromDoc(
        rawBytes,
        d.legalDocMimeType
      );
    }
  }

  const contactUpdates: Database["public"]["Tables"]["organization_private_contacts"]["Update"] =
    {};
  if (d.directorName !== undefined)
    contactUpdates.director_name_private = d.directorName.trim();
  if (d.directorPhone !== undefined)
    contactUpdates.director_phone_private = d.directorPhone.trim();
  if (d.directorEmail !== undefined)
    contactUpdates.director_email_private = cleanStr(d.directorEmail);
  if (d.exactAddress !== undefined)
    contactUpdates.street_address_private = cleanStr(d.exactAddress);
  if (d.legalDocType !== undefined) contactUpdates.legal_doc_type = d.legalDocType;
  if (d.legalRegistrationNumber !== undefined || extractedRegNo) {
    contactUpdates.legal_registration_number =
      cleanStr(d.legalRegistrationNumber) ?? extractedRegNo;
  }
  if (uploadedDocS3Key) {
    contactUpdates.legal_doc_s3_key = uploadedDocS3Key;
  }

  if (Object.keys(contactUpdates).length > 0) {
    contactUpdates.updated_at = new Date().toISOString();
    const { data: existingContact } = await service
      .from("organization_private_contacts")
      .select("organization_id")
      .eq("organization_id", actor.organizationId)
      .maybeSingle();

    if (existingContact) {
      const { error: contactErr } = await service
        .from("organization_private_contacts")
        .update(contactUpdates)
        .eq("organization_id", actor.organizationId);
      if (contactErr) {
        return NextResponse.json(
          { error: contactErr.message },
          { status: 500 }
        );
      }
    } else if (d.directorName && d.directorPhone) {
      const { error: insertErr } = await service
        .from("organization_private_contacts")
        .insert({
          organization_id: actor.organizationId,
          director_name_private: d.directorName.trim(),
          director_phone_private: d.directorPhone.trim(),
          director_email_private: cleanStr(d.directorEmail),
          street_address_private: cleanStr(d.exactAddress),
          legal_doc_type: d.legalDocType ?? null,
          legal_registration_number:
            cleanStr(d.legalRegistrationNumber) ?? extractedRegNo,
          legal_doc_s3_key: uploadedDocS3Key ?? null,
        });
      if (insertErr) {
        return NextResponse.json({ error: insertErr.message }, { status: 500 });
      }
    }
  }

  const [orgRes, contactRes] = await Promise.all([
    service
      .from("organizations")
      .select(
        "id, slug, name, region_public, org_type, beneficiary_count, vetting_status, created_at"
      )
      .eq("id", actor.organizationId)
      .maybeSingle(),
    service
      .from("organization_private_contacts")
      .select(
        "director_name_private, director_phone_private, director_email_private, street_address_private, legal_doc_type, legal_registration_number, legal_doc_s3_key"
      )
      .eq("organization_id", actor.organizationId)
      .maybeSingle(),
  ]);

  return NextResponse.json({
    organization: orgRes.data,
    privateContact: contactRes.data ?? null,
    extractedRegistrationNumber: extractedRegNo,
  });
}
