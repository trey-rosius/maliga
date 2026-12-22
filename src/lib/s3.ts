import {
  S3Client,
  GetObjectCommand,
  PutObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { fromNodeProviderChain } from "@aws-sdk/credential-providers";

let _s3Client: S3Client | undefined;

export function isS3Configured(): boolean {
  return Boolean(process.env.BUCKET_NAME);
}

export function getBucketName(): string {
  const bucket = process.env.BUCKET_NAME;
  if (!bucket) {
    throw new Error(
      "BUCKET_NAME is not configured. Connect the Amplify Gen 3 S3 integration and run `aws amplifygen3 var download .env.local -e preview`."
    );
  }
  return bucket;
}

export function getS3Client(): S3Client {
  if (!_s3Client) {
    _s3Client = new S3Client({
      region: process.env.BUCKET_REGION || process.env.AWS_REGION || "us-east-1",
      credentials: fromNodeProviderChain(),
    });
  }
  return _s3Client;
}

const MIME_TO_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
};

const PRIVATE_RAW_KEY_RE =
  /^private\/raw\/[a-zA-Z0-9_-]{3,128}\/[a-zA-Z0-9._-]{3,64}$/;
const PUBLIC_SANITIZED_KEY_RE =
  /^public\/sanitized\/(?:[a-f0-9]{64}\.webp|[a-zA-Z0-9_-]{3,128}\/[a-zA-Z0-9._-]{3,64})$/;

export function assertPrivateRawKey(key: string): void {
  if (!PRIVATE_RAW_KEY_RE.test(key) || key.includes("..")) {
    throw new Error(`Invalid private S3 key scope: ${key}`);
  }
}

export function assertPublicSanitizedKey(key: string): void {
  if (!PUBLIC_SANITIZED_KEY_RE.test(key) || key.includes("..")) {
    throw new Error(`Invalid public sanitized S3 key scope: ${key}`);
  }
}

export function buildRawS3Key(
  submissionId: string,
  kind: "supply" | "receipt",
  contentType: string
): string {
  const ext = MIME_TO_EXT[contentType] ?? "jpg";
  const key = `private/raw/${submissionId}/${kind}.${ext}`;
  assertPrivateRawKey(key);
  return key;
}

export function buildSanitizedS3Key(
  submissionId: string,
  kind: "supply" | "receipt"
): string {
  const key = `public/sanitized/${submissionId}/${kind}.webp`;
  assertPublicSanitizedKey(key);
  return key;
}

/**
 * Content-addressed public sanitized S3 key: `public/sanitized/{sha256}.webp`.
 * Any out-of-band file swap in S3 immediately fails SHA-256 verification against
 * the signed hash stored inside `public.ledger_events`.
 */
export function buildContentAddressedSanitizedKey(sha256Hex: string): string {
  const clean = sha256Hex.trim().toLowerCase();
  const key = `public/sanitized/${clean}.webp`;
  assertPublicSanitizedKey(key);
  return key;
}

/**
 * Generates a short-lived PUT presigned URL strictly scoped to private/raw/{submissionId}/.
 */
export async function createRawUploadPresignedUrl(params: {
  key: string;
  contentType: string;
  expiresInSeconds?: number;
}): Promise<string> {
  assertPrivateRawKey(params.key);
  const command = new PutObjectCommand({
    Bucket: getBucketName(),
    Key: params.key,
    ContentType: params.contentType,
  });
  return getSignedUrl(getS3Client(), command, {
    expiresIn: params.expiresInSeconds ?? 300,
  });
}

/**
 * Generates a read URL strictly for public/sanitized/ assets.
 * Refuses any private/raw/ key to guarantee zero raw-image leakage.
 */
export async function createSanitizedReadUrl(
  key: string | null | undefined,
  expiresInSeconds = 900
): Promise<string | null> {
  if (!key || !isS3Configured()) return null;
  assertPublicSanitizedKey(key);
  const command = new GetObjectCommand({
    Bucket: getBucketName(),
    Key: key,
  });
  return getSignedUrl(getS3Client(), command, { expiresIn: expiresInSeconds });
}

/**
 * Generates a short-lived read URL for private/raw/ assets — ONLY call after verifying ADMIN role!
 */
export async function createAdminPrivateReadUrl(
  key: string | null | undefined,
  expiresInSeconds = 300
): Promise<string | null> {
  if (!key || !isS3Configured()) return null;
  assertPrivateRawKey(key);
  const command = new GetObjectCommand({
    Bucket: getBucketName(),
    Key: key,
  });
  return getSignedUrl(getS3Client(), command, { expiresIn: expiresInSeconds });
}

export async function downloadS3Buffer(key: string): Promise<Buffer> {
  assertPrivateRawKey(key);
  const res = await getS3Client().send(
    new GetObjectCommand({
      Bucket: getBucketName(),
      Key: key,
    })
  );
  if (!res.Body) {
    throw new Error(`Empty S3 object body for key: ${key}`);
  }
  const bytes = await res.Body.transformToByteArray();
  return Buffer.from(bytes);
}

export async function uploadSanitizedBuffer(
  key: string,
  body: Buffer,
  contentType = "image/webp"
): Promise<void> {
  assertPublicSanitizedKey(key);
  await getS3Client().send(
    new PutObjectCommand({
      Bucket: getBucketName(),
      Key: key,
      Body: body,
      ContentType: contentType,
      CacheControl: "public, max-age=31536000, immutable",
    })
  );
}
