"use client";

import React, {
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Camera,
  CheckCircle2,
  CloudOff,
  Plus,
  ReceiptText,
  RefreshCw,
  ShieldAlert,
  UploadCloud,
  Wifi,
  WifiOff,
  ArrowUpRight,
  Clock,
  ClipboardPlus,
  Pencil,
  Trash2,
  X,
  Landmark,
  ImagePlus,
  UserCircle2,
  AlertTriangle,
  FileText,
  ShieldCheck,
  Lock,
  Loader2,
} from "lucide-react";
import { StatusPill } from "@/components/app-shell";
import { PolicyPackBadge } from "@/components/trust-badges";
import { LoadingBanner } from "@/components/loading-ui";
import { useApp } from "@/components/providers";
import { getBrowserBackend } from "@/lib/amplify-browser";
import {
  getCached,
  invalidateCache,
  isCacheFresh,
  setCached,
} from "@/lib/client-cache";
import {
  compressFieldPhoto,
  enqueueOfflineSubmission,
  listOfflineSubmissions,
  removeOfflineSubmission,
  type OfflineProofSubmission,
} from "@/lib/offline-queue";
import { formatXaf } from "@/lib/i18n";
import {
  NEED_CATEGORIES,
  formatNeedCategory,
  isFoodNeedCategory,
  suggestsAreaPhoto,
  type NeedCategory,
} from "@/lib/need-categories";
import type { OrgDashboardPayload } from "@/lib/org-dashboard-data";

interface ExpectedItem {
  item: string;
  qty: number;
}

const COMMODITY_PRESETS = [
  { key: "rice_50kg", labelEn: "50kg Rice Bag", labelFr: "Sac de riz 50 kg" },
  { key: "cooking_oil_5l", labelEn: "5L Cooking Oil", labelFr: "Huile végétale 5 L" },
  { key: "milk_tin_400g", labelEn: "400g Powdered Milk", labelFr: "Lait en poudre 400 g" },
  { key: "sugar_1kg", labelEn: "1kg Sugar", labelFr: "Sucre 1 kg" },
  { key: "spaghetti_carton", labelEn: "Spaghetti Carton", labelFr: "Carton spaghetti" },
  { key: "beans_50kg", labelEn: "50kg Red Beans", labelFr: "Sac haricots 50 kg" },
  { key: "soap_carton", labelEn: "Soap Carton", labelFr: "Carton de savon" },
  { key: "tomato_paste_tray", labelEn: "Tomato Paste Tray", labelFr: "Plateau tomate" },
  { key: "maize_flour_25kg", labelEn: "25kg Maize Flour", labelFr: "Farine maïs 25 kg" },
  { key: "school_kit_unit", labelEn: "School Supply Kit", labelFr: "Kit scolaire" },
] as const;

interface OrgNeed {
  id: string;
  title_en: string;
  title_fr: string;
  category: NeedCategory;
  expected_items: ExpectedItem[] | null;
  target_amount_xaf: number;
  estimated_meals: number | null;
  notes?: string | null;
  evidence_photo_s3_key?: string | null;
  evidencePhotoUrl?: string | null;
  status: string;
  organizations?: { name: string; region_public: string } | null;
}

interface OrgProof {
  id: string;
  need_request_id: string;
  audit_status: "PENDING" | "VERIFIED" | "NEEDS_REVIEW" | "FLAGGED";
  safeguarding_status:
    | "PENDING"
    | "CLEAN"
    | "REDACTED_FACES"
    | "QUARANTINED_MINORS";
  visual_match_score: number | null;
  certificate_hash: string | null;
  ai_reasoning_en: string | null;
  ai_reasoning_fr: string | null;
  reviewed_notes: string | null;
  created_at: string;
  need_requests?: { title_en: string; title_fr: string } | null;
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  try {
    const { data } = await getBrowserBackend().auth.getSession();
    const token = data?.session?.access_token;
    return token ? { authorization: `Bearer ${token}` } : {};
  } catch {
    // Fall back cleanly to HTTP-only Better Auth session cookies
    return {};
  }
}

function subscribeOnline(callback: () => void) {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
}

type OrgTab = "profile" | "capture" | "need" | "payout";

function OrgTabSync({ onTab }: { onTab: (tab: OrgTab) => void }) {
  const searchParams = useSearchParams();
  const tabParam = searchParams.get("tab");

  useEffect(() => {
    if (
      tabParam === "profile" ||
      tabParam === "capture" ||
      tabParam === "need" ||
      tabParam === "payout"
    ) {
      onTab(tabParam);
    }
  }, [tabParam, onTab]);

  return null;
}

