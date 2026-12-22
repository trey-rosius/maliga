import {
  BedrockRuntimeClient,
  ConverseCommand,
  InvokeModelCommand,
} from "@aws-sdk/client-bedrock-runtime";
import { fromNodeProviderChain } from "@aws-sdk/credential-providers";
import {
  BedrockVisionAuditSchema,
  type BedrockVisionAudit,
} from "@/lib/schemas";
import {
  normalizePolicyPack,
  POLICY_PACKS,
  type PolicyPack,
} from "@/lib/policy-packs";
import { convertToEmbeddingJpeg } from "@/lib/image-sanitization";

let _bedrockClient: BedrockRuntimeClient | undefined;

export function getBedrockRegion(): string {
  return process.env.BEDROCK_REGION || process.env.AWS_REGION || "us-east-1";
}

export function getVisionModelId(): string {
  return (
    process.env.BEDROCK_VISION_MODEL_ID ||
    process.env.BEDROCK_MODEL_ID ||
    "us.amazon.nova-pro-v1:0"
  );
}

export function getEmbedModelId(): string {
  return process.env.BEDROCK_EMBED_MODEL_ID || "amazon.titan-embed-image-v1";
}

export function getBedrockClient(): BedrockRuntimeClient {
  if (!_bedrockClient) {
    _bedrockClient = new BedrockRuntimeClient({
      region: getBedrockRegion(),
      credentials: fromNodeProviderChain(),
    });
  }
  return _bedrockClient;
}

/**
 * Formats a float embedding array as a pgvector literal string `[0.123,-0.456,...]`.
 */
export function formatPgVector(embedding: number[]): string {
  return `[${embedding.map((n) => (Number.isFinite(n) ? Number(n.toFixed(6)) : 0)).join(",")}]`;
}

/**
 * Gate 2: Generates a 1024-dimensional multimodal image embedding via Amazon Bedrock.
 * Supports `amazon.titan-embed-image-v1` (default) and `amazon.nova-2-multimodal-embeddings-v1:0`.
 */
export async function generateImageEmbedding(
  exifStrippedImage: Buffer
): Promise<number[]> {
  const modelId = getEmbedModelId();
  const jpegBuffer = await convertToEmbeddingJpeg(exifStrippedImage);
  const base64Image = jpegBuffer.toString("base64");

  const payload = modelId.includes("nova")
    ? {
        taskType: "SINGLE_EMBEDDING",
        singleEmbeddingParams: {
          embeddingPurpose: "GENERIC_INDEX",
          embeddingDimension: 1024,
          image: {
            format: "jpeg",
            source: { bytes: base64Image },
          },
        },
      }
    : {
        inputImage: base64Image,
        embeddingConfig: {
          outputEmbeddingLength: 1024,
        },
      };

  const response = await getBedrockClient().send(
    new InvokeModelCommand({
      modelId,
      contentType: "application/json",
      accept: "application/json",
      body: Buffer.from(JSON.stringify(payload)),
    })
  );

  const decoded = JSON.parse(
    new TextDecoder().decode(response.body)
  ) as {
    embedding?: number[];
    embeddings?: Array<{ embedding?: number[] }>;
  };

  const vector =
    decoded.embedding ?? decoded.embeddings?.[0]?.embedding ?? null;

  if (!Array.isArray(vector) || vector.length !== 1024) {
    throw new Error(
      `Bedrock embedding model ${modelId} returned unexpected vector length: ${vector?.length ?? 0}`
    );
  }

  return vector;
}

export type VisionAuditParseResult =
  | { ok: true; data: BedrockVisionAudit }
  | { ok: false; errorCode: string; errorMessage: string };

/**
 * Extracts and strictly validates JSON returned by Bedrock Vision via Zod.
 * Pure function — unit-tested directly for malformed / partial JSON resilience.
 */
