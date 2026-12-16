"use client";

export interface OfflineProofSubmission {
  id: string;
  needRequestId: string;
  needTitle: string;
  supplyBlob: Blob;
  supplyType: string;
  supplyName: string;
  receiptBlob: Blob;
  receiptType: string;
  receiptName: string;
  queuedAt: string;
  attempts: number;
  lastError: string | null;
}

const DB_NAME = "maliga_offline_queue_v1";
const STORE_NAME = "pending_submissions";

function openQueueDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function enqueueOfflineSubmission(
  item: OfflineProofSubmission
): Promise<void> {
  const db = await openQueueDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function listOfflineSubmissions(): Promise<
  OfflineProofSubmission[]
> {
  if (typeof indexedDB === "undefined") return [];
  const db = await openQueueDb();
  const items = await new Promise<OfflineProofSubmission[]>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () =>
      resolve((req.result as OfflineProofSubmission[]) ?? []);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return items.sort((a, b) => b.queuedAt.localeCompare(a.queuedAt));
}

export async function removeOfflineSubmission(id: string): Promise<void> {
  const db = await openQueueDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

/**
 * Compresses mobile camera photos client-side before upload or IndexedDB storage
 * so low-bandwidth 3G connections upload reliably in <200-400 KB.
 */
export async function compressFieldPhoto(file: File): Promise<{
  blob: Blob;
  contentType: "image/jpeg";
}> {
  if (typeof window === "undefined") {
    return { blob: file, contentType: "image/jpeg" };
  }

  const bitmap = await createImageBitmap(file);
  const maxDim = 1600;
  const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    bitmap.close();
    return { blob: file, contentType: "image/jpeg" };
  }
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Canvas compression failed"))),
      "image/jpeg",
      0.82
    );
  });

  return { blob, contentType: "image/jpeg" };
}
