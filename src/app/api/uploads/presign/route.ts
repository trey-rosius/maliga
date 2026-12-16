import crypto from "node:crypto";
import { NextResponse } from "next/server";
import {
  getAuthenticatedActor,
  getServiceClient,
} from "@/lib/amplify-server";
import {
  buildRawS3Key,
  createRawUploadPresignedUrl,
  isS3Configured,
} from "@/lib/s3";
import { PresignUploadRequestSchema } from "@/lib/schemas";

export async function POST(request: Request) {
  const actor = await getAuthenticatedActor(request);
  if (!actor) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 }
    );
  }

  if (actor.role !== "ORG_STAFF" && actor.role !== "ADMIN") {
    return NextResponse.json(
      { error: "Only verified organization staff or Trust Ops admins can upload delivery proofs." },
      { status: 403 }
    );
  }

  if (!isS3Configured()) {
    return NextResponse.json(
      {
        error:
          "S3 integration is not connected yet (BUCKET_NAME missing). Connect S3 to preview and download .env.local.",
      },
      { status: 503 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = PresignUploadRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid upload presign request.",
        issues: parsed.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const { needRequestId, supplyContentType, receiptContentType } = parsed.data;
  const service = getServiceClient();

  const { data: need, error: needError } = await service
    .from("need_requests")
    .select("id, organization_id, status")
    .eq("id", needRequestId)
    .maybeSingle();

  if (needError || !need) {
    return NextResponse.json(
      { error: "Need request not found." },
      { status: 404 }
    );
  }

  if (
    actor.role === "ORG_STAFF" &&
    actor.organizationId !== need.organization_id
  ) {
    return NextResponse.json(
      { error: "You can only upload proofs for your own organization's need requests." },
      { status: 403 }
    );
  }

  const submissionId = crypto.randomUUID();
  const supplyKey = buildRawS3Key(submissionId, "supply", supplyContentType);
  const receiptKey = buildRawS3Key(submissionId, "receipt", receiptContentType);

  try {
    const [supplyUploadUrl, receiptUploadUrl] = await Promise.all([
      createRawUploadPresignedUrl({
        key: supplyKey,
        contentType: supplyContentType,
        expiresInSeconds: 300,
      }),
      createRawUploadPresignedUrl({
        key: receiptKey,
        contentType: receiptContentType,
        expiresInSeconds: 300,
      }),
    ]);

    return NextResponse.json(
      {
        submissionId,
        needRequestId: need.id,
        organizationId: need.organization_id,
        expiresInSeconds: 300,
        supply: {
          key: supplyKey,
          uploadUrl: supplyUploadUrl,
          contentType: supplyContentType,
        },
        receipt: {
          key: receiptKey,
          uploadUrl: receiptUploadUrl,
          contentType: receiptContentType,
        },
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("[Maliga][Presign] Failed to generate presigned S3 URLs:", err);
    return NextResponse.json(
      { error: "Unable to generate upload URLs. Verify S3 integration permissions." },
      { status: 500 }
    );
  }
}