export default function OrgWorkspaceClient({
  initialDashboard = null,
}: {
  initialDashboard?: OrgDashboardPayload | null;
}) {
  const router = useRouter();
  const { lang, t, actor, authLoading, refreshAuth } = useApp();
  const online = useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true
  );
  interface OrgDashboardCache {
    orgName: string | null;
    orgSlug: string | null;
    orgVettingStatus: "PENDING" | "VERIFIED" | "SUSPENDED" | null;
    hasLegalDoc: boolean;
    needs: OrgNeed[];
    proofs: OrgProof[];
    profileForm?: {
      name: string;
      orgType:
        | "CHILDRENS_HOME"
        | "COMMUNITY_KITCHEN"
        | "LOCAL_NGO"
        | "SCHOOL_PROGRAM";
      regionPublic: string;
      beneficiaryCount: string;
      directorName: string;
      directorPhone: string;
      directorEmail: string;
      exactAddress: string;
      legalDocType:
        | "MINAS_ACCORD"
        | "ARRETE"
        | "ASSOCIATION_DECLARATION"
        | "OTHER";
      legalRegistrationNumber: string;
    };
    payoutForm?: {
      momoProvider: "MTN_MOMO" | "ORANGE_MONEY" | "BOTH" | "OTHER";
      momoNumber: string;
      momoAccountName: string;
      bankName: string;
      bankAccountHolder: string;
      bankAccountNumber: string;
      bankSwiftCode: string;
      paymentInstructions: string;
    };
  }
  const orgCacheKey = `org:dashboard:${actor?.userId ?? "none"}`;
  const initialOrgCache = getCached<OrgDashboardCache>(orgCacheKey);

  const ssrProfileForm = initialDashboard?.organization
    ? {
        name: initialDashboard.organization.name ?? "",
        orgType: (initialDashboard.organization.org_type as
          | "CHILDRENS_HOME"
          | "COMMUNITY_KITCHEN"
          | "LOCAL_NGO"
          | "SCHOOL_PROGRAM") ?? "CHILDRENS_HOME",
        regionPublic: initialDashboard.organization.region_public ?? "",
        beneficiaryCount:
          initialDashboard.organization.beneficiary_count != null
            ? String(initialDashboard.organization.beneficiary_count)
            : "",
        directorName:
          initialDashboard.privateContact?.director_name_private ?? "",
        directorPhone:
          initialDashboard.privateContact?.director_phone_private ?? "",
        directorEmail:
          initialDashboard.privateContact?.director_email_private ?? "",
        exactAddress:
          initialDashboard.privateContact?.street_address_private ?? "",
        legalDocType: (initialDashboard.privateContact?.legal_doc_type as
          | "MINAS_ACCORD"
          | "ARRETE"
          | "ASSOCIATION_DECLARATION"
          | "OTHER") ?? "MINAS_ACCORD",
        legalRegistrationNumber:
          initialDashboard.privateContact?.legal_registration_number ?? "",
      }
    : undefined;

  const ssrPayoutForm = initialDashboard?.payoutRails
    ? {
        momoProvider:
          initialDashboard.payoutRails.momo_provider ?? ("MTN_MOMO" as const),
        momoNumber: initialDashboard.payoutRails.momo_number ?? "",
        momoAccountName: initialDashboard.payoutRails.momo_account_name ?? "",
        bankName: initialDashboard.payoutRails.bank_name ?? "",
        bankAccountHolder:
          initialDashboard.payoutRails.bank_account_holder ?? "",
        bankAccountNumber:
          initialDashboard.payoutRails.bank_account_number ?? "",
        bankSwiftCode: initialDashboard.payoutRails.bank_swift_code ?? "",
        paymentInstructions:
          initialDashboard.payoutRails.payment_instructions ?? "",
      }
    : undefined;

  const ssrNeeds = (initialDashboard?.needs ?? []) as OrgNeed[];
  const ssrProofs = (initialDashboard?.proofs ?? []) as OrgProof[];

  const [orgName, setOrgName] = useState<string | null>(
    () =>
      initialDashboard?.organization?.name ??
      initialOrgCache?.orgName ??
      actor?.organizationName ??
      null
  );
  const [orgSlug, setOrgSlug] = useState<string | null>(
    () =>
      initialDashboard?.organization?.slug ??
      initialOrgCache?.orgSlug ??
      actor?.organizationSlug ??
      null
  );
  const [orgVettingStatus, setOrgVettingStatus] = useState<
    "PENDING" | "VERIFIED" | "SUSPENDED" | null
  >(
    () =>
      initialDashboard?.organization?.vetting_status ??
      initialOrgCache?.orgVettingStatus ??
      actor?.organizationVettingStatus ??
      null
  );
  const [hasLegalDoc, setHasLegalDoc] = useState<boolean>(
    () =>
      Boolean(
        initialDashboard?.privateContact?.legal_doc_s3_key ||
          initialDashboard?.privateContact?.legal_registration_number
      ) ||
      (initialOrgCache?.hasLegalDoc ?? false)
  );
  const [activeTab, setActiveTab] = useState<OrgTab>(() =>
    (initialDashboard?.organization?.vetting_status ??
      actor?.organizationVettingStatus) === "PENDING"
      ? "profile"
      : "capture"
  );
  const selectTab = useCallback(
    (next: OrgTab) => {
      setActiveTab(next);
      router.replace(`/org?tab=${next}`, { scroll: false });
    },
    [router]
  );
  const [profileForm, setProfileForm] = useState(
    () =>
      ssrProfileForm ??
      initialOrgCache?.profileForm ?? {
        name: "",
        orgType: "CHILDRENS_HOME" as
          | "CHILDRENS_HOME"
          | "COMMUNITY_KITCHEN"
          | "LOCAL_NGO"
          | "SCHOOL_PROGRAM",
        regionPublic: "",
        beneficiaryCount: "",
        directorName: "",
        directorPhone: "",
        directorEmail: "",
        exactAddress: "",
        legalDocType: "MINAS_ACCORD" as
          | "MINAS_ACCORD"
          | "ARRETE"
          | "ASSOCIATION_DECLARATION"
          | "OTHER",
        legalRegistrationNumber: "",
      }
  );
  const [legalDocFile, setLegalDocFile] = useState<File | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);
  const [payoutForm, setPayoutForm] = useState(
    () =>
      ssrPayoutForm ??
      initialOrgCache?.payoutForm ?? {
        momoProvider: "MTN_MOMO" as "MTN_MOMO" | "ORANGE_MONEY" | "BOTH" | "OTHER",
        momoNumber: "",
        momoAccountName: "",
        bankName: "",
        bankAccountHolder: "",
        bankAccountNumber: "",
        bankSwiftCode: "",
        paymentInstructions: "",
      }
  );
  const [savingPayout, setSavingPayout] = useState(false);
  const [needs, setNeeds] = useState<OrgNeed[]>(() =>
    ssrNeeds.length > 0 ? ssrNeeds : (initialOrgCache?.needs ?? [])
  );
  const [proofs, setProofs] = useState<OrgProof[]>(() =>
    ssrProofs.length > 0 ? ssrProofs : (initialOrgCache?.proofs ?? [])
  );
  const [queued, setQueued] = useState<OfflineProofSubmission[]>([]);
  const [selectedNeedId, setSelectedNeedId] = useState(
    () => ssrNeeds[0]?.id ?? initialOrgCache?.needs?.[0]?.id ?? ""
  );
  const [supplyFile, setSupplyFile] = useState<File | null>(null);
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [editingNeedId, setEditingNeedId] = useState<string | null>(null);
  const [needForm, setNeedForm] = useState({
    titleEn: "",
    titleFr: "",
    category: "FOOD_SUPPLIES" as NeedCategory,
    targetAmountXaf: "150000",
    estimatedMeals: "1000",
    notes: "",
    evidencePhotoS3Key: null as string | null,
    evidencePhotoPreviewUrl: null as string | null,
    expectedItems: [
      { item: "rice_50kg", qty: 4 },
      { item: "cooking_oil_5l", qty: 4 },
    ] as ExpectedItem[],
  });
  const [uploadingAreaPhoto, setUploadingAreaPhoto] = useState(false);
  const [newItemKey, setNewItemKey] = useState("rice_50kg");
  const [newItemQty, setNewItemQty] = useState("2");
  const [postingNeed, setPostingNeed] = useState(false);
  const [dashboardLoading, setDashboardLoading] = useState(
    () => !initialDashboard && !initialOrgCache
  );
  const [feedback, setFeedback] = useState<{
    type: "success" | "offline" | "error";
    message: string;
  } | null>(null);

  const formRef = useRef<HTMLFormElement>(null);

  const loadDashboard = useCallback(
    async (force = false) => {
      if (!actor || (actor.role !== "ORG_STAFF" && actor.role !== "ADMIN")) {
        setDashboardLoading(false);
        return;
      }
      const cached = getCached<OrgDashboardCache>(orgCacheKey);
      if (cached && !force) {
        setOrgName(cached.orgName);
        setOrgSlug(cached.orgSlug);
        setOrgVettingStatus(cached.orgVettingStatus);
        setHasLegalDoc(cached.hasLegalDoc);
        if (cached.profileForm) setProfileForm(cached.profileForm);
        if (cached.payoutForm) setPayoutForm(cached.payoutForm);
        setNeeds(cached.needs);
        setProofs(cached.proofs);
        setDashboardLoading(false);
        if (isCacheFresh(orgCacheKey, 20_000) && cached.profileForm) return;
      } else if (!cached) {
        setDashboardLoading(true);
      }

      try {
        const headers = await getAuthHeaders();
        let res = await fetch("/api/org/dashboard", {
          headers,
          credentials: "include",
          cache: "no-store",
        });
        if (!res.ok && res.status >= 500) {
          await new Promise((r) => setTimeout(r, 1200));
          res = await fetch("/api/org/dashboard", {
            headers,
            credentials: "include",
            cache: "no-store",
          });
        }
        if (!res.ok) return;
        const data = (await res.json()) as {
          organization: {
            slug?: string;
            name: string;
            region_public?: string;
            org_type?:
              | "CHILDRENS_HOME"
              | "COMMUNITY_KITCHEN"
              | "LOCAL_NGO"
              | "SCHOOL_PROGRAM";
            beneficiary_count?: number | null;
            vetting_status: "PENDING" | "VERIFIED" | "SUSPENDED";
          } | null;
          privateContact?: {
            director_name_private: string;
            director_phone_private: string;
            director_email_private: string | null;
            street_address_private: string | null;
            legal_doc_type:
              | "MINAS_ACCORD"
              | "ARRETE"
              | "ASSOCIATION_DECLARATION"
              | "OTHER"
              | null;
            legal_registration_number: string | null;
            legal_doc_s3_key: string | null;
          } | null;
          payoutRails?: {
            momo_provider: "MTN_MOMO" | "ORANGE_MONEY" | "BOTH" | "OTHER" | null;
            momo_number: string | null;
            momo_account_name: string | null;
            bank_name: string | null;
            bank_account_holder: string | null;
            bank_account_number: string | null;
            bank_swift_code: string | null;
            payment_instructions: string | null;
          } | null;
          needs: OrgNeed[];
          proofs: OrgProof[];
        };
        const resolvedOrgName =
          data.organization?.name ?? "All Pilot Organizations (Admin)";
        const resolvedSlug = data.organization?.slug ?? null;
        const resolvedStatus = data.organization?.vetting_status ?? "VERIFIED";
        const docUploaded = Boolean(
          data.privateContact?.legal_doc_s3_key ||
            data.privateContact?.legal_registration_number
        );
        const nextNeeds = data.needs ?? [];
        const nextProofs = data.proofs ?? [];
        setOrgName(resolvedOrgName);
        setOrgSlug(resolvedSlug);
        setOrgVettingStatus(resolvedStatus);
        setHasLegalDoc(docUploaded);
        const nextProfileForm = data.organization
          ? {
              name: data.organization.name ?? "",
              orgType: data.organization.org_type ?? ("CHILDRENS_HOME" as const),
              regionPublic: data.organization.region_public ?? "",
              beneficiaryCount:
                data.organization.beneficiary_count != null
                  ? String(data.organization.beneficiary_count)
                  : "",
              directorName: data.privateContact?.director_name_private ?? "",
              directorPhone: data.privateContact?.director_phone_private ?? "",
              directorEmail: data.privateContact?.director_email_private ?? "",
              exactAddress: data.privateContact?.street_address_private ?? "",
              legalDocType:
                data.privateContact?.legal_doc_type ?? ("MINAS_ACCORD" as const),
              legalRegistrationNumber:
                data.privateContact?.legal_registration_number ?? "",
            }
          : undefined;
        if (nextProfileForm) {
          setProfileForm(nextProfileForm);
        }
        const nextPayoutForm = data.payoutRails
          ? {
              momoProvider: data.payoutRails.momo_provider ?? ("MTN_MOMO" as const),
              momoNumber: data.payoutRails.momo_number ?? "",
              momoAccountName: data.payoutRails.momo_account_name ?? "",
              bankName: data.payoutRails.bank_name ?? "",
              bankAccountHolder: data.payoutRails.bank_account_holder ?? "",
              bankAccountNumber: data.payoutRails.bank_account_number ?? "",
              bankSwiftCode: data.payoutRails.bank_swift_code ?? "",
              paymentInstructions: data.payoutRails.payment_instructions ?? "",
            }
          : undefined;
        if (nextPayoutForm) {
          setPayoutForm(nextPayoutForm);
        }
        setNeeds(nextNeeds);
        setProofs(nextProofs);
        setCached<OrgDashboardCache>(orgCacheKey, {
          orgName: resolvedOrgName,
          orgSlug: resolvedSlug,
          orgVettingStatus: resolvedStatus,
          hasLegalDoc: docUploaded,
          needs: nextNeeds,
          proofs: nextProofs,
          profileForm: nextProfileForm,
          payoutForm: nextPayoutForm,
        });
        if (!selectedNeedId && nextNeeds[0]?.id) {
          setSelectedNeedId(nextNeeds[0].id);
        }
      } catch {
        // Offline mode keeps last loaded needs in state
      } finally {
        setDashboardLoading(false);
      }
    },
    [actor, selectedNeedId, orgCacheKey]
  );

  const refreshQueue = useCallback(async () => {
    const items = await listOfflineSubmissions();
    setQueued(items);
  }, []);

  const uploadAndVerifySingle = useCallback(
    async (params: {
      needRequestId: string;
      supplyBlob: Blob;
      supplyType: string;
      receiptBlob: Blob;
      receiptType: string;
    }) => {
      const headers = await getAuthHeaders();

      const presignRes = await fetch("/api/uploads/presign", {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify({
          needRequestId: params.needRequestId,
          supplyContentType: params.supplyType,
          receiptContentType: params.receiptType,
        }),
      });

      if (!presignRes.ok) {
        const errBody = (await presignRes.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(
          errBody.error || `Presign failed (HTTP ${presignRes.status})`
        );
      }

      const presign = (await presignRes.json()) as {
        submissionId: string;
        supply: { key: string; uploadUrl: string; contentType: string };
        receipt: { key: string; uploadUrl: string; contentType: string };
      };

      const [putSupply, putReceipt] = await Promise.all([
        fetch(presign.supply.uploadUrl, {
          method: "PUT",
          headers: { "content-type": presign.supply.contentType },
          body: params.supplyBlob,
        }),
        fetch(presign.receipt.uploadUrl, {
          method: "PUT",
          headers: { "content-type": presign.receipt.contentType },
          body: params.receiptBlob,
        }),
      ]);

      if (!putSupply.ok || !putReceipt.ok) {
        throw new Error("Direct S3 upload failed. Check network or bucket CORS.");
      }

      const verifyRes = await fetch("/api/proofs/verify", {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify({
          submissionId: presign.submissionId,
          needRequestId: params.needRequestId,
          rawSupplyS3Key: presign.supply.key,
          rawReceiptS3Key: presign.receipt.key,
        }),
      });

      if (!verifyRes.ok) {
        const errBody = (await verifyRes.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(
          errBody.error || `Verification failed (HTTP ${verifyRes.status})`
        );
      }

  return (await verifyRes.json()) as {
        auditStatus: string;
        safeguardingStatus: string;
        certificateHash: string | null;
      };
    },
    []
  );

  const flushOfflineQueue = useCallback(async () => {
    if (!navigator.onLine || !actor) return;
    const items = await listOfflineSubmissions();
    if (items.length === 0) return;

    setSyncing(true);
    let syncedCount = 0;

    for (const item of items) {
      try {
        await uploadAndVerifySingle({
          needRequestId: item.needRequestId,
          supplyBlob: item.supplyBlob,
          supplyType: item.supplyType,
          receiptBlob: item.receiptBlob,
          receiptType: item.receiptType,
        });
        await removeOfflineSubmission(item.id);
        syncedCount += 1;
      } catch (err) {
        await enqueueOfflineSubmission({
          ...item,
          attempts: item.attempts + 1,
          lastError: err instanceof Error ? err.message : "Sync failed",
        });
      }
    }

    await refreshQueue();
    invalidateCache("org:");
    invalidateCache("ledger:");
    await loadDashboard(true);
    setSyncing(false);

    if (syncedCount > 0) {
      setFeedback({
        type: "success",
        message:
          lang === "fr"
            ? `${syncedCount} preuve(s) hors-ligne synchronisée(s) et auditée(s).`
            : `Synced & audited ${syncedCount} offline submission(s).`,
      });
    }
  }, [actor, lang, loadDashboard, refreshQueue, uploadAndVerifySingle]);

  useEffect(() => {
    let cancelled = false;
    const onOnline = () => {
      void flushOfflineQueue();
    };
    window.addEventListener("online", onOnline);
    void Promise.resolve().then(() => {
      if (!cancelled) {
        void refreshQueue();
        void loadDashboard();
      }
    });
  return () => {
      cancelled = true;
      window.removeEventListener("online", onOnline);
    };
  }, [flushOfflineQueue, refreshQueue, loadDashboard]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedNeedId || !supplyFile || !receiptFile) return;

    setSubmitting(true);
    setFeedback(null);

    try {
      const [compressedSupply, compressedReceipt] = await Promise.all([
        compressFieldPhoto(supplyFile),
        compressFieldPhoto(receiptFile),
      ]);

      const selectedNeed = needs.find((n) => n.id === selectedNeedId);
      const needTitle = selectedNeed
        ? lang === "fr"
          ? selectedNeed.title_fr
          : selectedNeed.title_en
        : selectedNeedId;

      if (!navigator.onLine) {
        await enqueueOfflineSubmission({
          id: crypto.randomUUID(),
          needRequestId: selectedNeedId,
          needTitle,
          supplyBlob: compressedSupply.blob,
          supplyType: compressedSupply.contentType,
          supplyName: supplyFile.name,
          receiptBlob: compressedReceipt.blob,
          receiptType: compressedReceipt.contentType,
          receiptName: receiptFile.name,
          queuedAt: new Date().toISOString(),
          attempts: 0,
          lastError: null,
        });
        await refreshQueue();
        setSupplyFile(null);
        setReceiptFile(null);
        setFeedback({ type: "offline", message: t.org.queuedBadge });
        return;
      }

      try {
        await uploadAndVerifySingle({
          needRequestId: selectedNeedId,
          supplyBlob: compressedSupply.blob,
          supplyType: compressedSupply.contentType,
          receiptBlob: compressedReceipt.blob,
          receiptType: compressedReceipt.contentType,
        });
        setSupplyFile(null);
        setReceiptFile(null);
        invalidateCache("org:");
        invalidateCache("ledger:");
        invalidateCache("org-profile:");
        await loadDashboard(true);
        setFeedback({
          type: "success",
          message:
            lang === "fr"
              ? "Preuve envoyée et vérifiée !"
              : "Proof sent and checked!",
        });
      } catch (uploadErr) {
        if (!navigator.onLine) {
          await enqueueOfflineSubmission({
            id: crypto.randomUUID(),
            needRequestId: selectedNeedId,
            needTitle,
            supplyBlob: compressedSupply.blob,
            supplyType: compressedSupply.contentType,
            supplyName: supplyFile.name,
            receiptBlob: compressedReceipt.blob,
            receiptType: compressedReceipt.contentType,
            receiptName: receiptFile.name,
            queuedAt: new Date().toISOString(),
            attempts: 1,
            lastError: "Connection lost during upload",
          });
          await refreshQueue();
          setFeedback({ type: "offline", message: t.org.queuedBadge });
        } else {
          setFeedback({
            type: "error",
            message:
              uploadErr instanceof Error
                ? uploadErr.message
                : "Submission failed.",
          });
        }
      }
    } finally {
      setSubmitting(false);
    }
  }

  function resetNeedForm() {
    setEditingNeedId(null);
    setNeedForm({
      titleEn: "",
      titleFr: "",
      category: "FOOD_SUPPLIES",
      targetAmountXaf: "150000",
      estimatedMeals: "1000",
      notes: "",
      evidencePhotoS3Key: null,
      evidencePhotoPreviewUrl: null,
      expectedItems: [
        { item: "rice_50kg", qty: 4 },
        { item: "cooking_oil_5l", qty: 4 },
      ],
    });
  }

  function startEditNeed(n: OrgNeed) {
    setEditingNeedId(n.id);
    setNeedForm({
      titleEn: n.title_en,
      titleFr: n.title_fr,
      category: (n.category ?? "FOOD_SUPPLIES") as NeedCategory,
      targetAmountXaf: String(n.target_amount_xaf),
      estimatedMeals: String(n.estimated_meals ?? 0),
      notes: n.notes ?? "",
      evidencePhotoS3Key: n.evidence_photo_s3_key ?? null,
      evidencePhotoPreviewUrl: n.evidencePhotoUrl ?? null,
      expectedItems: Array.isArray(n.expected_items) ? n.expected_items : [],
    });
    setActiveTab("need");
  }

  async function handleUploadAreaPhoto(file: File | null) {
    if (!file) return;
    setUploadingAreaPhoto(true);
    setFeedback(null);
    try {
      const headers = await getAuthHeaders();
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch("/api/org/needs/photo", {
        method: "POST",
        headers,
        body: formData,
      });
      const body = (await res.json().catch(() => ({}))) as {
        sanitizedS3Key?: string;
        previewUrl?: string;
        error?: string;
      };
      if (!res.ok || !body.sanitizedS3Key) {
        setFeedback({
          type: "error",
          message:
            body.error ||
            (lang === "fr"
              ? "Impossible de traiter cette photo."
              : "Could not upload area photo."),
        });
        return;
      }
      setNeedForm((prev) => ({
        ...prev,
        evidencePhotoS3Key: body.sanitizedS3Key ?? null,
        evidencePhotoPreviewUrl: body.previewUrl ?? null,
      }));
      setFeedback({
        type: "success",
        message:
          lang === "fr"
            ? "Photo ajoutée (données de lieu retirées et confidentialité vérifiée)."
            : "Area photo attached (location details removed and privacy checked).",
      });
    } finally {
      setUploadingAreaPhoto(false);
    }
  }

  function addItemToForm() {
    const qty = Math.max(1, Number(newItemQty) || 1);
    setNeedForm((prev) => {
      const existing = prev.expectedItems.find((i) => i.item === newItemKey);
      if (existing) {
        return {
          ...prev,
          expectedItems: prev.expectedItems.map((i) =>
            i.item === newItemKey ? { ...i, qty: i.qty + qty } : i
          ),
        };
      }
      return {
        ...prev,
        expectedItems: [...prev.expectedItems, { item: newItemKey, qty }],
      };
    });
  }

  function removeItemFromForm(itemKey: string) {
    setNeedForm((prev) => ({
      ...prev,
      expectedItems: prev.expectedItems.filter((i) => i.item !== itemKey),
    }));
  }

  async function handleDeleteNeed(needId: string) {
    setFeedback(null);
    const headers = await getAuthHeaders();
    const res = await fetch(`/api/org/needs?id=${encodeURIComponent(needId)}`, {
      method: "DELETE",
      headers,
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setFeedback({
        type: "error",
        message: body.error || "Could not delete Need Request.",
      });
      return;
    }
    if (editingNeedId === needId) resetNeedForm();
    invalidateCache("org:");
    invalidateCache("donor:");
    invalidateCache("org-profile:");
    await loadDashboard(true);
    setFeedback({
      type: "success",
      message:
        lang === "fr"
          ? "Besoin supprimé."
          : "Need Request deleted.",
    });
  }

  async function handlePostNeed(e: React.FormEvent) {
    e.preventDefault();
    setPostingNeed(true);
    setFeedback(null);
    try {
      const headers = await getAuthHeaders();
      const isEditing = Boolean(editingNeedId);
      const res = await fetch("/api/org/needs", {
        method: isEditing ? "PATCH" : "POST",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify({
          ...(isEditing ? { id: editingNeedId } : {}),
          titleEn: needForm.titleEn.trim(),
          titleFr: (needForm.titleFr || needForm.titleEn).trim(),
          category: needForm.category,
          targetAmountXaf: Number(needForm.targetAmountXaf),
          estimatedMeals: Number(needForm.estimatedMeals) || 0,
          notes: needForm.notes.trim() || null,
          evidencePhotoS3Key: needForm.evidencePhotoS3Key,
          expectedItems: needForm.expectedItems,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setFeedback({
          type: "error",
          message: body.error || "Could not save Need Request.",
        });
        return;
      }
      resetNeedForm();
      invalidateCache("org:");
      invalidateCache("donor:");
      invalidateCache("org-profile:");
      await loadDashboard(true);
      setFeedback({
        type: "success",
        message: isEditing
          ? lang === "fr"
            ? "Besoin et liste d'articles mis à jour."
            : "Need Request & item list updated."
          : lang === "fr"
            ? "Besoin enregistré ! Visible aux donateurs dès que votre structure est vérifiée."
            : "Need Request saved! Visible to vetted donors once your organization is verified.",
      });
    } finally {
      setPostingNeed(false);
    }
  }

  async function handleSavePayout(e: React.FormEvent) {
    e.preventDefault();
    setSavingPayout(true);
    setFeedback(null);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch("/api/org/payout", {
        method: "PUT",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify(payoutForm),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setFeedback({
          type: "error",
          message: body.error || "Could not save payout details.",
        });
        return;
      }
      invalidateCache("org:");
      invalidateCache("donor:");
      invalidateCache("org-profile:");
      await loadDashboard(true);
      setFeedback({
        type: "success",
        message:
          lang === "fr"
            ? "Coordonnées Mobile Money et bancaires enregistrées (visibles uniquement aux donateurs connectés après validation)."
            : "Mobile Money & bank details saved (visible only to signed-in donors once approved).",
      });
    } finally {
      setSavingPayout(false);
    }
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSavingProfile(true);
    setFeedback(null);
    try {
      const headers = await getAuthHeaders();
      let legalDocFileBase64: string | undefined;
      let legalDocMimeType:
        | "image/jpeg"
        | "image/png"
        | "image/webp"
        | "application/pdf"
        | undefined;

      if (legalDocFile) {
        if (legalDocFile.size > 4 * 1024 * 1024) {
          setFeedback({
            type: "error",
            message:
              lang === "fr"
                ? "Le document légal ne doit pas dépasser 4 Mo."
                : "Legal document must be 4 MB or smaller.",
          });
          return;
        }
        const buf = await legalDocFile.arrayBuffer();
        const bytes = new Uint8Array(buf);
        let binary = "";
        for (let i = 0; i < bytes.byteLength; i++) {
          binary += String.fromCharCode(bytes[i]);
        }
        legalDocFileBase64 = btoa(binary);
        legalDocMimeType = (legalDocFile.type || "image/jpeg") as
          | "image/jpeg"
          | "image/png"
          | "image/webp"
          | "application/pdf";
      }

      const res = await fetch("/api/org/profile", {
        method: "PATCH",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify({
          name: profileForm.name.trim(),
          orgType: profileForm.orgType,
          regionPublic: profileForm.regionPublic.trim(),
          beneficiaryCount: profileForm.beneficiaryCount
            ? Number(profileForm.beneficiaryCount)
            : null,
          directorName: profileForm.directorName.trim() || undefined,
          directorPhone: profileForm.directorPhone.trim() || undefined,
          directorEmail: profileForm.directorEmail.trim() || null,
          exactAddress: profileForm.exactAddress.trim() || null,
          legalDocType: profileForm.legalDocType,
          legalRegistrationNumber:
            profileForm.legalRegistrationNumber.trim() || null,
          legalDocFileBase64,
          legalDocMimeType,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        extractedRegistrationNumber?: string | null;
      };
      if (!res.ok) {
        setFeedback({
          type: "error",
          message: body.error || "Could not save organization profile.",
        });
        return;
      }
      setLegalDocFile(null);
      invalidateCache("org:");
      invalidateCache("org-profile:");
      await Promise.all([loadDashboard(true), refreshAuth()]);
      setFeedback({
        type: "success",
        message: body.extractedRegistrationNumber
          ? lang === "fr"
            ? `Profil mis à jour ! Numéro d'agrément extrait automatiquement : ${body.extractedRegistrationNumber}.`
            : `Profile updated! Registration number auto-extracted from document: ${body.extractedRegistrationNumber}.`
          : lang === "fr"
            ? "Profil de l'organisation et informations de vérification enregistrés."
            : "Organization profile & vetting details saved.",
      });
    } finally {
      setSavingProfile(false);
    }
  }

  return (
    <div className="flex flex-1 flex-col pb-24">
      <Suspense fallback={null}>
        <OrgTabSync onTab={setActiveTab} />
      </Suspense>
      <main className="mx-auto w-full max-w-3xl flex-1 space-y-6 px-4 py-6">
        {/* Tactile Dark Charcoal Receipt Hero Card with Serrated Edge */}
        <section className="receipt-serrated rounded-t-2xl bg-receipt-bg p-5 text-white shadow-lg">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-sunburst">
                  {lang === "fr"
                    ? "ESPACE ORGANISATION · HORS-LIGNE PRÊT"
                    : "ORGANIZATION WORKSPACE · OFFLINE-READY"}
                </span>
                {orgVettingStatus === "VERIFIED" ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-status-verified/25 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-emerald-300">
                    <CheckCircle2 className="h-3 w-3" />
                    {lang === "fr" ? "Vérifiée" : "Verified"}
                  </span>
                ) : orgVettingStatus === "PENDING" ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-tangerine px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-white">
                    <AlertTriangle className="h-3 w-3" />
                    {lang === "fr" ? "Non vérifiée" : "Unverified"}
                  </span>
                ) : orgVettingStatus === "SUSPENDED" ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-rose-600 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-white">
                    <AlertTriangle className="h-3 w-3" />
                    {lang === "fr" ? "Suspendue" : "Suspended"}
                  </span>
                ) : null}
                {initialDashboard?.organization?.policy_pack && (
                  <PolicyPackBadge
                    policyPack={initialDashboard.organization.policy_pack}
                    lang={lang}
                  />
                )}
              </div>
              <h1 className="mt-1.5 text-xl font-extrabold tracking-tight sm:text-2xl">
                {orgName ?? t.org.title}
              </h1>
              <p className="mt-0.5 text-xs text-amber-100/75">
                {actor?.name ? `${actor.name} · ` : ""}
                {actor?.email ?? t.org.title}
              </p>
            </div>

            <div className="flex items-center gap-2">
              {queued.length > 0 && (
                <button
                  type="button"
                  onClick={() => void flushOfflineQueue()}
                  className="inline-flex items-center gap-1.5 rounded-full bg-sunburst px-3 py-1 text-[11px] font-bold text-forest-900 hover:opacity-90 cursor-pointer"
                >
                  <RefreshCw
                    className={`h-3 w-3 ${syncing ? "animate-spin" : ""}`}
                  />
                  Sync ({queued.length})
                </button>
              )}
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold ${
                  online
                    ? "bg-emerald-500/20 text-emerald-400"
                    : "bg-amber-500/20 text-amber-300"
                }`}
              >
                {online ? (
                  <Wifi className="h-3.5 w-3.5" />
                ) : (
                  <WifiOff className="h-3.5 w-3.5" />
                )}
                {online ? "Online" : "Offline"}
              </span>
            </div>
          </div>

          <div className="my-4 border-t-2 border-dashed border-zinc-700" />

          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded-xl bg-receipt-sub p-3">
              <span className="block text-[10px] uppercase text-zinc-400">
                Active Needs
              </span>
              <span className="tabular-mono mt-0.5 block text-lg font-bold text-white">
                {needs.length}
              </span>
            </div>
            <div className="rounded-xl bg-receipt-sub p-3">
              <span className="block text-[10px] uppercase text-zinc-400">
                Offline Queue
              </span>
              <span className="tabular-mono mt-0.5 block text-lg font-bold text-emerald-400">
                {queued.length}
              </span>
            </div>
            <div className="rounded-xl bg-receipt-sub p-3">
              <span className="block text-[10px] uppercase text-zinc-400">
                Submissions
              </span>
              <span className="tabular-mono mt-0.5 block text-lg font-bold text-white">
                {proofs.length}
              </span>
            </div>
          </div>
        </section>

        {/* Auth Gate */}
        {authLoading ||
        ((actor?.role === "ORG_STAFF" || actor?.role === "ADMIN") &&
          dashboardLoading &&
          needs.length === 0 &&
          proofs.length === 0) ? (
          <div className="space-y-5">
            <LoadingBanner
              label={
                lang === "fr"
                  ? "Chargement de votre espace foyer…"
                  : "Loading organization workspace…"
              }
            />
            <div className="flex items-center gap-4 border-b border-border pb-2.5 dark:border-dark-border animate-pulse">
              <div className="h-5 w-32 rounded bg-surface-sub dark:bg-dark-surface" />
              <div className="h-5 w-36 rounded bg-surface-sub dark:bg-dark-surface" />
              <div className="h-5 w-28 rounded bg-surface-sub dark:bg-dark-surface" />
            </div>
            <div className="space-y-4 rounded-2xl border border-border bg-surface p-5 dark:border-dark-border dark:bg-dark-surface animate-pulse">
              <div className="space-y-2">
                <div className="h-3.5 w-40 rounded bg-surface-sub dark:bg-dark-canvas" />
                <div className="h-11 w-full rounded-xl bg-canvas border border-border dark:border-dark-border dark:bg-dark-canvas" />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="h-36 rounded-xl border border-dashed border-border bg-canvas dark:border-dark-border dark:bg-dark-canvas" />
                <div className="h-36 rounded-xl border border-dashed border-border bg-canvas dark:border-dark-border dark:bg-dark-canvas" />
              </div>
              <div className="h-11 w-full rounded-full bg-forest-900/20 dark:bg-dark-canvas" />
            </div>
          </div>
        ) : !actor || (actor.role !== "ORG_STAFF" && actor.role !== "ADMIN") ? (
          <section className="rounded-2xl border border-border bg-surface p-6 text-center dark:border-dark-border dark:bg-dark-surface">
            <ShieldAlert className="mx-auto h-8 w-8 text-forest-800 dark:text-emerald-400" />
            <p className="mt-3 text-sm font-medium text-ink-900 dark:text-zinc-200">
              {t.org.authRequired}
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
              <Link
                href="/login"
                className="inline-flex items-center gap-2 rounded-full bg-forest-900 px-5 py-2.5 text-xs font-bold text-white hover:bg-forest-950"
              >
                {t.nav.signIn}
              </Link>
              <Link
                href="/apply"
                className="inline-flex items-center gap-2 rounded-full border border-forest-900/30 bg-emerald-50/70 px-5 py-2.5 text-xs font-bold text-forest-900 hover:bg-emerald-50 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
              >
                {t.nav.apply}
              </Link>
            </div>
          </section>
        ) : (
          <>
            {/* HUGE, Unmistakable Organization Verification Status Card */}
            {orgVettingStatus === "PENDING" ? (
              <section className="rounded-3xl border-2 border-tangerine bg-amber-50 p-6 shadow-sm dark:border-amber-500/60 dark:bg-amber-950/40">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="flex items-start gap-3.5">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-tangerine text-white shadow-xs">
                      <AlertTriangle className="h-6 w-6" />
                    </div>
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-full bg-tangerine px-3 py-0.5 text-[11px] font-extrabold uppercase tracking-wider text-white">
                          {lang === "fr"
                            ? "NON VÉRIFIÉE · EN ATTENTE"
                            : "NOT VERIFIED YET"}
                        </span>
                        <span className="text-xs font-semibold text-amber-900/80 dark:text-amber-300">
                          {lang === "fr"
                            ? "Masquée aux donateurs pour l'instant"
                            : "Hidden from donors until approved"}
                        </span>
                      </div>
                      <h2 className="text-lg font-extrabold tracking-tight text-ink-900 dark:text-white">
                        {lang === "fr"
                          ? "Votre organisation est en attente de validation Trust Ops"
                          : "Your organization is waiting for Trust Ops verification"}
                      </h2>
                      <p className="text-xs leading-relaxed text-ink-700 dark:text-zinc-300">
                        {lang === "fr"
                          ? "Les administrateurs ont été notifiés. Tant que la vérification n'est pas validée, votre profil n'apparaît pas aux donateurs et la publication de preuves publiques reste verrouillée. Vous pouvez déjà compléter votre profil, joindre votre agrément MINAS et préparer vos besoins."
                          : "Trust Ops admins have been notified. Until approved, your home is hidden from donors and publishing public delivery proofs is locked. Meanwhile, complete your profile, upload your MINAS/legal document, and draft your supply needs."}
                      </p>
                    </div>
                  </div>
                </div>

                {/* 3-Step Verification Progress Bar */}
                <div className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  <div className="flex items-center gap-2.5 rounded-2xl border border-emerald-200 bg-white px-3.5 py-2.5 dark:border-emerald-900 dark:bg-dark-surface">
                    <CheckCircle2 className="h-4.5 w-4.5 shrink-0 text-status-verified" />
                    <div>
                      <p className="text-[10px] font-bold uppercase text-status-verified">
                        {lang === "fr" ? "Étape 1 · Terminé" : "Step 1 · Done"}
                      </p>
                      <p className="text-xs font-bold text-ink-900 dark:text-white">
                        {lang === "fr" ? "Dossier soumis" : "Application submitted"}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5 rounded-2xl border-2 border-tangerine/70 bg-white px-3.5 py-2.5 dark:border-amber-600 dark:bg-dark-surface">
                    <Clock className="h-4.5 w-4.5 shrink-0 text-tangerine" />
                    <div>
                      <p className="text-[10px] font-bold uppercase text-tangerine">
                        {lang === "fr" ? "Étape 2 · En cours" : "Step 2 · In Progress"}
                      </p>
                      <p className="text-xs font-bold text-ink-900 dark:text-white">
                        {hasLegalDoc
                          ? lang === "fr"
                            ? "Revue Trust Ops (doc reçu ✓)"
                            : "Trust Ops review (doc attached ✓)"
                          : lang === "fr"
                            ? "Revue Trust Ops (doc conseillé)"
                            : "Trust Ops review (upload doc)"}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5 rounded-2xl border border-border bg-white/70 px-3.5 py-2.5 opacity-75 dark:border-dark-border dark:bg-dark-surface/60">
                    <Lock className="h-4.5 w-4.5 shrink-0 text-ink-500" />
                    <div>
                      <p className="text-[10px] font-bold uppercase text-ink-500">
                        {lang === "fr" ? "Étape 3 · Verrouillé" : "Step 3 · Locked"}
                      </p>
                      <p className="text-xs font-bold text-ink-700 dark:text-zinc-300">
                        {lang === "fr" ? "Vérifié & visible" : "Verified & live to donors"}
                      </p>
                    </div>
                  </div>
                </div>
              </section>
            ) : orgVettingStatus === "VERIFIED" && actor.role === "ORG_STAFF" ? (
              <section className="flex flex-col items-start justify-between gap-3 rounded-3xl border border-emerald-200 bg-emerald-50/90 p-5 dark:border-emerald-900 dark:bg-emerald-950/40 sm:flex-row sm:items-center">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-status-verified text-white">
                    <ShieldCheck className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-status-verified px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-white">
                        {lang === "fr" ? "VÉRIFIÉE ✓" : "VERIFIED ✓"}
                      </span>
                      <h2 className="text-sm font-extrabold text-ink-900 dark:text-white">
                        {lang === "fr"
                          ? "Votre organisation est vérifiée et visible aux donateurs"
                          : "Your organization is verified and live to donors"}
                      </h2>
                    </div>
                    <p className="mt-0.5 text-xs text-ink-600 dark:text-zinc-300">
                      {lang === "fr"
                        ? "Vous pouvez publier des besoins, recevoir des dons directs et certifier vos livraisons."
                        : "You can publish needs, receive direct donor transfers, and verify delivery proofs."}
                    </p>
                  </div>
                </div>
                {orgSlug && (
                  <Link
                    href={`/organizations/${orgSlug}`}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-forest-900 px-4 py-2 text-xs font-bold text-white hover:bg-forest-950"
                  >
                    {lang === "fr" ? "Voir ma page publique" : "View Public Page"}
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </Link>
                )}
              </section>
            ) : orgVettingStatus === "SUSPENDED" ? (
              <section className="rounded-3xl border-2 border-rose-500 bg-rose-50 p-5 dark:border-rose-800 dark:bg-rose-950/40">
                <div className="flex items-start gap-3">
                  <AlertTriangle className="mt-0.5 h-6 w-6 shrink-0 text-rose-600" />
                  <div>
                    <span className="rounded-full bg-rose-600 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-white">
                      {lang === "fr" ? "SUSPENDU" : "SUSPENDED"}
                    </span>
                    <h2 className="mt-1 text-base font-extrabold text-rose-950 dark:text-rose-200">
                      {lang === "fr"
                        ? "Organisation suspendue par Trust Ops"
                        : "Organization suspended by Trust Ops"}
                    </h2>
                    <p className="mt-0.5 text-xs text-rose-800 dark:text-rose-300">
                      {lang === "fr"
                        ? "Votre profil public est temporairement masqué. Vérifiez vos documents dans l'onglet Profil ou contactez Trust Ops."
                        : "Your public listing is temporarily hidden. Review your vetting documents in the Profile tab or contact Trust Ops."}
                    </p>
                  </div>
                </div>
              </section>
            ) : null}

            {/* Modern Segmented Organization Portal Tabs */}
            <div
              role="tablist"
              aria-label="Organization Sections"
              className="grid grid-cols-2 gap-1.5 rounded-2xl border border-border bg-surface-sub p-1.5 dark:border-dark-border dark:bg-dark-surface sm:grid-cols-4"
            >
              {[
                {
                  id: "profile" as const,
                  label: lang === "fr" ? "Profil & Statut" : "Profile & Status",
                  icon: UserCircle2,
                  dot: orgVettingStatus === "PENDING",
                },
                {
                  id: "need" as const,
                  label: lang === "fr" ? "Besoins & Articles" : "Needs & Items",
                  icon: ClipboardPlus,
                  dot: false,
                },
                {
                  id: "payout" as const,
                  label: lang === "fr" ? "Banque & MoMo" : "Payout Details",
                  icon: Landmark,
                  dot: false,
                },
                {
                  id: "capture" as const,
                  label: lang === "fr" ? "Preuve Livraison" : "Proof of Delivery",
                  icon: Camera,
                  dot: false,
                },
              ].map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    role="tab"
                    aria-selected={active}
                    type="button"
                    onClick={() => selectTab(item.id)}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-xs font-bold transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-forest-900/40 dark:focus-visible:ring-sunburst/60 cursor-pointer ${
                      active
                        ? "bg-forest-900 text-white shadow-sm dark:bg-sunburst dark:text-forest-900"
                        : "text-ink-600 hover:bg-surface hover:text-ink-900 dark:text-zinc-300 dark:hover:bg-dark-canvas dark:hover:text-white"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{item.label}</span>
                    {item.dot && (
                      <span className="h-2 w-2 shrink-0 rounded-full bg-tangerine" />
                    )}
                  </button>
                );
              })}
            </div>

            {feedback && (
              <div
                className={`rounded-xl border px-4 py-3 text-xs font-semibold ${
                  feedback.type === "success"
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300"
                    : feedback.type === "offline"
                      ? "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-300"
                      : "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300"
                }`}
              >
                {feedback.message}
              </div>
            )}

            {activeTab === "profile" ? (
              <form
                onSubmit={handleSaveProfile}
                className="space-y-6 rounded-2xl border border-border bg-surface p-5 shadow-xs dark:border-dark-border dark:bg-dark-surface sm:p-6"
              >
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4 dark:border-dark-border">
                  <div>
                    <h2 className="text-base font-bold text-ink-900 dark:text-white">
                      {lang === "fr"
                        ? "Profil de l'organisation & dossier de vérification"
                        : "Organization Profile & Vetting File"}
                    </h2>
                    <p className="mt-1 text-xs text-ink-500 dark:text-zinc-400">
                      {lang === "fr"
                        ? "Mettez à jour votre fiche publique et vos documents privés d'agrément."
                        : "Review or update your public profile, private director contact, and legal vetting documents."}
                    </p>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-extrabold uppercase tracking-wide ${
                      orgVettingStatus === "VERIFIED"
                        ? "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-300"
                        : orgVettingStatus === "SUSPENDED"
                          ? "bg-rose-100 text-rose-900 dark:bg-rose-950 dark:text-rose-300"
                          : "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300"
                    }`}
                  >
                    {orgVettingStatus === "VERIFIED"
                      ? lang === "fr"
                        ? "Vérifiée ✓"
                        : "Verified ✓"
                      : orgVettingStatus === "SUSPENDED"
                        ? lang === "fr"
                          ? "Suspendue"
                          : "Suspended"
                        : lang === "fr"
                          ? "En attente de vérification"
                          : "Pending Verification"}
                  </span>
                </div>

                {/* Public Profile Fields */}
                <div className="space-y-4">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-ink-500 dark:text-zinc-400">
                    {lang === "fr"
                      ? "1. Informations publiques (visibles après validation)"
                      : "1. Public Directory Profile (visible once verified)"}
                  </h3>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold">
                        {lang === "fr" ? "Nom de l'organisation" : "Organization Name"}
                      </label>
                      <input
                        required
                        value={profileForm.name}
                        onChange={(e) =>
                          setProfileForm({ ...profileForm, name: e.target.value })
                        }
                        className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-sm dark:border-dark-border dark:bg-dark-canvas"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold">
                        {lang === "fr" ? "Type de structure" : "Organization Type"}
                      </label>
                      <select
                        value={profileForm.orgType}
                        onChange={(e) =>
                          setProfileForm({
                            ...profileForm,
                            orgType: e.target.value as typeof profileForm.orgType,
                          })
                        }
                        className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-sm dark:border-dark-border dark:bg-dark-canvas"
                      >
                        <option value="CHILDRENS_HOME">Children&apos;s Home / Orphanage</option>
                        <option value="COMMUNITY_KITCHEN">Community Kitchen</option>
                        <option value="LOCAL_NGO">Local NGO / Association</option>
                        <option value="SCHOOL_PROGRAM">School Feeding / Education Program</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold">
                        {lang === "fr"
                          ? "Ville & Région UNIQUEMENT"
                          : "City & Region ONLY (no street address)"}
                      </label>
                      <input
                        required
                        value={profileForm.regionPublic}
                        onChange={(e) =>
                          setProfileForm({
                            ...profileForm,
                            regionPublic: e.target.value,
                          })
                        }
                        className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-sm dark:border-dark-border dark:bg-dark-canvas"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold">
                        {lang === "fr"
                          ? "Enfants / bénéficiaires accompagnés"
                          : "Estimated Beneficiaries / Children Served"}
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={10000}
                        value={profileForm.beneficiaryCount}
                        onChange={(e) =>
                          setProfileForm({
                            ...profileForm,
                            beneficiaryCount: e.target.value,
                          })
                        }
                        className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-sm dark:border-dark-border dark:bg-dark-canvas"
                      />
                    </div>
                  </div>
                </div>

                {/* Private Director & Vetting Document Fields */}
                <div className="space-y-4 border-t border-border pt-5 dark:border-dark-border">
                  <div className="flex items-center gap-2">
                    <Lock className="h-3.5 w-3.5 text-forest-800 dark:text-emerald-400" />
                    <h3 className="text-xs font-bold uppercase tracking-wider text-ink-500 dark:text-zinc-400">
                      {lang === "fr"
                        ? "2. Contact Direction & Agrément Légal (Privé — Trust Ops uniquement)"
                        : "2. Private Director Contact & Legal Vetting (Trust Ops Only)"}
                    </h3>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-semibold">
                        {lang === "fr" ? "Nom du Directeur / Responsable" : "Director Full Name"}
                      </label>
                      <input
                        value={profileForm.directorName}
                        onChange={(e) =>
                          setProfileForm({
                            ...profileForm,
                            directorName: e.target.value,
                          })
                        }
                        className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-sm dark:border-dark-border dark:bg-dark-canvas"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold">
                        {lang === "fr" ? "Téléphone / WhatsApp privé" : "Private Phone / WhatsApp"}
                      </label>
                      <input
                        value={profileForm.directorPhone}
                        onChange={(e) =>
                          setProfileForm({
                            ...profileForm,
                            directorPhone: e.target.value,
                          })
                        }
                        className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-sm dark:border-dark-border dark:bg-dark-canvas"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold">
                        {lang === "fr" ? "E-mail privé du directeur" : "Private Director Email"}
                      </label>
                      <input
                        type="email"
                        value={profileForm.directorEmail}
                        onChange={(e) =>
                          setProfileForm({
                            ...profileForm,
                            directorEmail: e.target.value,
                          })
                        }
                        className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-sm dark:border-dark-border dark:bg-dark-canvas"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold">
                        {lang === "fr" ? "Adresse exacte (privée)" : "Exact Street Address (private)"}
                      </label>
                      <input
                        value={profileForm.exactAddress}
                        onChange={(e) =>
                          setProfileForm({
                            ...profileForm,
                            exactAddress: e.target.value,
                          })
                        }
                        className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-sm dark:border-dark-border dark:bg-dark-canvas"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold">
                        {lang === "fr" ? "Type de document légal" : "Legal Vetting Document Type"}
                      </label>
                      <select
                        value={profileForm.legalDocType}
                        onChange={(e) =>
                          setProfileForm({
                            ...profileForm,
                            legalDocType: e.target.value as typeof profileForm.legalDocType,
                          })
                        }
                        className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-sm dark:border-dark-border dark:bg-dark-canvas"
                      >
                        <option value="MINAS_ACCORD">MINAS Accord de Principe</option>
                        <option value="ARRETE">Arrêté / Authorization</option>
                        <option value="ASSOCIATION_DECLARATION">Récépissé de Déclaration d&apos;Association</option>
                        <option value="OTHER">Other Official Document</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold">
                        {lang === "fr" ? "Numéro d'agrément / Arrêté" : "Registration / Arrêté Number"}
                      </label>
                      <input
                        placeholder="e.g. N° 042/MINAS/SG/2024"
                        value={profileForm.legalRegistrationNumber}
                        onChange={(e) =>
                          setProfileForm({
                            ...profileForm,
                            legalRegistrationNumber: e.target.value,
                          })
                        }
                        className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-sm dark:border-dark-border dark:bg-dark-canvas"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold">
                        <span className="inline-flex items-center gap-1.5">
                          <FileText className="h-3.5 w-3.5 text-tangerine" />
                          {hasLegalDoc
                            ? lang === "fr"
                              ? "Document légal au dossier ✓ (remplacer si besoin)"
                              : "Legal vetting document on file ✓ (upload to replace)"
                            : lang === "fr"
                              ? "Téléverser votre document légal (MINAS / Arrêté — max 4 Mo)"
                              : "Upload Legal Vetting Document (MINAS / Arrêté — max 4 MB)"}
                        </span>
                      </label>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp,application/pdf"
                        onChange={(e) =>
                          setLegalDocFile(e.target.files?.[0] ?? null)
                        }
                        className="mt-1.5 block w-full text-xs text-ink-600 file:mr-3 file:rounded-full file:border-0 file:bg-forest-900 file:px-3.5 file:py-1.5 file:text-xs file:font-semibold file:text-white hover:file:bg-forest-950 dark:text-zinc-300"
                      />
                      <p className="mt-1 text-[11px] text-ink-500 dark:text-zinc-400">
                        {lang === "fr"
                          ? "Gardé strictement privé — utilisé uniquement par notre équipe pour vérifier votre organisation."
                          : "Kept strictly private — used only by our team to verify your organization."}
                      </p>
                    </div>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={savingProfile}
                  aria-busy={savingProfile}
                  className="pressable inline-flex items-center justify-center gap-2 rounded-full bg-forest-900 px-6 py-3 text-sm font-bold text-white shadow-xs hover:bg-forest-950 disabled:cursor-wait disabled:opacity-90 cursor-pointer"
                >
                  {savingProfile ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin text-sunburst" />
                      <span>{lang === "fr" ? "Enregistrement…" : "Saving profile…"}</span>
                    </>
                  ) : lang === "fr" ? (
                    "Enregistrer mon profil & documents"
                  ) : (
                    "Save Organization Profile & Vetting Docs"
                  )}
                </button>
              </form>
            ) : activeTab === "payout" ? (
              <form
                onSubmit={handleSavePayout}
                className="space-y-4 rounded-2xl border border-border bg-surface p-5 shadow-xs dark:border-dark-border dark:bg-dark-surface"
              >
                <div>
                  <h2 className="text-sm font-bold text-ink-900 dark:text-white">
                    {lang === "fr"
                      ? "Coordonnées Mobile Money & Bancaires"
                      : "Mobile Money & Bank Account Details"}
                  </h2>
                  <p className="mt-1 text-xs text-ink-500 dark:text-zinc-400">
                    {lang === "fr"
                      ? "Gardées privées : jamais affichées au public. Visibles uniquement aux donateurs connectés qui souhaitent vous aider."
                      : "Kept private: never shown to the public. Shown only to signed-in donors who want to send support directly."}
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold">
                      Mobile Money Provider
                    </label>
                    <select
                      value={payoutForm.momoProvider}
                      onChange={(e) =>
                        setPayoutForm({
                          ...payoutForm,
                          momoProvider: e.target.value as typeof payoutForm.momoProvider,
                        })
                      }
                      className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-sm dark:border-dark-border dark:bg-dark-canvas"
                    >
                      <option value="MTN_MOMO">MTN Mobile Money (MoMo)</option>
                      <option value="ORANGE_MONEY">Orange Money</option>
                      <option value="BOTH">MTN MoMo & Orange Money</option>
                      <option value="OTHER">Other Mobile Wallet</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold">
                      Mobile Money Number
                    </label>
                    <input
                      placeholder="+237 6XX XX XX XX"
                      value={payoutForm.momoNumber}
                      onChange={(e) =>
                        setPayoutForm({ ...payoutForm, momoNumber: e.target.value })
                      }
                      className="tabular-mono mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-sm dark:border-dark-border dark:bg-dark-canvas"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold">
                      Registered Mobile Money Account Name
                    </label>
                    <input
                      placeholder="e.g. FOYER ESPOIR DE BONABERI"
                      value={payoutForm.momoAccountName}
                      onChange={(e) =>
                        setPayoutForm({
                          ...payoutForm,
                          momoAccountName: e.target.value,
                        })
                      }
                      className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-sm dark:border-dark-border dark:bg-dark-canvas"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold">
                      Bank Name
                    </label>
                    <input
                      placeholder="e.g. Afriland First Bank"
                      value={payoutForm.bankName}
                      onChange={(e) =>
                        setPayoutForm({ ...payoutForm, bankName: e.target.value })
                      }
                      className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-sm dark:border-dark-border dark:bg-dark-canvas"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold">
                      Bank Account Holder
                    </label>
                    <input
                      placeholder="Legal Organization Account Name"
                      value={payoutForm.bankAccountHolder}
                      onChange={(e) =>
                        setPayoutForm({
                          ...payoutForm,
                          bankAccountHolder: e.target.value,
                        })
                      }
                      className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-sm dark:border-dark-border dark:bg-dark-canvas"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold">
                      Bank Account / RIB / IBAN
                    </label>
                    <input
                      placeholder="10005-00001-..."
                      value={payoutForm.bankAccountNumber}
                      onChange={(e) =>
                        setPayoutForm({
                          ...payoutForm,
                          bankAccountNumber: e.target.value,
                        })
                      }
                      className="tabular-mono mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-sm dark:border-dark-border dark:bg-dark-canvas"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold">
                      SWIFT / BIC (Optional)
                    </label>
                    <input
                      placeholder="CCEICMCX"
                      value={payoutForm.bankSwiftCode}
                      onChange={(e) =>
                        setPayoutForm({
                          ...payoutForm,
                          bankSwiftCode: e.target.value,
                        })
                      }
                      className="tabular-mono mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-sm dark:border-dark-border dark:bg-dark-canvas"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold">
                      Donor Transfer Instructions (Optional)
                    </label>
                    <input
                      placeholder="e.g. Mention 'Maliga' in transfer reference"
                      value={payoutForm.paymentInstructions}
                      onChange={(e) =>
                        setPayoutForm({
                          ...payoutForm,
                          paymentInstructions: e.target.value,
                        })
                      }
                      className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-sm dark:border-dark-border dark:bg-dark-canvas"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={savingPayout}
                  aria-busy={savingPayout}
                  className="pressable inline-flex w-full items-center justify-center gap-2 rounded-full bg-forest-900 px-5 py-3 text-xs font-bold text-white hover:bg-forest-950 disabled:cursor-wait disabled:opacity-90 cursor-pointer"
                >
                  {savingPayout ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin text-sunburst" />
                      <span>{lang === "fr" ? "Enregistrement…" : "Saving payout details…"}</span>
                    </>
                  ) : lang === "fr" ? (
                    "Enregistrer les Coordonnées de Réception"
                  ) : (
                    "Save Mobile Money & Bank Details"
                  )}
                </button>
              </form>
            ) : activeTab === "need" ? (
              <div className="space-y-5">
                <form
                  onSubmit={handlePostNeed}
                  className="space-y-4 rounded-2xl border border-border bg-surface p-5 shadow-xs dark:border-dark-border dark:bg-dark-surface"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-bold text-ink-900 dark:text-white">
                      {editingNeedId
                        ? lang === "fr"
                          ? "Modifier le Besoin & la Liste d'Articles"
                          : "Edit Need Request & Item List"
                        : lang === "fr"
                          ? "Ajouter un Besoin Prioritaire (Proof of Need)"
                          : "Add a Need Request & Supply Item List"}
                    </h2>
                    {editingNeedId && (
                      <button
                        type="button"
                        onClick={resetNeedForm}
                        className="inline-flex items-center gap-1 rounded-full border border-border px-2.5 py-1 text-[11px] font-semibold text-ink-500 hover:text-ink-900 cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                        Cancel
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-semibold">
                        Title (English)
                      </label>
                      <input
                        required
                        minLength={4}
                        placeholder="e.g. Monthly Rice & Oil Supply"
                        value={needForm.titleEn}
                        onChange={(e) =>
                          setNeedForm({ ...needForm, titleEn: e.target.value })
                        }
                        className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-sm dark:border-dark-border dark:bg-dark-canvas"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold">
                        Titre (Français)
                      </label>
                      <input
                        required
                        minLength={4}
                        placeholder="ex. Stock mensuel riz et huile"
                        value={needForm.titleFr}
                        onChange={(e) =>
                          setNeedForm({ ...needForm, titleFr: e.target.value })
                        }
                        className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-sm dark:border-dark-border dark:bg-dark-canvas"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold">
                        {lang === "fr" ? "Catégorie" : "Category"}
                      </label>
                      <select
                        value={needForm.category}
                        onChange={(e) => {
                          const nextCat = e.target.value as NeedCategory;
                          setNeedForm({
                            ...needForm,
                            category: nextCat,
                            ...(isFoodNeedCategory(nextCat)
                              ? {}
                              : { estimatedMeals: "0" }),
                          });
                        }}
                        className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-sm dark:border-dark-border dark:bg-dark-canvas"
                      >
                        {NEED_CATEGORIES.map((c) => (
                          <option key={c.value} value={c.value}>
                            {lang === "fr" ? c.labelFr : c.labelEn}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-xs font-semibold">
                          Target (XAF)
                        </label>
                        <input
                          type="number"
                          required
                          min={5000}
                          value={needForm.targetAmountXaf}
                          onChange={(e) =>
                            setNeedForm({
                              ...needForm,
                              targetAmountXaf: e.target.value,
                            })
                          }
                          className="tabular-mono mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-sm dark:border-dark-border dark:bg-dark-canvas"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold">
                          {isFoodNeedCategory(needForm.category)
                            ? lang === "fr"
                              ? "Repas est."
                              : "Est. Meals"
                            : lang === "fr"
                              ? "Repas (opt.)"
                              : "Meals (opt.)"}
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={needForm.estimatedMeals}
                          onChange={(e) =>
                            setNeedForm({
                              ...needForm,
                              estimatedMeals: e.target.value,
                            })
                          }
                          className="tabular-mono mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-sm dark:border-dark-border dark:bg-dark-canvas"
                        />
                      </div>
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold">
                        {lang === "fr"
                          ? "Description du besoin / du problème (Optionnel)"
                          : "Details / Problem Description (Optional)"}
                      </label>
                      <textarea
                        rows={2}
                        placeholder={
                          suggestsAreaPhoto(needForm.category)
                            ? lang === "fr"
                              ? "ex. Toiture endommagée au-dessus du dortoir — 12 tôles, bois et main-d'œuvre nécessaires"
                              : "e.g. Damaged roof over dormitory — 12 zinc sheets, timber, and labor needed"
                            : lang === "fr"
                              ? "Précisions utiles pour les donateurs..."
                              : "Helpful context for donors..."
                        }
                        value={needForm.notes}
                        onChange={(e) =>
                          setNeedForm({ ...needForm, notes: e.target.value })
                        }
                        className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-sm dark:border-dark-border dark:bg-dark-canvas"
                      />
                    </div>
                  </div>

                  {/* Optional Area / Problem Photo Uploader (Especially for Construction, Repairs & Other) */}
                  <div
                    className={`space-y-2.5 rounded-xl border p-3.5 ${
                      suggestsAreaPhoto(needForm.category)
                        ? "border-forest-900/30 bg-emerald-50/40 dark:border-emerald-800/50 dark:bg-emerald-950/20"
                        : "border-border bg-canvas dark:border-dark-border dark:bg-dark-canvas"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="flex items-center gap-1.5 text-xs font-bold text-ink-900 dark:text-white">
                          <ImagePlus className="h-4 w-4 text-forest-800 dark:text-emerald-400" />
                          {lang === "fr"
                            ? "Photo de la zone ou du problème (Optionnel)"
                            : "Area / Problem Photo (Optional)"}
                        </span>
                        <p className="mt-0.5 text-[11px] text-ink-500 dark:text-zinc-400">
                          {lang === "fr"
                            ? "Idéal pour travaux, fuites, réparations ou besoins spécifiques. Sans enfants visibles — GPS automatiquement supprimé."
                            : "Great for roof leaks, broken pumps, repairs, or custom needs. Please avoid children in frame — GPS is auto-stripped."}
                        </p>
                      </div>
                      <label className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-ink-900 hover:bg-surface-sub dark:border-dark-border dark:bg-dark-surface dark:text-zinc-200 cursor-pointer">
                        <UploadCloud className="h-3.5 w-3.5" />
                        {uploadingAreaPhoto
                          ? lang === "fr"
                            ? "Traitement..."
                            : "Processing..."
                          : needForm.evidencePhotoPreviewUrl
                            ? lang === "fr"
                              ? "Changer la photo"
                              : "Replace Photo"
                            : lang === "fr"
                              ? "Ajouter une photo"
                              : "Upload Photo"}
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          disabled={uploadingAreaPhoto}
                          onChange={(e) => {
                            const f = e.target.files?.[0] ?? null;
                            void handleUploadAreaPhoto(f);
                            e.target.value = "";
                          }}
                          className="sr-only"
                        />
                      </label>
                    </div>

                    {needForm.evidencePhotoPreviewUrl && (
                      <div className="relative overflow-hidden rounded-xl border border-border dark:border-dark-border">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={needForm.evidencePhotoPreviewUrl}
                          alt="Sanitized area preview"
                          className="h-40 w-full object-cover"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setNeedForm((prev) => ({
                              ...prev,
                              evidencePhotoS3Key: null,
                              evidencePhotoPreviewUrl: null,
                            }))
                          }
                          className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-full bg-black/70 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-black cursor-pointer"
                        >
                          <X className="h-3 w-3" />
                          {lang === "fr" ? "Retirer" : "Remove"}
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Itemized Expected Supplies Builder */}
                  <div className="space-y-2.5 rounded-xl border border-border bg-canvas p-3.5 dark:border-dark-border dark:bg-dark-canvas">
                    <span className="block text-xs font-bold text-ink-900 dark:text-white">
                      {lang === "fr"
                        ? "Articles demandés (utilisés par l'audit IA à la livraison)"
                        : "Requested Supply Items (used by AI audit on delivery)"}
                    </span>

                    <div className="flex flex-wrap gap-2">
                      <select
                        value={newItemKey}
                        onChange={(e) => setNewItemKey(e.target.value)}
                        className="flex-1 min-w-[160px] rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs dark:border-dark-border dark:bg-dark-surface"
                      >
                        {COMMODITY_PRESETS.map((c) => (
                          <option key={c.key} value={c.key}>
                            {lang === "fr" ? c.labelFr : c.labelEn}
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        min={1}
                        max={1000}
                        value={newItemQty}
                        onChange={(e) => setNewItemQty(e.target.value)}
                        aria-label="Quantity"
                        className="tabular-mono w-20 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs dark:border-dark-border dark:bg-dark-surface"
                      />
                      <button
                        type="button"
                        onClick={addItemToForm}
                        className="inline-flex items-center gap-1 rounded-lg bg-forest-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-forest-950 cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Add
                      </button>
                    </div>

                    {needForm.expectedItems.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {needForm.expectedItems.map((it) => {
                          const preset = COMMODITY_PRESETS.find(
                            (p) => p.key === it.item
                          );
  return (
                            <span
                              key={it.item}
                              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 py-1 text-[11px] font-semibold dark:border-dark-border dark:bg-dark-surface"
                            >
                              <span className="tabular-mono font-bold text-forest-800 dark:text-emerald-400">
                                {it.qty}×
                              </span>
                              <span>
                                {preset
                                  ? lang === "fr"
                                    ? preset.labelFr
                                    : preset.labelEn
                                  : it.item}
                              </span>
                              <button
                                type="button"
                                onClick={() => removeItemFromForm(it.item)}
                                aria-label={`Remove ${it.item}`}
                                className="text-ink-500 hover:text-status-flagged cursor-pointer"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={postingNeed}
                    aria-busy={postingNeed}
                    className="pressable inline-flex w-full items-center justify-center gap-2 rounded-full bg-forest-900 px-5 py-3 text-xs font-bold text-white hover:bg-forest-950 disabled:cursor-wait disabled:opacity-90 cursor-pointer"
                  >
                    {postingNeed ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin text-sunburst" />
                        <span>{lang === "fr" ? "Publication…" : "Publishing…"}</span>
                      </>
                    ) : editingNeedId ? (
                      lang === "fr" ? (
                        "Enregistrer les Modifications"
                      ) : (
                        "Save Changes"
                      )
                    ) : lang === "fr" ? (
                      "Publier le Besoin"
                    ) : (
                      "Publish Need Request"
                    )}
                  </button>
                </form>

                {/* Existing Organization Needs List with Edit & Delete Controls */}
                <section className="space-y-3">
                  <h3 className="text-sm font-bold text-ink-900 dark:text-white">
                    {lang === "fr"
                      ? `Vos Besoins Enregistrés (${needs.length})`
                      : `Your Organization's Need Requests (${needs.length})`}
                  </h3>
                  {needs.length === 0 ? (
                    <div className="rounded-2xl border border-border bg-surface p-6 text-center text-xs text-ink-500 dark:border-dark-border dark:bg-dark-surface">
                      No Need Requests yet — use the form above to add your first priority need.
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {needs.map((n) => {
                        const isOpen = n.status === "OPEN";
  return (
                          <div
                            key={n.id}
                            className="rounded-2xl border border-border bg-surface p-4 dark:border-dark-border dark:bg-dark-surface"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div>
                                <div className="flex items-center gap-2">
                                  <span className="text-xs font-bold text-ink-900 dark:text-white">
                                    {lang === "fr" ? n.title_fr : n.title_en}
                                  </span>
                                  <StatusPill
                                    status={
                                      n.status === "VERIFIED"
                                        ? "VERIFIED"
                                        : "PENDING"
                                    }
                                    label={n.status}
                                  />
                                </div>
                                <p className="tabular-mono mt-0.5 text-[11px] text-ink-500">
                                  {formatNeedCategory(n.category, lang === "fr")} ·{" "}
                                  {formatXaf(n.target_amount_xaf)}
                                  {(n.estimated_meals ?? 0) > 0
                                    ? ` · ${n.estimated_meals} meals`
                                    : ""}
                                </p>
                                {n.notes && (
                                  <p className="mt-1 text-xs text-ink-500 dark:text-zinc-400">
                                    {n.notes}
                                  </p>
                                )}
                                {n.evidencePhotoUrl && (
                                  /* eslint-disable-next-line @next/next/no-img-element */
                                  <img
                                    src={n.evidencePhotoUrl}
                                    alt={lang === "fr" ? n.title_fr : n.title_en}
                                    className="mt-2 h-28 w-44 rounded-xl border border-border object-cover dark:border-dark-border"
                                  />
                                )}
                              </div>

                              {isOpen ? (
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => startEditNeed(n)}
                                    className="inline-flex items-center gap-1 rounded-full border border-border px-3 py-1 text-[11px] font-semibold hover:bg-surface-sub dark:border-dark-border cursor-pointer"
                                  >
                                    <Pencil className="h-3 w-3" />
                                    {lang === "fr" ? "Modifier" : "Edit"}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteNeed(n.id)}
                                    className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300 cursor-pointer"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                    {lang === "fr" ? "Supprimer" : "Delete"}
                                  </button>
                                </div>
                              ) : (
                                <span className="text-[10px] font-semibold text-ink-500">
                                  Locked ({n.status})
                                </span>
                              )}
                            </div>

                            {Array.isArray(n.expected_items) &&
                              n.expected_items.length > 0 && (
                                <div className="mt-2.5 flex flex-wrap gap-1.5">
                                  {n.expected_items.map((it) => (
                                    <span
                                      key={it.item}
                                      className="tabular-mono rounded-full bg-surface-sub px-2 py-0.5 text-[10px] font-semibold text-ink-500 dark:bg-dark-canvas dark:text-zinc-300"
                                    >
                                      {it.qty}× {it.item}
                                    </span>
                                  ))}
                                </div>
                              )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              </div>
            ) : (
              <>
                {/* Pending Offline Queue Banner */}
                {queued.length > 0 && (
                  <section className="rounded-2xl border border-amber-300 bg-amber-50 p-4 dark:border-amber-900 dark:bg-amber-950/40">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <CloudOff className="h-5 w-5 text-status-review" />
                        <div>
                          <p className="text-xs font-bold text-ink-900 dark:text-white">
                            {t.org.queuedBadge} ({queued.length})
                          </p>
                          <p className="text-[11px] text-ink-500 dark:text-zinc-400">
                            {lang === "fr"
                              ? "Vos photos restent en sécurité sur ce téléphone jusqu'au retour de la connexion."
                              : "Your photos stay safely on this phone until internet returns."}
                          </p>
                        </div>
                      </div>
                      {online && (
                        <button
                          type="button"
                          disabled={syncing}
                          onClick={() => void flushOfflineQueue()}
                          className="inline-flex items-center gap-1.5 rounded-full bg-forest-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-forest-950 cursor-pointer disabled:opacity-50"
                        >
                          <RefreshCw
                            className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`}
                          />
                          {t.org.syncNow}
                        </button>
                      )}
                    </div>
                  </section>
                )}

                {/* Child Safeguarding Reminder */}
                <div className="flex items-start gap-2.5 rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4 text-xs text-indigo-950 dark:border-indigo-900 dark:bg-indigo-950/40 dark:text-indigo-200">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-status-safeguarding" />
                  <p className="leading-relaxed">{t.org.safeguardingNotice}</p>
                </div>

                {/* 3-Step Mobile-First Capture Form */}
                <form
                  ref={formRef}
                  onSubmit={handleSubmit}
                  className="space-y-5 rounded-2xl border border-border bg-surface p-5 shadow-xs dark:border-dark-border dark:bg-dark-surface"
                >
                  <div>
                    <label
                      htmlFor="need-select"
                      className="block text-xs font-bold text-ink-900 dark:text-white"
                    >
                      {t.org.step1}
                    </label>
                    <select
                      id="need-select"
                      required
                      value={selectedNeedId}
                      onChange={(e) => setSelectedNeedId(e.target.value)}
                      className="mt-2 w-full rounded-xl border border-border bg-canvas px-3.5 py-3 text-sm font-medium text-ink-900 outline-none focus:border-forest-900 dark:border-dark-border dark:bg-dark-canvas dark:text-white"
                    >
                      {needs.length === 0 && (
                        <option value="">
                          {lang === "fr"
                            ? "Aucun besoin actif — créez-en un dans 'Publier un Besoin'"
                            : "No active needs yet — create one in 'Post Need Request'"}
                        </option>
                      )}
                      {needs.map((n) => (
                        <option key={n.id} value={n.id}>
                          {lang === "fr" ? n.title_fr : n.title_en} ·{" "}
                          {formatXaf(n.target_amount_xaf)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <label className="flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-border bg-canvas p-5 text-center transition hover:border-forest-900 dark:border-dark-border dark:bg-dark-canvas cursor-pointer">
                      <Camera className="h-7 w-7 text-forest-900 dark:text-emerald-400" />
                      <span className="text-xs font-bold text-ink-900 dark:text-white">
                        {t.org.step2}
                      </span>
                      <span className="text-[11px] text-ink-500 dark:text-zinc-400">
                        {supplyFile
                          ? supplyFile.name
                          : lang === "fr"
                            ? "Évitez de montrer le visage des enfants"
                            : "Please avoid showing children's faces"}
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        required
                        onChange={(e) =>
                          setSupplyFile(e.target.files?.[0] ?? null)
                        }
                        className="sr-only"
                      />
                    </label>

                    <label className="flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-border bg-canvas p-5 text-center transition hover:border-forest-900 dark:border-dark-border dark:bg-dark-canvas cursor-pointer">
                      <ReceiptText className="h-7 w-7 text-forest-900 dark:text-emerald-400" />
                      <span className="text-xs font-bold text-ink-900 dark:text-white">
                        {t.org.step3}
                      </span>
                      <span className="text-[11px] text-ink-500 dark:text-zinc-400">
                        {receiptFile
                          ? receiptFile.name
                          : lang === "fr"
                            ? "Reçu imprimé ou manuscrit"
                            : "Printed or handwritten receipt"}
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        required
                        onChange={(e) =>
                          setReceiptFile(e.target.files?.[0] ?? null)
                        }
                        className="sr-only"
                      />
                    </label>
                  </div>

                  <button
                    type="submit"
                    disabled={
                      submitting ||
                      !supplyFile ||
                      !receiptFile ||
                      !selectedNeedId
                    }
                    className="flex w-full items-center justify-center gap-2 rounded-full bg-forest-900 px-5 py-3.5 text-sm font-bold text-white shadow-sm transition hover:bg-forest-950 disabled:opacity-50 cursor-pointer"
                  >
                    <UploadCloud className="h-4 w-4 text-emerald-400" />
                    {submitting
                      ? t.org.submitting
                      : online
                        ? t.org.submitOnline
                        : t.org.saveOffline}
                  </button>
                </form>
              </>
            )}

            {/* Live AI Verification Status Tracker */}
            <section className="space-y-3">
              <h2 className="text-sm font-bold text-ink-900 dark:text-white">
                {t.org.recentSubmissions}
              </h2>
              <div className="space-y-3">
                {proofs.map((p) => (
                  <div
                    key={p.id}
                    className="rounded-2xl border border-border bg-surface p-4 dark:border-dark-border dark:bg-dark-surface"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-ink-900 dark:text-white">
                        {lang === "fr"
                          ? p.need_requests?.title_fr
                          : p.need_requests?.title_en}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <StatusPill status={p.audit_status} />
                        <StatusPill status={p.safeguarding_status} />
                      </div>
                    </div>
                    <p className="mt-2 text-xs text-ink-500 dark:text-zinc-400">
                      {lang === "fr" ? p.ai_reasoning_fr : p.ai_reasoning_en}
                    </p>
                    {p.reviewed_notes && (
                      <p className="mt-1.5 rounded-lg bg-surface-sub px-3 py-1.5 text-[11px] font-medium text-ink-900 dark:bg-dark-canvas dark:text-zinc-300">
                        {lang === "fr" ? "Note de l'équipe : " : "Team note: "}
                        {p.reviewed_notes}
                      </p>
                    )}
                    {p.certificate_hash && (
                      <Link
                        href={`/verify/${p.certificate_hash}`}
                        className="mt-2.5 inline-flex items-center gap-1 text-xs font-bold text-forest-900 hover:underline dark:text-emerald-400"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {t.ledger.viewCertificate}
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </Link>
                    )}
                  </div>
                ))}
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