export function parseBedrockAuditJson(rawText: string): VisionAuditParseResult {
  const trimmed = rawText.trim();
  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fencedMatch ? fencedMatch[1].trim() : trimmed;

  const firstBrace = candidate.indexOf("{");
  const lastBrace = candidate.lastIndexOf("}");
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    return {
      ok: false,
      errorCode: "MALFORMED_JSON_NO_OBJECT",
      errorMessage: "Bedrock vision output did not contain a JSON object.",
    };
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
  } catch (err) {
    return {
      ok: false,
      errorCode: "INVALID_JSON_SYNTAX",
      errorMessage:
        err instanceof Error ? err.message : "Failed to parse JSON syntax.",
    };
  }

  const validated = BedrockVisionAuditSchema.safeParse(parsedJson);
  if (!validated.success) {
    return {
      ok: false,
      errorCode: "ZOD_VALIDATION_FAILED",
      errorMessage: validated.error.issues
        .map((i) => `${i.path.join(".")}: ${i.message}`)
        .join("; "),
    };
  }

  return { ok: true, data: validated.data };
}

const AUDIT_SYSTEM_PROMPT = `You are Maliga's automated non-custodial philanthropic audit and child-safeguarding vision engine.
You receive TWO images:
- Image 1: Supply delivery photo taken at a grassroots organization (orphanage, community kitchen, or school program).
- Image 2: Local market receipt (printed or handwritten, often in French/English, currency XAF).

STRICT CHILD SAFEGUARDING RULES:
1. Inspect Image 1 carefully for ANY human faces (full, partial, background, or reflected).
2. Set "faces_detected": true if ANY human face is visible.
3. Set "minors_suspected": true if ANY child or minor (under ~18 years old) appears anywhere in Image 1 — even partially or in the background. When in doubt about age, err on the side of safety and set "minors_suspected": true.
4. Provide tight normalized [0..1] bounding boxes in "face_boxes" for EVERY visible human face in Image 1: { "x": left, "y": top, "w": width, "h": height }.
5. Inspect Image 2 (the receipt) for personally identifiable information (phone numbers, Mobile Money numbers, bank account numbers, personal IDs, personal names/signatures) and list their normalized [0..1] bounding boxes in "pii_boxes_on_receipt".

RECEIPT EXTRACTION, UNIT NORMALIZATION & CROSS-MODAL SUPPLY MATCHING:
- Extract vendor_name, receipt_date (YYYY-MM-DD if visible else null), currency (default "XAF"), line_items, grand_total_xaf, is_handwritten, and legibility_score (0.0 to 1.0).
- Map each line item to one of these canonical pack keys when applicable ("matched_commodity_key"):
  rice_50kg, cooking_oil_5l, milk_tin_400g, sugar_1kg, spaghetti_carton, beans_50kg, soap_carton, tomato_paste_tray, maize_flour_25kg, school_kit_unit.
- ALSO normalize messy local receipt descriptions (e.g. "1 sac riz 50kg", "demi-sac", "bidon huile 20L", "carton savon") into standard-unit fields:
  - "commodity_key": one of "rice", "cooking_oil", "beans", "sugar", "laundry_soap" (or null if other)
  - "normalized_qty": total quantity in standard units (e.g. 2 bags x 50kg = 100; 1 bidon x 20L = 20; 1 carton soap = 24 bars)
  - "standard_unit": "kg", "L", "bar", or "unit"
  - "normalized_unit_price_xaf": total_xaf / normalized_qty
- List visible goods in Image 1 in "supply_items_visible".
- Compute "visual_match_score" (0.0 to 1.0), discrete "visual_match_confidence" ("HIGH" | "MEDIUM" | "LOW_MISMATCH"), and a concise 1-sentence "visual_match_justification" comparing receipt items against Image 1.
- Write concise, neutral 1-2 sentence audit reasoning in BOTH English ("reasoning_en") and French ("reasoning_fr").

Respond with ONLY a valid JSON object matching this exact schema (no prose outside JSON):
{
  "faces_detected": boolean,
  "minors_suspected": boolean,
  "face_boxes": [{"x": 0.1, "y": 0.1, "w": 0.2, "h": 0.2}],
  "pii_boxes_on_receipt": [{"x": 0.1, "y": 0.8, "w": 0.4, "h": 0.08, "label": "phone"}],
  "receipt_data": {
    "vendor_name": "string",
    "receipt_date": "YYYY-MM-DD or null",
    "currency": "XAF",
    "line_items": [
      {
        "raw_text": "string",
        "matched_commodity_key": "string or null",
        "commodity_key": "rice | cooking_oil | beans | sugar | laundry_soap | null",
        "normalized_qty": 50,
        "standard_unit": "kg | L | bar | unit | null",
        "normalized_unit_price_xaf": 500,
        "quantity": 1,
        "unit_price_xaf": 25000,
        "total_xaf": 25000
      }
    ],
    "grand_total_xaf": 25000,
    "is_handwritten": false,
    "legibility_score": 0.9
  },
  "supply_items_visible": ["4x 50kg rice bags"],
  "visual_match_score": 0.92,
  "visual_match_confidence": "HIGH",
  "visual_match_justification": "Four 50kg parboiled rice sacks visible in the delivery photo match the itemized receipt.",
  "reasoning_en": "string",
  "reasoning_fr": "string"
}`;

