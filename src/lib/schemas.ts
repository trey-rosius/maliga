import { z } from "zod";

export const ALLOWED_IMAGE_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
] as const;

export const BoundingBoxSchema = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  w: z.number().min(0.005).max(1),
  h: z.number().min(0.005).max(1),
  label: z.string().max(64).optional(),
});

export type BoundingBox = z.infer<typeof BoundingBoxSchema>;

export const ReceiptLineItemSchema = z.object({
  raw_text: z.string().min(1).max(200),
  matched_commodity_key: z.string().max(80).nullable().optional(),
  commodity_key: z.string().max(80).nullable().optional(),
  normalized_qty: z.number().positive().nullable().optional(),
  standard_unit: z.enum(["kg", "L", "bar", "unit"]).nullable().optional(),
  normalized_unit_price_xaf: z.number().nonnegative().nullable().optional(),
  quantity: z.number().positive(),
  unit_price_xaf: z.number().nonnegative(),
  total_xaf: z.number().nonnegative(),
});

export type ReceiptLineItem = z.infer<typeof ReceiptLineItemSchema>;

export const ExtractedReceiptSchema = z.object({
  vendor_name: z.string().min(1).max(200).default("Unknown Local Vendor"),
  receipt_date: z.string().max(40).nullable().optional(),
  currency: z.string().max(10).default("XAF"),
  line_items: z.array(ReceiptLineItemSchema).default([]),
  grand_total_xaf: z.number().nonnegative().default(0),
  is_handwritten: z.boolean().default(false),
  legibility_score: z.number().min(0).max(1).default(0),
});

export type ExtractedReceipt = z.infer<typeof ExtractedReceiptSchema>;

export const BedrockVisionAuditSchema = z.object({
  faces_detected: z.boolean(),
  minors_suspected: z.boolean(),
  face_boxes: z.array(BoundingBoxSchema).default([]),
  pii_boxes_on_receipt: z.array(BoundingBoxSchema).default([]),
  receipt_data: ExtractedReceiptSchema,
  supply_items_visible: z.array(z.string().max(120)).default([]),
  visual_match_score: z.number().min(0).max(1),
  visual_match_confidence: z
    .enum(["HIGH", "MEDIUM", "LOW_MISMATCH"])
    .optional(),
  visual_match_justification: z.string().max(400).optional(),
  reasoning_en: z.string().min(1).max(1200),
  reasoning_fr: z.string().min(1).max(1200),
});

export type BedrockVisionAudit = z.infer<typeof BedrockVisionAuditSchema>;

export const PriceVarianceFlagSchema = z.object({
  commodity_key: z.string(),
  raw_text: z.string(),
  observed_unit_price_xaf: z.number(),
  benchmark_min_xaf: z.number(),
  benchmark_max_xaf: z.number(),
  reason: z.enum(["ABOVE_MARKET_25PCT", "BELOW_MARKET_50PCT"]),
  variance_pct: z.number(),
  standard_unit: z.string().optional(),
  region: z.string().optional(),
  notice_en: z.string().optional(),
  notice_fr: z.string().optional(),
});

export type PriceVarianceFlag = z.infer<typeof PriceVarianceFlagSchema>;

export const PresignUploadRequestSchema = z.object({
  needRequestId: z.string().uuid(),
  supplyContentType: z.enum(ALLOWED_IMAGE_MIME_TYPES),
  receiptContentType: z.enum(ALLOWED_IMAGE_MIME_TYPES),
});

const PRIVATE_RAW_KEY_RE =
  /^private\/raw\/[a-zA-Z0-9_-]{3,128}\/[a-zA-Z0-9._-]{3,64}$/;

export const VerifyProofRequestSchema = z.object({
  submissionId: z.string().uuid().optional(),
  needRequestId: z.string().uuid(),
  rawSupplyS3Key: z
    .string()
    .min(12)
    .max(512)
    .refine(
      (k) => PRIVATE_RAW_KEY_RE.test(k) && !k.includes(".."),
      "rawSupplyS3Key must be strictly scoped under private/raw/{submissionId}/{filename}"
    ),
  rawReceiptS3Key: z
    .string()
    .min(12)
    .max(512)
    .refine(
      (k) => PRIVATE_RAW_KEY_RE.test(k) && !k.includes(".."),
      "rawReceiptS3Key must be strictly scoped under private/raw/{submissionId}/{filename}"
    ),
  isDemo: z.boolean().optional().default(false),
});

export const AdminReviewRequestSchema = z.object({
  proofId: z.string().uuid(),
  decision: z.enum(["APPROVE", "REJECT", "REQUEST_REUPLOAD"]),
  reviewedNotes: z.string().min(3).max(1000),
  allowSanitizedSupplyPublish: z.boolean().optional().default(false),
});

export type AuditStatus = "PENDING" | "VERIFIED" | "NEEDS_REVIEW" | "FLAGGED";
export type SafeguardingStatus =
  | "PENDING"
  | "CLEAN"
  | "REDACTED_FACES"
  | "QUARANTINED_MINORS";
export type UserRole = "ADMIN" | "ORG_STAFF" | "DONOR";
