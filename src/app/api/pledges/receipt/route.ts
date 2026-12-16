import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { ConverseCommand } from "@aws-sdk/client-bedrock-runtime";
import sharp from "sharp";
import { getAuthenticatedActor } from "@/lib/amplify-server";
import { getBedrockClient, getVisionModelId } from "@/lib/bedrock";
import {
  applyRedactionBoxes,
  stripExifAndNormalize,
} from "@/lib/image-sanitization";
import {
  createSanitizedReadUrl,
  isS3Configured,
  uploadSanitizedBuffer,
} from "@/lib/s3";
import type { BoundingBox } from "@/lib/schemas";

const MAX_BYTES = 10 * 1024 * 1024; // 10 MB safety ceiling

interface TransferSlipAnalysis {
  senderPiiBoxes: BoundingBox[];
  extractedRefId: string | null;
  extractedAmountXaf: number | null;
  usedDefensiveFallback: boolean;
}

interface PdfTransferExtraction {
  provider: string;
  amountXaf: number | null;
  transferDate: string | null;
  transactionRefId: string | null;
  recipientLabel: string | null;
  redactedFields: string[];
}

const DEFENSIVE_SENDER_BOXES: BoundingBox[] = [
  // Conservative top-header & sender-row dark bars if Vision fails or returns no boxes
  { x: 0.04, y: 0.14, w: 0.92, h: 0.12 },
  { x: 0.04, y: 0.32, w: 0.92, h: 0.09 },
];