/**
 * Gate 3: Invokes Amazon Bedrock Converse API with both EXIF-stripped images
 * and validates the structured audit/safeguarding response with Zod.
 * Never throws on model/parsing issues — returns `{ ok: false }` so the pipeline
 * safely routes the submission to `NEEDS_REVIEW`.
 */
export async function analyzeDeliveryWithBedrock(params: {
  supplyWebp: Buffer;
  receiptWebp: Buffer;
  expectedItems: unknown;
  region: string;
  policyPack?: PolicyPack;
}): Promise<VisionAuditParseResult> {
  const modelId = getVisionModelId();
  const pack = POLICY_PACKS[normalizePolicyPack(params.policyPack)];

  try {
    const response = await getBedrockClient().send(
      new ConverseCommand({
        modelId,
        system: [{ text: `${AUDIT_SYSTEM_PROMPT}\n\n${pack.visionPromptGuidance}` }],
        inferenceConfig: {
          temperature: 0.1,
          maxTokens: 1600,
        },
        messages: [
          {
            role: "user",
            content: [
              {
                text: `Policy Pack: ${pack.id}\nRegion: ${params.region}\nExpected Items / Scope: ${JSON.stringify(params.expectedItems)}\nAnalyze Image 1 (Evidence Photo) and Image 2 (Receipt/Invoice) and return strict JSON.`,
              },
              {
                image: {
                  format: "webp",
                  source: { bytes: new Uint8Array(params.supplyWebp) },
                },
              },
              {
                image: {
                  format: "webp",
                  source: { bytes: new Uint8Array(params.receiptWebp) },
                },
              },
            ],
          },
        ],
      })
    );

    const textBlocks =
      response.output?.message?.content
        ?.map((block) => ("text" in block && typeof block.text === "string" ? block.text : ""))
        .join("\n") ?? "";

    const parsed = parseBedrockAuditJson(textBlocks);
    if (!parsed.ok) {
      console.error("[Maliga][Bedrock] Vision JSON validation failed", {
        modelId,
        errorCode: parsed.errorCode,
        errorMessage: parsed.errorMessage,
      });
    }
    return parsed;
  } catch (err) {
    const errorCode =
      err instanceof Error && err.name ? err.name : "BEDROCK_INVOKE_ERROR";
    const errorMessage =
      err instanceof Error ? err.message : "Unknown Bedrock invocation error";
    console.error("[Maliga][Bedrock] Converse API error", {
      modelId,
      region: getBedrockRegion(),
      errorCode,
      errorMessage,
    });
    return {
      ok: false,
      errorCode,
      errorMessage,
    };
  }
}
