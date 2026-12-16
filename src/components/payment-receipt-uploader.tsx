"use client";

import React, { useState } from "react";
import {
  CheckCircle2,
  EyeOff,
  Loader2,
  Trash2,
  UploadCloud,
} from "lucide-react";
import { useApp } from "@/components/providers";
import { getBrowserBackend } from "@/lib/amplify-browser";
import { compressFieldPhoto } from "@/lib/offline-queue";

export interface UploadedTransferReceipt {
  sanitizedS3Key: string;
  previewDataUrl: string;
  redactedRegionsCount: number;
  extractedRefId: string | null;
  extractedAmountXaf: number | null;
}

const MAX_PDF_BYTES = 4 * 1024 * 1024;

export function PaymentReceiptUploader({
  value,
  onChange,
  onExtracted,
}: {
  value: UploadedTransferReceipt | null;
  onChange: (next: UploadedTransferReceipt | null) => void;
  onExtracted?: (extracted: {
    refId: string | null;
    amountXaf: number | null;
  }) => void;
}) {
  const { lang } = useApp();
  const isFr = lang === "fr";
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  async function handleFileSelect(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    setUploadError(null);
    try {
      const lowerName = file.name.toLowerCase();
      const isPdf =
        file.type === "application/pdf" || lowerName.endsWith(".pdf");

      let uploadBlob: Blob = file;
      let uploadName = file.name;

      if (isPdf) {
        if (file.size > MAX_PDF_BYTES) {
          setUploadError(
            isFr
              ? "Le fichier PDF doit faire 4 Mo maximum."
              : "PDF receipts must be 4 MB or smaller."
          );
          return;
        }
      } else {
        // Compress & normalize screenshots client-side (handles large Retina PNGs & Safari HEICs)
        try {
          const compressed = await compressFieldPhoto(file);
          uploadBlob = compressed.blob;
          uploadName = file.name.replace(/\.[^.]+$/, "") + ".jpg";
        } catch {
          // If canvas cannot decode (e.g. non-Safari HEIC), send original if <= 4MB
          if (file.size > MAX_PDF_BYTES) {
            setUploadError(
              isFr
                ? "Image trop lourde ou format HEIC non décodable — exportez en PNG, JPEG ou PDF."
                : "Image is too large or unsupported HEIC — please export as PNG, JPEG, or PDF."
            );
            return;
          }
        }
      }

      let authHeaders: Record<string, string> = {};
      try {
        const { data } = await getBrowserBackend().auth.getSession();
        const token = data?.session?.access_token;
        if (token) authHeaders = { authorization: `Bearer ${token}` };
      } catch {
        // Fall back to HTTP-only Better Auth session cookies
      }

      const form = new FormData();
      form.append("file", uploadBlob, uploadName);

      const res = await fetch("/api/pledges/receipt", {
        method: "POST",
        headers: authHeaders,
        credentials: "include",
        body: form,
      });

      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        sanitizedS3Key?: string;
        previewDataUrl?: string;
        redactedRegionsCount?: number;
        extractedRefId?: string | null;
        extractedAmountXaf?: number | null;
      };

      if (!res.ok || !body.sanitizedS3Key || !body.previewDataUrl) {
        setUploadError(
          body.error ||
            (res.status === 413
              ? isFr
                ? "Fichier trop volumineux pour l'envoi (max 4 Mo)."
                : "File too large to upload (max 4 MB)."
              : isFr
                ? `Impossible de traiter ce justificatif (HTTP ${res.status}).`
                : `Could not process payment receipt (HTTP ${res.status}).`)
        );
        return;
      }

      onChange({
        sanitizedS3Key: body.sanitizedS3Key,
        previewDataUrl: body.previewDataUrl,
        redactedRegionsCount: body.redactedRegionsCount ?? 1,
        extractedRefId: body.extractedRefId ?? null,
        extractedAmountXaf: body.extractedAmountXaf ?? null,
      });

      onExtracted?.({
        refId: body.extractedRefId ?? null,
        amountXaf: body.extractedAmountXaf ?? null,
      });
    } catch {
      setUploadError(
        isFr
          ? "Erreur réseau lors du masquage des données personnelles."
          : "Network error while redacting receipt."
      );
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="space-y-2 rounded-xl border border-dashed border-forest-900/30 bg-surface-sub p-3.5 dark:border-amber-500/30 dark:bg-dark-canvas">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="flex items-center gap-1.5 text-xs font-bold text-ink-900 dark:text-white">
            <EyeOff className="h-3.5 w-3.5 text-tangerine" />
            {isFr
              ? "Capture MoMo / Reçu bancaire ou PDF (Recommandé)"
              : "Upload MoMo Screenshot or Bank PDF Slip (Recommended)"}
          </p>
          <p className="mt-0.5 text-[11px] leading-snug text-ink-500 dark:text-zinc-400">
            {isFr
              ? "Votre nom, téléphone, compte bancaire et solde sont effacés automatiquement avant l'enregistrement. L'original n'est jamais stocké."
              : "Your name, phone number, bank account & balance are automatically scrubbed before saving. The unredacted original is never stored."}
          </p>
        </div>
        {value && (
          <button
            type="button"
            onClick={() => onChange(null)}
            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-1 text-[10px] font-bold text-rose-700 hover:bg-rose-100 cursor-pointer"
          >
            <Trash2 className="h-3 w-3" />
            {isFr ? "Retirer" : "Remove"}
          </button>
        )}
      </div>

      {value ? (
        <div className="space-y-2">
          <div className="overflow-hidden rounded-lg border border-emerald-300 bg-surface dark:border-emerald-900 dark:bg-dark-surface">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={value.previewDataUrl}
              alt="Auto-redacted transfer confirmation preview"
              className="max-h-44 w-full object-contain"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-status-verified">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            <span>
              {isFr
                ? `Données personnelles effacées (${value.redactedRegionsCount} zone(s) masquée(s) · EXIF supprimé)`
                : `Personal details scrubbed (${value.redactedRegionsCount} field(s) redacted · original discarded)`}
            </span>
          </div>
        </div>
      ) : (
        <label className="flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-border bg-surface px-4 py-3.5 text-center transition hover:border-forest-900/40 dark:border-dark-border dark:bg-dark-surface">
          {uploading ? (
            <>
              <Loader2 className="h-5 w-5 animate-spin text-tangerine" />
              <span className="text-xs font-bold text-ink-900 dark:text-white">
                {isFr
                  ? "Masquage IA de vos informations personnelles…"
                  : "Scrubbing your name & phone number with AI…"}
              </span>
            </>
          ) : (
            <>
              <UploadCloud className="h-5 w-5 text-forest-900 dark:text-sunburst" />
              <span className="text-xs font-bold text-ink-900 dark:text-white">
                {isFr
                  ? "Choisir une capture MoMo, Orange Money ou reçu PDF"
                  : "Choose MTN MoMo, Orange Money screenshot, or bank PDF"}
              </span>
              <span className="text-[10px] text-ink-500">
                PNG, JPEG, WebP, PDF · auto-compressed
              </span>
            </>
          )}
          <input
            type="file"
            accept="image/*,application/pdf,.pdf,.png,.jpg,.jpeg,.webp"
            disabled={uploading}
            onChange={(e) => {
              void handleFileSelect(e.target.files?.[0]);
              e.target.value = "";
            }}
            className="sr-only"
          />
        </label>
      )}

      {uploadError && (
        <p className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">
          {uploadError}
        </p>
      )}
    </div>
  );
}