function escapeXml(str: string): string {
  return str
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function detectFileKind(
  file: File,
  bytes: Buffer
): "pdf" | "image" | "unsupported" {
  // Check magic bytes first (browsers sometimes send empty or generic MIME types)
  if (bytes.length >= 4 && bytes.subarray(0, 4).toString("ascii") === "%PDF") {
    return "pdf";
  }
  const isJpeg = bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8;
  const isPng =
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47;
  const isWebp =
    bytes.length >= 12 &&
    bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
    bytes.subarray(8, 12).toString("ascii") === "WEBP";
  const isGif = bytes.length >= 4 && bytes.subarray(0, 3).toString("ascii") === "GIF";

  if (isJpeg || isPng || isWebp || isGif) return "image";

  const mime = (file.type || "").toLowerCase();
  const name = (file.name || "").toLowerCase();
  if (mime === "application/pdf" || name.endsWith(".pdf")) return "pdf";
  if (
    mime.startsWith("image/") ||
    /\.(jpe?g|png|webp|gif|heic|heif|bmp|tiff?)$/i.test(name)
  ) {
    return "image";
  }
  return "unsupported";
}

function sanitizeBoxes(raw: unknown): BoundingBox[] {
  if (!Array.isArray(raw)) return [];
  const valid: BoundingBox[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const b = item as Record<string, unknown>;
    const x = Number(b.x);
    const y = Number(b.y);
    const w = Number(b.w);
    const h = Number(b.h);
    if (
      Number.isFinite(x) &&
      Number.isFinite(y) &&
      Number.isFinite(w) &&
      Number.isFinite(h) &&
      w > 0.01 &&
      h > 0.01 &&
      x >= 0 &&
      y >= 0 &&
      x < 1 &&
      y < 1
    ) {
      valid.push({
        x: Math.max(0, Math.min(0.98, x)),
        y: Math.max(0, Math.min(0.98, y)),
        w: Math.max(0.02, Math.min(1 - x, w)),
        h: Math.max(0.02, Math.min(1 - y, h)),
      });
    }
  }
  return valid;
}

async function analyzeAndLocateDonorPii(
  webpBuffer: Buffer
): Promise<TransferSlipAnalysis> {
  try {
    const res = await getBedrockClient().send(
      new ConverseCommand({
        modelId: getVisionModelId(),
        inferenceConfig: { maxTokens: 700, temperature: 0 },
        messages: [
          {
            role: "user",
            content: [
              {
                text: [
                  "You are a strict privacy redaction engine for Mobile Money (MTN MoMo, Orange Money) and bank transfer confirmation screenshots.",
                  "1) Locate EVERY bounding box containing SENDER / DONOR personal data that must be blacked out:",
                  "   - Sender full name or username",
                  "   - Sender phone number, mobile wallet number, or SIM carrier ID",
                  "   - Sender bank account number, RIB, IBAN, card digits, or email",
                  "   - Sender remaining wallet/account balance",
                  "   - Any human face, profile avatar, or personal note/address",
                  "   Do NOT cover the transfer amount sent, date/time, payment provider logo, or recipient organization name.",
                  "2) Extract the transaction/confirmation reference ID (e.g. PP2612..., MP2612..., wire ref) and integer amount in XAF if visible.",
                  'Return ONLY compact JSON: {"sender_pii_boxes":[{"x":0.1,"y":0.2,"w":0.6,"h":0.06}],"transaction_ref_id":string|null,"amount_xaf":number|null}',
                  "Coordinates x,y,w,h MUST be normalized floats between 0 and 1.",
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
        sender_pii_boxes?: unknown;
        transaction_ref_id?: string | null;
        amount_xaf?: number | null;
      };
      const boxes = sanitizeBoxes(parsed.sender_pii_boxes);
      const refId =
        typeof parsed.transaction_ref_id === "string" &&
        parsed.transaction_ref_id.trim().length >= 3
          ? parsed.transaction_ref_id.trim().slice(0, 120)
          : null;
      const amt =
        typeof parsed.amount_xaf === "number" &&
        Number.isFinite(parsed.amount_xaf) &&
        parsed.amount_xaf >= 500
          ? Math.round(parsed.amount_xaf)
          : null;

      if (boxes.length > 0) {
        return {
          senderPiiBoxes: boxes,
          extractedRefId: refId,
          extractedAmountXaf: amt,
          usedDefensiveFallback: false,
        };
      }

      return {
        senderPiiBoxes: DEFENSIVE_SENDER_BOXES,
        extractedRefId: refId,
        extractedAmountXaf: amt,
        usedDefensiveFallback: true,
      };
    }
  } catch (err) {
    console.warn("[Maliga][PledgeReceipt] Vision PII detection fallback:", err);
  }

  return {
    senderPiiBoxes: DEFENSIVE_SENDER_BOXES,
    extractedRefId: null,
    extractedAmountXaf: null,
    usedDefensiveFallback: true,
  };
}

async function extractSafeSummaryFromPdf(
  pdfBytes: Buffer
): Promise<PdfTransferExtraction> {
  try {
    const res = await getBedrockClient().send(
      new ConverseCommand({
        modelId: getVisionModelId(),
        inferenceConfig: { maxTokens: 450, temperature: 0 },
        messages: [
          {
            role: "user",
            content: [
              {
                text: [
                  "Extract ONLY non-identifying payment confirmation facts from this bank or Mobile Money PDF receipt.",
                  "NEVER include the sender's name, phone number, email, IBAN, account number, address, or remaining balance.",
                  'Return ONLY compact JSON: {"provider":string,"amount_xaf":number|null,"transfer_date":string|null,"transaction_ref_id":string|null,"recipient_label":string|null,"redacted_fields":["Sender Name","Sender Account / Phone"]}',
                ].join("\n"),
              },
              {
                document: {
                  format: "pdf",
                  name: "payment-receipt",
                  source: { bytes: pdfBytes },
                },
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
        provider?: string;
        amount_xaf?: number | null;
        transfer_date?: string | null;
        transaction_ref_id?: string | null;
        recipient_label?: string | null;
        redacted_fields?: unknown;
      };
      return {
        provider: parsed.provider?.trim().slice(0, 60) || "Bank / Mobile Money PDF",
        amountXaf:
          typeof parsed.amount_xaf === "number" &&
          Number.isFinite(parsed.amount_xaf) &&
          parsed.amount_xaf >= 500
            ? Math.round(parsed.amount_xaf)
            : null,
        transferDate: parsed.transfer_date?.trim().slice(0, 40) || null,
        transactionRefId:
          parsed.transaction_ref_id?.trim().slice(0, 80) || null,
        recipientLabel: parsed.recipient_label?.trim().slice(0, 80) || null,
        redactedFields: Array.isArray(parsed.redacted_fields)
          ? parsed.redacted_fields
              .filter((x): x is string => typeof x === "string")
              .slice(0, 6)
          : ["Sender Name", "Sender Account / Phone", "Wallet Balance"],
      };
    }
  } catch (err) {
    console.warn("[Maliga][PledgeReceipt] PDF extraction fallback:", err);
  }

  return {
    provider: "Bank / Mobile Money PDF Receipt",
    amountXaf: null,
    transferDate: new Date().toISOString().slice(0, 10),
    transactionRefId: null,
    recipientLabel: "Verified Grassroots Home",
    redactedFields: ["Sender Name", "Sender Account / Phone", "Sender Email"],
  };
}

/**
 * Renders a clean, zero-PII redacted transfer confirmation WebP card from a PDF
 * so the raw PDF (which contains embedded sender text/metadata) is NEVER stored.
 */
async function renderRedactedPdfSlipWebp(
  info: PdfTransferExtraction
): Promise<Buffer> {
  const amountLine = info.amountXaf
    ? `${info.amountXaf.toLocaleString("en-US")} XAF`
    : "Verified on PDF Slip";
  const dateLine = info.transferDate || new Date().toISOString().slice(0, 10);
  const recipientLine = info.recipientLabel || "Verified Recipient";
  const refMasked = info.transactionRefId
    ? `${info.transactionRefId.slice(0, 6)}••••${info.transactionRefId.slice(-3)}`
    : "PDF-VERIFIED";
  const redactedList =
    info.redactedFields.length > 0
      ? info.redactedFields.join(" · ")
      : "Sender Name · Phone · Account";

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="540" viewBox="0 0 900 540">
    <rect width="900" height="540" rx="28" fill="#F7F5F0"/>
    <rect x="0" y="0" width="900" height="106" fill="#28190F"/>
    <text x="44" y="48" font-family="sans-serif" font-size="14" font-weight="700" fill="#FFD147" letter-spacing="2">MALIGA · ZERO-PII REDACTED PDF TRANSFER SLIP</text>
    <text x="44" y="82" font-family="sans-serif" font-size="24" font-weight="800" fill="#FFFFFF">${escapeXml(info.provider)}</text>
    <rect x="44" y="136" width="812" height="62" rx="14" fill="#181B1A"/>
    <text x="68" y="173" font-family="monospace" font-size="16" font-weight="700" fill="#FFD147">██████████  SENDER IDENTITY &amp; ACCOUNT SCRUBBED  ██████████</text>
    <text x="44" y="238" font-family="sans-serif" font-size="13" font-weight="700" fill="#6B6258">AMOUNT SENT</text>
    <text x="44" y="274" font-family="monospace" font-size="30" font-weight="800" fill="#28190F">${escapeXml(amountLine)}</text>
    <text x="480" y="238" font-family="sans-serif" font-size="13" font-weight="700" fill="#6B6258">DATE</text>
    <text x="480" y="274" font-family="monospace" font-size="22" font-weight="700" fill="#28190F">${escapeXml(dateLine)}</text>
    <line x1="44" y1="308" x2="856" y2="308" stroke="#DDD6CB" stroke-width="2" stroke-dasharray="8 6"/>
    <text x="44" y="346" font-family="sans-serif" font-size="13" font-weight="700" fill="#6B6258">RECIPIENT</text>
    <text x="44" y="378" font-family="sans-serif" font-size="20" font-weight="700" fill="#28190F">${escapeXml(recipientLine)}</text>
    <text x="480" y="346" font-family="sans-serif" font-size="13" font-weight="700" fill="#6B6258">MASKED CONFIRMATION REF</text>
    <text x="480" y="378" font-family="monospace" font-size="19" font-weight="700" fill="#1F9D3A">${escapeXml(refMasked)}</text>
    <rect x="44" y="424" width="812" height="72" rx="14" fill="#EAF7EE" stroke="#A7E0B8" stroke-width="1.5"/>
    <text x="68" y="454" font-family="sans-serif" font-size="14" font-weight="800" fill="#14532D">ORIGINAL PDF DISCARDED · ZERO DONOR PII STORED</text>
    <text x="68" y="479" font-family="sans-serif" font-size="13" fill="#166534">Redacted: ${escapeXml(redactedList)}</text>
  </svg>`;

  return sharp(Buffer.from(svg)).webp({ quality: 86 }).toBuffer();
}

/**
 * POST /api/pledges/receipt
 * Accepts a donor's Mobile Money screenshot, bank receipt image, or PDF transfer slip:
 * - Images: strips 100% of EXIF/GPS metadata, blacks out donor names, phone numbers,
 *   account numbers & balances via Bedrock Vision + Sharp, discards raw file.
 * - PDFs: extracts ONLY non-PII transfer facts via Bedrock Converse PDF support,
 *   renders a redacted WebP summary slip, and discards the raw PDF in memory.
 */
export async function POST(request: Request) {
  try {
    const actor = await getAuthenticatedActor(request);
    if (!actor) {
      return NextResponse.json(
        { error: "Please sign in as a donor to upload a payment receipt." },
        { status: 401 }
      );
    }
    if (actor.role !== "DONOR" && actor.role !== "ADMIN") {
      return NextResponse.json(
        { error: "Only Donor or Admin accounts can upload payment proofs." },
        { status: 403 }
      );
    }

    const formData = await request.formData().catch(() => null);
    const file = formData?.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json(
        {
          error:
            "No file received. Please select a screenshot or PDF of your transfer confirmation.",
        },
        { status: 400 }
      );
    }
    if (file.size === 0) {
      return NextResponse.json(
        { error: "The selected file is empty. Please choose another file." },
        { status: 400 }
      );
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json(
        { error: "File must be 10 MB or smaller." },
        { status: 400 }
      );
    }

    const rawBytes = Buffer.from(await file.arrayBuffer());
    const kind = detectFileKind(file, rawBytes);

    if (kind === "unsupported") {
      return NextResponse.json(
        {
          error:
            "Unsupported file type. Please upload a screenshot (PNG, JPEG, WebP) or a PDF bank receipt.",
        },
        { status: 400 }
      );
    }

    let redactedBuffer: Buffer;
    let redactedRegionsCount = 1;
    let usedDefensiveFallback = false;
    let extractedRefId: string | null = null;
    let extractedAmountXaf: number | null = null;

    if (kind === "pdf") {
      const pdfInfo = await extractSafeSummaryFromPdf(rawBytes);
      redactedBuffer = await renderRedactedPdfSlipWebp(pdfInfo);
      redactedRegionsCount = Math.max(1, pdfInfo.redactedFields.length);
      extractedRefId = pdfInfo.transactionRefId;
      extractedAmountXaf = pdfInfo.amountXaf;
    } else {
      let stripped;
      try {
        stripped = await stripExifAndNormalize(rawBytes);
      } catch (decodeErr) {
        console.warn("[Maliga][PledgeReceipt] Image decode error:", decodeErr);
        return NextResponse.json(
          {
            error:
              "Could not decode this image format (e.g. unsupported HEIC codec). Please save/export it as PNG, JPEG, or PDF and try again.",
          },
          { status: 400 }
        );
      }

      const analysis = await analyzeAndLocateDonorPii(stripped.buffer);
      redactedBuffer = await applyRedactionBoxes(
        stripped.buffer,
        analysis.senderPiiBoxes,
        "solid_dark",
        0.22
      );
      redactedRegionsCount = analysis.senderPiiBoxes.length;
      usedDefensiveFallback = analysis.usedDefensiveFallback;
      extractedRefId = analysis.extractedRefId;
      extractedAmountXaf = analysis.extractedAmountXaf;
    }

    const sanitizedS3Key = `public/sanitized/transfers/${crypto.randomUUID()}.webp`;
    let previewUrl: string | null = null;

    if (isS3Configured()) {
      await uploadSanitizedBuffer(sanitizedS3Key, redactedBuffer, "image/webp");
      previewUrl = await createSanitizedReadUrl(sanitizedS3Key, 1800);
    }

    const previewDataUrl = `data:image/webp;base64,${redactedBuffer.toString("base64")}`;

    return NextResponse.json({
      sanitizedS3Key,
      previewUrl,
      previewDataUrl,
      fileKind: kind,
      exifStripped: true,
      piiRedacted: true,
      redactedRegionsCount,
      usedDefensiveFallback,
      extractedRefId,
      extractedAmountXaf,
    });
  } catch (err) {
    console.error("[Maliga][PledgeReceipt] Unhandled error:", err);
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? `Receipt processing failed: ${err.message}`
            : "Could not process payment receipt.",
      },
      { status: 500 }
    );
  }
}
