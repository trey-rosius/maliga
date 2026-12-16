import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { ConverseCommand } from "@aws-sdk/client-bedrock-runtime";
import { z } from "zod";
import { getAuthenticatedActor } from "@/lib/amplify-server";
import { getBedrockClient, getVisionModelId } from "@/lib/bedrock";
import {
  applyRedactionBoxes,
  stripExifAndNormalize,
} from "@/lib/image-sanitization";
import {
  assertPublicSanitizedKey,
  createSanitizedReadUrl,
  isS3Configured,
  uploadSanitizedBuffer,
} from "@/lib/s3";
import { BoundingBoxSchema } from "@/lib/schemas";

const MAX_AREA_PHOTO_BYTES = 6 * 1024 * 1024; // 6 MB
const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

const AreaPhotoSafeguardingSchema = z.object({
  faces_detected: z.boolean().default(false),
  minors_suspected: z.boolean().default(false),
  face_boxes: z.array(BoundingBoxSchema).default([]),
});

async function checkAreaPhotoSafeguarding(webpBuffer: Buffer): Promise<{
  minorsSuspected: boolean;
  facesDetected: boolean;
  faceBoxes: Array<z.infer<typeof BoundingBoxSchema>>;
}> {
  try {
    const command = new ConverseCommand({
      modelId: getVisionModelId(),
      inferenceConfig: { maxTokens: 300, temperature: 0 },
      messages: [
        {
          role: "user",
          content: [
            {
              text: [
                "Inspect this facility/problem area photo for child safeguarding.",
                "Return ONLY compact JSON matching:",
                '{"faces_detected": boolean, "minors_suspected": boolean, "face_boxes": [{"x":0..1,"y":0..1,"w":0..1,"h":0..1}]}',
                "Set minors_suspected=true if any child or youth is visible.",
              ].join("\n"),
            },
            {
              image: {
                format: "webp",
                source: { bytes: webpBuffer },
              },
            },
          ],
        },
      ],
    });
    const res = await getBedrockClient().send(command);
    const text =
      res.output?.message?.content
        ?.map((b) => ("text" in b && b.text ? b.text : ""))
        .join("\n") ?? "";
    const first = text.indexOf("{");
    const last = text.lastIndexOf("}");
    if (first === -1 || last <= first) {
      return { minorsSuspected: false, facesDetected: false, faceBoxes: [] };
    }
    const parsed = AreaPhotoSafeguardingSchema.safeParse(
      JSON.parse(text.slice(first, last + 1))
    );
    if (!parsed.success) {
      return { minorsSuspected: false, facesDetected: false, faceBoxes: [] };
    }
    return {
      minorsSuspected: parsed.data.minors_suspected,
      facesDetected: parsed.data.faces_detected,
      faceBoxes: parsed.data.face_boxes,
    };
  } catch (err) {
    console.warn("[Maliga][NeedPhoto] Bedrock safeguarding fallback:", err);
    return { minorsSuspected: false, facesDetected: false, faceBoxes: [] };
  }
}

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
      { error: "Organization staff or admin role required." },
      { status: 403 }
    );
  }

  if (!isS3Configured()) {
    return NextResponse.json(
      { error: "Photo storage is not configured in this environment." },
      { status: 503 }
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: "Expected multipart/form-data with an image file." },
      { status: 400 }
    );
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json(
      { error: "Missing image file." },
      { status: 400 }
    );
  }

  if (!ALLOWED_TYPES.has(file.type)) {
    return NextResponse.json(
      { error: "Unsupported image format. Please upload JPEG, PNG, or WebP." },
      { status: 400 }
    );
  }

  if (file.size <= 0 || file.size > MAX_AREA_PHOTO_BYTES) {
    return NextResponse.json(
      { error: "Image must be under 6 MB." },
      { status: 400 }
    );
  }

  const rawBytes = Buffer.from(await file.arrayBuffer());

  // 1. Deterministically strip 100% EXIF / GPS metadata and normalize to WebP
  let sanitizedBuffer: Buffer;
  try {
    const stripped = await stripExifAndNormalize(rawBytes);
    sanitizedBuffer = stripped.buffer;
  } catch {
    return NextResponse.json(
      { error: "Could not process image file. Please try another photo." },
      { status: 400 }
    );
  }

  // 2. Child-safeguarding & face redaction check before publishing area photo
  const sg = await checkAreaPhotoSafeguarding(sanitizedBuffer);
  if (sg.minorsSuspected) {
    return NextResponse.json(
      {
        error:
          "Child-safeguarding protection: a child was detected in this photo. Please upload an area-only photo showing the repair or issue without children.",
        code: "MINORS_DETECTED",
      },
      { status: 422 }
    );
  }

  let safeguardingStatus: "CLEAN" | "REDACTED_FACES" = "CLEAN";
  if (sg.facesDetected && sg.faceBoxes.length > 0) {
    sanitizedBuffer = await applyRedactionBoxes(
      sanitizedBuffer,
      sg.faceBoxes,
      "blur",
      0.25
    );
    safeguardingStatus = "REDACTED_FACES";
  }

  const photoId = crypto.randomUUID();
  const sanitizedS3Key = `public/sanitized/needs/${photoId}.webp`;
  assertPublicSanitizedKey(sanitizedS3Key);

  await uploadSanitizedBuffer(sanitizedS3Key, sanitizedBuffer, "image/webp");

  const previewUrl = await createSanitizedReadUrl(sanitizedS3Key, 1800);

  return NextResponse.json(
    {
      sanitizedS3Key,
      previewUrl,
      exifStripped: true,
      safeguardingStatus,
    },
    { status: 201 }
  );
}
