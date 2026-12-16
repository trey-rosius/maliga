import crypto from "node:crypto";
import sharp, { type OverlayOptions } from "sharp";
import type { BoundingBox, SafeguardingStatus } from "@/lib/schemas";

export function computeSha256(buffer: Buffer): string {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

export interface StrippedImageResult {
  buffer: Buffer;
  width: number;
  height: number;
  exifStripped: true;
}

/**
 * Gate 1 deterministic EXIF/GPS/camera metadata stripper & WebP normalizer.
 * Omitting `.withMetadata()` ensures sharp strips 100% of EXIF, GPS, XMP, and IPTC tags.
 */
export async function stripExifAndNormalize(
  rawBuffer: Buffer
): Promise<StrippedImageResult> {
  const transformed = sharp(rawBuffer)
    .rotate()
    .resize({
      width: 1600,
      height: 1600,
      fit: "inside",
      withoutEnlargement: true,
    })
    .webp({ quality: 82 });

  const { data, info } = await transformed.toBuffer({ resolveWithObject: true });

  return {
    buffer: data,
    width: info.width,
    height: info.height,
    exifStripped: true,
  };
}

/**
 * Converts an EXIF-stripped image buffer to JPEG for Bedrock embedding models
 * (amazon.titan-embed-image-v1 accepts JPEG/PNG).
 */
export async function convertToEmbeddingJpeg(buffer: Buffer): Promise<Buffer> {
  return sharp(buffer)
    .resize({
      width: 1024,
      height: 1024,
      fit: "inside",
      withoutEnlargement: true,
    })
    .jpeg({ quality: 85 })
    .toBuffer();
}

interface PixelRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

function toPaddedPixelRect(
  box: BoundingBox,
  imgWidth: number,
  imgHeight: number,
  paddingRatio: number
): PixelRect | null {
  if (imgWidth <= 0 || imgHeight <= 0) return null;

  const padX = box.w * paddingRatio;
  const padY = box.h * paddingRatio;

  const x0 = Math.max(0, Math.min(1, box.x - padX));
  const y0 = Math.max(0, Math.min(1, box.y - padY));
  const x1 = Math.max(0, Math.min(1, box.x + box.w + padX));
  const y1 = Math.max(0, Math.min(1, box.y + box.h + padY));

  const left = Math.min(imgWidth - 1, Math.max(0, Math.floor(x0 * imgWidth)));
  const top = Math.min(imgHeight - 1, Math.max(0, Math.floor(y0 * imgHeight)));
  const right = Math.min(imgWidth, Math.max(left + 1, Math.ceil(x1 * imgWidth)));
  const bottom = Math.min(imgHeight, Math.max(top + 1, Math.ceil(y1 * imgHeight)));

  const width = right - left;
  const height = bottom - top;

  if (width <= 0 || height <= 0) return null;
  return { left, top, width, height };
}

/**
 * Composites either heavy pixelation+Gaussian blur (for faces) or solid charcoal
 * redaction bars (for receipt PII such as phone numbers, bank accounts, IDs)
 * over normalized [0..1] bounding boxes with safety padding.
 */
export async function applyRedactionBoxes(
  webpBuffer: Buffer,
  boxes: BoundingBox[],
  mode: "blur" | "solid_dark",
  paddingRatio = 0.15
): Promise<Buffer> {
  if (boxes.length === 0) return webpBuffer;

  const meta = await sharp(webpBuffer).metadata();
  const imgWidth = meta.width ?? 0;
  const imgHeight = meta.height ?? 0;
  if (imgWidth <= 0 || imgHeight <= 0) return webpBuffer;

  const composites: OverlayOptions[] = [];

  for (const box of boxes) {
    const rect = toPaddedPixelRect(box, imgWidth, imgHeight, paddingRatio);
    if (!rect) continue;

    if (mode === "blur") {
      const tinyW = Math.max(4, Math.round(rect.width / 14));
      const tinyH = Math.max(4, Math.round(rect.height / 14));

      const blurredPatch = await sharp(webpBuffer)
        .extract(rect)
        .resize(tinyW, tinyH, { fit: "fill" })
        .blur(2)
        .resize(rect.width, rect.height, {
          fit: "fill",
          kernel: sharp.kernel.nearest,
        })
        .blur(8)
        .webp({ quality: 80 })
        .toBuffer();

      composites.push({
        input: blurredPatch,
        left: rect.left,
        top: rect.top,
      });
    } else {
      const solidBar = await sharp({
        create: {
          width: rect.width,
          height: rect.height,
          channels: 4,
          background: { r: 20, g: 24, b: 22, alpha: 1 },
        },
      })
        .png()
        .toBuffer();

      composites.push({
        input: solidBar,
        left: rect.left,
        top: rect.top,
      });
    }
  }

  if (composites.length === 0) return webpBuffer;

  return sharp(webpBuffer)
    .composite(composites)
    .webp({ quality: 82 })
    .toBuffer();
}

export interface SafeguardingEnforcementResult {
  safeguardingStatus: SafeguardingStatus;
  sanitizedSupplyBuffer: Buffer | null;
  sanitizedReceiptBuffer: Buffer;
}

/**
 * Hard Child Safeguarding & Receipt PII Redaction Policy (Gate 3):
 * - minorsSuspected === true -> QUARANTINED_MINORS, sanitizedSupplyBuffer = null (NEVER published!)
 * - facesDetected === true   -> REDACTED_FACES, heavy blur over all face boxes (+15% safety padding;
 *                               or full-frame blur if model detected faces without boxes)
 * - otherwise                -> CLEAN, EXIF-stripped supply copy published
 * - Receipt PII boxes are ALWAYS masked with solid dark bars.
 */
export async function enforceSafeguardingPolicy(params: {
  supplyWebp: Buffer;
  receiptWebp: Buffer;
  facesDetected: boolean;
  minorsSuspected: boolean;
  faceBoxes: BoundingBox[];
  piiBoxesOnReceipt: BoundingBox[];
}): Promise<SafeguardingEnforcementResult> {
  const sanitizedReceiptBuffer = await applyRedactionBoxes(
    params.receiptWebp,
    params.piiBoxesOnReceipt,
    "solid_dark",
    0.08
  );

  if (params.minorsSuspected) {
    return {
      safeguardingStatus: "QUARANTINED_MINORS",
      sanitizedSupplyBuffer: null,
      sanitizedReceiptBuffer,
    };
  }

  if (params.facesDetected) {
    const boxesToBlur: BoundingBox[] =
      params.faceBoxes.length > 0
        ? params.faceBoxes
        : [{ x: 0, y: 0, w: 1, h: 1, label: "fallback_full_frame_face_blur" }];

    const redactedSupply = await applyRedactionBoxes(
      params.supplyWebp,
      boxesToBlur,
      "blur",
      0.15
    );

    return {
      safeguardingStatus: "REDACTED_FACES",
      sanitizedSupplyBuffer: redactedSupply,
      sanitizedReceiptBuffer,
    };
  }

  return {
    safeguardingStatus: "CLEAN",
    sanitizedSupplyBuffer: params.supplyWebp,
    sanitizedReceiptBuffer,
  };
}
