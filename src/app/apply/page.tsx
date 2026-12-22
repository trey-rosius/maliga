"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import {
  Building2,
  ShieldCheck,
  Lock,
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  Landmark,
  Plus,
  Trash2,
  MailCheck,
  BellRing,
  Clock,
  RefreshCw,
  FileText,
  Store,
  ChevronDown,
  ChevronUp,
  Loader2,
} from "lucide-react";
import { useApp } from "@/components/providers";
import { getBrowserBackend } from "@/lib/amplify-browser";
import {
  NEED_CATEGORIES,
  isFoodNeedCategory,
  suggestsAreaPhoto,
  type NeedCategory,
} from "@/lib/need-categories";

export default function ApplyOrganizationPage() {
  const { lang, actor } = useApp();
  const isFr = lang === "fr";

  const [orgName, setOrgName] = useState("");
  const [orgType, setOrgType] = useState<
    | "CHILDRENS_HOME"
    | "COMMUNITY_KITCHEN"
    | "COMMUNITY"
    | "EVENT_ORGANIZER"
    | "LOCAL_NGO"
    | "SCHOOL_PROGRAM"
  >("CHILDRENS_HOME");
  const [policyPack, setPolicyPack] = useState<
    "CHILD_SAFEGUARDING_FOOD" | "EVENT_SPONSORSHIP" | "COMMUNITY_MILESTONE"
  >("CHILD_SAFEGUARDING_FOOD");
  const [regionPublic, setRegionPublic] = useState("Douala, Littoral");
  const [beneficiaryCount, setBeneficiaryCount] = useState("45");

  const [directorNamePrivate, setDirectorNamePrivate] = useState("");
  const [directorPhonePrivate, setDirectorPhonePrivate] = useState("");
  const [streetAddressPrivate, setStreetAddressPrivate] = useState("");
  const [legalDocType, setLegalDocType] = useState<
    "MINAS_ACCORD" | "ARRETE" | "ASSOCIATION_DECLARATION" | "OTHER" | ""
  >("MINAS_ACCORD");
  const [legalRegistrationNumber, setLegalRegistrationNumber] = useState("");
  const [legalDocFileName, setLegalDocFileName] = useState<string | null>(null);
  const [legalDocBase64, setLegalDocBase64] = useState("");
  const [legalDocMimeType, setLegalDocMimeType] = useState("");
  const [email, setEmail] = useState("");

  // Preferred Payout Route: Vetted Wholesale Supplier (Grossiste) vs Direct Org Account
  const [preferredPayoutRoute, setPreferredPayoutRoute] = useState<
    "WHOLESALE_SUPPLIER" | "DIRECT_ORG_ACCOUNT"
  >("WHOLESALE_SUPPLIER");
  const [preferredSupplierName, setPreferredSupplierName] = useState("");
  const [preferredSupplierPhone, setPreferredSupplierPhone] = useState("");
  const [showBackupOrgAccounts, setShowBackupOrgAccounts] = useState(false);

  // Direct Non-Custodial Receiving Details (Mobile Money & Bank)
  const [momoProvider, setMomoProvider] = useState<
    "MTN_MOMO" | "ORANGE_MONEY" | "BOTH" | "OTHER"
  >("MTN_MOMO");
  const [momoNumber, setMomoNumber] = useState("");
  const [momoAccountName, setMomoAccountName] = useState("");
  const [bankName, setBankName] = useState("");
  const [bankAccountHolder, setBankAccountHolder] = useState("");
  const [bankAccountNumber, setBankAccountNumber] = useState("");
  const [bankSwiftCode, setBankSwiftCode] = useState("");
  const [paymentInstructions, setPaymentInstructions] = useState("");

  const [initialNeeds, setInitialNeeds] = useState<
    Array<{
      id: string;
      title: string;
      category: NeedCategory;
      targetAmountXaf: string;
      estimatedMeals: string;
      notes: string;
    }>
  >([
    {
      id: "need-1",
      title: "",
      category: "FOOD_SUPPLIES",
      targetAmountXaf: "150000",
      estimatedMeals: "1000",
      notes: "",
    },
  ]);

  function addRequirementRow() {
    if (initialNeeds.length >= 10) return;
    setInitialNeeds((prev) => [
      ...prev,
      {
        id: `need-${Date.now()}-${prev.length + 1}`,
        title: "",
        category: "FOOD_SUPPLIES",
        targetAmountXaf: "100000",
        estimatedMeals: "500",
        notes: "",
      },
    ]);
  }

  function handleLegalDocChange(file: File | null) {
    if (!file) {
      setLegalDocFileName(null);
      setLegalDocBase64("");
      setLegalDocMimeType("");
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      setError(
        isFr
          ? "Le document légal doit faire moins de 4 Mo."
          : "Legal document must be under 4 MB."
      );
      return;
    }
    setLegalDocFileName(file.name);
    setLegalDocMimeType(file.type || "image/jpeg");
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setLegalDocBase64(reader.result);
      }
    };
    reader.readAsDataURL(file);
  }

  function updateRequirementRow(
    id: string,
    patch: Partial<(typeof initialNeeds)[number]>
  ) {
    setInitialNeeds((prev) =>
      prev.map((row) => (row.id === id ? { ...row, ...patch } : row))
    );
  }

  function removeRequirementRow(id: string) {
    setInitialNeeds((prev) => prev.filter((row) => row.id !== id));
  }

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submittedOrg, setSubmittedOrg] = useState<{
    orgName: string;
    email: string;
    emailSent: boolean;
  } | null>(null);
  const [resendingEmail, setResendingEmail] = useState(false);
  const [resendNote, setResendNote] = useState<string | null>(null);

  const confirmDialogRef = useRef<HTMLDialogElement>(null);
  const confirmTitleId = useId();

  useEffect(() => {
    const dialog = confirmDialogRef.current;
    if (!dialog) return;
    if (submittedOrg && !dialog.open) dialog.showModal();
    else if (!submittedOrg && dialog.open) dialog.close();
  }, [submittedOrg]);

  async function handleResendConfirmation() {
    if (!submittedOrg) return;
    setResendingEmail(true);
    setResendNote(null);
    try {
      const backend = getBrowserBackend();
      const res = await backend.auth.emailOtp.sendVerificationOtp({
        email: submittedOrg.email,
      });
      if (res.error) {
        setResendNote(
          res.error.message ||
            (isFr
              ? "Veuillez patienter 60 secondes avant de renvoyer un code."
              : "Please wait 60 seconds before requesting another code.")
        );
      } else {
        setResendNote(
          isFr
            ? `Nouveau code à 6 chiffres envoyé à ${submittedOrg.email}.`
            : `Fresh 6-digit code sent to ${submittedOrg.email}.`
        );
      }
    } finally {
      setResendingEmail(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    const cleanEmail = email.trim().toLowerCase();
    const cleanOrgName = orgName.trim();

    try {
      const res = await fetch("/api/organizations/apply", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          orgName: cleanOrgName,
          orgType,
          policyPack,
          regionPublic: regionPublic.trim(),
          beneficiaryCount: Number(beneficiaryCount) || 1,
          preferredLang: lang,
          directorNamePrivate: directorNamePrivate.trim(),
          directorPhonePrivate: directorPhonePrivate.trim(),
          streetAddressPrivate: streetAddressPrivate.trim(),
          legalDocType,
          legalRegistrationNumber: legalRegistrationNumber.trim(),
          legalDocBase64,
          legalDocMimeType,
          email: cleanEmail,
          preferredPayoutRoute,
          preferredSupplierName: preferredSupplierName.trim(),
          preferredSupplierPhone: preferredSupplierPhone.trim(),
          momoProvider,
          momoNumber: momoNumber.trim(),
          momoAccountName: momoAccountName.trim(),
          bankName: bankName.trim(),
          bankAccountHolder: bankAccountHolder.trim(),
          bankAccountNumber: bankAccountNumber.trim(),
          bankSwiftCode: bankSwiftCode.trim(),
          paymentInstructions: paymentInstructions.trim(),
          initialNeeds: initialNeeds
            .filter((n) => n.title.trim().length >= 4)
            .map((n) => ({
              title: n.title.trim(),
              category: n.category,
              targetAmountXaf: Number(n.targetAmountXaf) || 50000,
              estimatedMeals: Number(n.estimatedMeals) || 0,
              notes: n.notes.trim(),
            })),
        }),
      });

      const payload = (await res.json().catch(() => ({}))) as {
        error?: string;
      };

      if (!res.ok) {
        setError(payload.error || "Unable to submit organization application.");
        return;
      }

      // Send passwordless 6-digit OTP email code so director can confirm email & sign in
      let emailSent = false;
      try {
        const backend = getBrowserBackend();
        const verifyRes = await backend.auth.emailOtp.sendVerificationOtp({
          email: cleanEmail,
        });
        emailSent = !verifyRes.error;
      } catch {
        emailSent = false;
      }

      setSubmittedOrg({
        orgName: cleanOrgName,
        email: cleanEmail,
        emailSent,
      });
    } catch {
      setError("Network error while submitting your application.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex flex-1 flex-col">
      <main className="mx-auto w-full max-w-4xl flex-1 space-y-6 px-4 py-8 sm:px-6">
        {/* Hero Header */}
        <section className="rounded-2xl border border-border bg-surface p-6 shadow-xs dark:border-dark-border dark:bg-dark-surface sm:p-8">
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-forest-900 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300">
            <Building2 className="h-3.5 w-3.5 text-emerald-600" />
            {isFr
              ? "PORTAIL D'INSCRIPTION · ORPHELINATS & STRUCTURES LOCALES"
              : "GRASSROOTS ONBOARDING · ORPHANAGES & LOCAL ORGANIZATIONS"}
          </div>

          <h1 className="mt-3 text-2xl font-bold tracking-tight text-ink-900 dark:text-white sm:text-3xl">
            {isFr
              ? "Inscrivez votre structure et obtenez votre vérification Maliga."
              : "Register your organization and get verified on Maliga."}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-ink-500 dark:text-zinc-400">
            {isFr
              ? "Rejoignez le registre vérifié pour recevoir des dons directs sans intermédiaires (Mobile Money, virement bancaire ou paiement fournisseur) et prouver chaque livraison grâce à notre audit IA respectueux de la protection de l'enfance."
              : "Join our vetted directory to receive 100% direct funding via Mobile Money, bank transfer, or supplier payment—and turn every supply delivery into a child-safe, verifiable Proof of Delivery certificate."}
          </p>

          {/* 3-Step Vetting Process Overview */}
          <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
            {[
              {
                step: "01",
                title: isFr ? "Soumettre le dossier" : "Submit Application",
                desc: isFr
                  ? "Profil public (ville uniquement) + coordonnées privées du responsable."
                  : "Public city/region profile + private director contact for vetting.",
              },
              {
                step: "02",
                title: isFr ? "Vérification Trust Ops" : "Trust Ops Vetting",
                desc: isFr
                  ? "Contrôle téléphonique rapide et validation avant publication."
                  : "Quick director identity & phone check before going live.",
              },
              {
                step: "03",
                title: isFr ? "Dons Directs & Preuves IA" : "Direct Funding & AI Proofs",
                desc: isFr
                  ? "Publiez vos besoins et capturez vos preuves même hors-ligne."
                  : "Publish Needs and submit delivery proofs online or offline.",
              },
            ].map((item) => (
              <div
                key={item.step}
                className="rounded-xl border border-border bg-canvas p-4 dark:border-dark-border dark:bg-dark-canvas"
              >
                <span className="tabular-mono text-xs font-bold text-forest-800 dark:text-emerald-400">
                  STEP {item.step}
                </span>
                <p className="mt-1 text-xs font-bold text-ink-900 dark:text-white">
                  {item.title}
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-ink-500 dark:text-zinc-400">
                  {item.desc}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Registration Form */}
        <form onSubmit={handleSubmit} className="space-y-6">
          {/* Section 1: Public Profile */}
          <section className="space-y-4 rounded-2xl border border-border bg-surface p-6 dark:border-dark-border dark:bg-dark-surface">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-forest-900 dark:text-emerald-400" />
              <h2 className="text-sm font-bold text-ink-900 dark:text-white">
                {isFr
                  ? "1. Profil Public de la Structure (Visible après validation)"
                  : "1. Public Directory Profile (Visible only after verification)"}
              </h2>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold">
                  {isFr ? "Nom de la structure / orphelinat" : "Organization / Orphanage Name"}
                </label>
                <input
                  required
                  minLength={3}
                  placeholder="e.g. Orphelinat Espoir d'Akwa"
                  value={orgName}
                  onChange={(e) => setOrgName(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-border bg-canvas px-3.5 py-2.5 text-sm dark:border-dark-border dark:bg-dark-canvas"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold">
                  {isFr ? "Catégorie de structure" : "Organization Type"}
                </label>
                <select
                  value={orgType}
                  onChange={(e) => {
                    const next = e.target.value as typeof orgType;
                    setOrgType(next);
                    if (next === "EVENT_ORGANIZER") {
                      setPolicyPack("EVENT_SPONSORSHIP");
                    } else if (next === "COMMUNITY") {
                      setPolicyPack("COMMUNITY_MILESTONE");
                    } else if (
                      next === "CHILDRENS_HOME" ||
                      next === "COMMUNITY_KITCHEN"
                    ) {
                      setPolicyPack("CHILD_SAFEGUARDING_FOOD");
                    }
                  }}
                  className="mt-1 w-full rounded-xl border border-border bg-canvas px-3.5 py-2.5 text-sm dark:border-dark-border dark:bg-dark-canvas"
                >
                  <option value="CHILDRENS_HOME">
                    {isFr ? "Orphelinat / Foyer d'Enfants" : "Children's Home / Orphanage"}
                  </option>
                  <option value="COMMUNITY_KITCHEN">
                    {isFr ? "Cantine Solidaire" : "Community Kitchen"}
                  </option>
                  <option value="EVENT_ORGANIZER">
                    {isFr ? "Organisateur d'Événements / Meetup" : "Community Event / Meetup Organizer"}
                  </option>
                  <option value="COMMUNITY">
                    {isFr ? "Association / Projet Diaspora / Club" : "Community Association / Diaspora Project"}
                  </option>
                  <option value="SCHOOL_PROGRAM">
                    {isFr ? "Programme Scolaire" : "School Program"}
                  </option>
                  <option value="LOCAL_NGO">
                    {isFr ? "ONG Locale" : "Local NGO"}
                  </option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold">
                  {isFr
                    ? "Pack de règles de vérification IA & confidentialité carte"
                    : "AI Verification Policy Pack & Map Privacy Rule"}
                </label>
                <div className="mt-2 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  {(
                    [
                      {
                        id: "CHILD_SAFEGUARDING_FOOD",
                        titleEn: "Child Safety & Food",
                        titleFr: "Protection & Vivres",
                        subEn: "Minor quarantine · XAF price bands · City cluster pin",
                        subFr: "Quarantaine mineurs · Prix XAF · Zone de ville",
                      },
                      {
                        id: "EVENT_SPONSORSHIP",
                        titleEn: "Event Sponsorship",
                        titleFr: "Parrainage Événement",
                        subEn: "Invoice vs setup photo · Exact venue map pin",
                        subFr: "Facture vs salle · Lieu exact sur carte",
                      },
                      {
                        id: "COMMUNITY_MILESTONE",
                        titleEn: "Community Milestone",
                        titleFr: "Projet Communautaire",
                        subEn: "Contractor receipts · Progress photos · Neighborhood pin",
                        subFr: "Factures travaux · Photos jalons · Quartier",
                      },
                    ] as const
                  ).map((pack) => {
                    const active = policyPack === pack.id;
                    return (
                      <button
                        key={pack.id}
                        type="button"
                        onClick={() => setPolicyPack(pack.id)}
                        className={`rounded-xl border p-3 text-left transition cursor-pointer ${
                          active
                            ? "border-forest-900 bg-sunburst-soft/60 dark:border-sunburst dark:bg-amber-950/40"
                            : "border-border bg-canvas hover:bg-surface-sub dark:border-dark-border dark:bg-dark-canvas"
                        }`}
                      >
                        <p className="text-xs font-bold text-ink-900 dark:text-white">
                          {isFr ? pack.titleFr : pack.titleEn}
                        </p>
                        <p className="mt-0.5 text-[11px] leading-snug text-ink-500 dark:text-zinc-400">
                          {isFr ? pack.subFr : pack.subEn}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold">
                  {isFr
                    ? "Nombre de bénéficiaires / enfants pris en charge"
                    : "Estimated Beneficiaries / Children Served"}
                </label>
                <input
                  type="number"
                  required
                  min={1}
                  value={beneficiaryCount}
                  onChange={(e) => setBeneficiaryCount(e.target.value)}
                  className="tabular-mono mt-1 w-full rounded-xl border border-border bg-canvas px-3.5 py-2.5 text-sm dark:border-dark-border dark:bg-dark-canvas"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold">
                  {isFr
                    ? "Ville & Région UNIQUEMENT (ne jamais mettre l'adresse exacte ici)"
                    : "City & Region ONLY (Never put exact street address here)"}
                </label>
                <input
                  required
                  placeholder="e.g. Douala, Littoral  or  Yaoundé, Centre"
                  value={regionPublic}
                  onChange={(e) => setRegionPublic(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-border bg-canvas px-3.5 py-2.5 text-sm dark:border-dark-border dark:bg-dark-canvas"
                />
              </div>
            </div>
          </section>

          {/* Section 2: Private Director Contact + Better Auth Credentials */}
          <section className="space-y-4 rounded-2xl border border-indigo-200 bg-surface p-6 dark:border-indigo-900/70 dark:bg-dark-surface">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <Lock className="h-5 w-5 text-status-safeguarding" />
                <div>
                  <h2 className="text-sm font-bold text-ink-900 dark:text-white">
                    {isFr
                      ? "2. Contact Privé du Responsable & Connexion"
                      : "2. Private Director Contact & Login"}
                  </h2>
                  <p className="text-xs text-ink-500 dark:text-zinc-400">
                    {isFr
                      ? "Strictement confidentiel — uniquement utilisé par notre équipe pour vérifier votre structure."
                      : "Strictly private — used only by our team to verify your home, never shown publicly."}
                  </p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold">
                  {isFr ? "Nom complet du Directeur / Responsable" : "Director Full Name"}
                </label>
                <input
                  required
                  minLength={2}
                  value={directorNamePrivate}
                  onChange={(e) => setDirectorNamePrivate(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-border bg-canvas px-3.5 py-2.5 text-sm dark:border-dark-border dark:bg-dark-canvas"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold">
                  {isFr ? "Téléphone / WhatsApp (Privé)" : "Director Phone / WhatsApp (Private)"}
                </label>
                <input
                  required
                  minLength={6}
                  placeholder="+237 6XX XX XX XX"
                  value={directorPhonePrivate}
                  onChange={(e) => setDirectorPhonePrivate(e.target.value)}
                  className="tabular-mono mt-1 w-full rounded-xl border border-border bg-canvas px-3.5 py-2.5 text-sm dark:border-dark-border dark:bg-dark-canvas"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold">
                  {isFr
                    ? "Adresse physique exacte (strictement privée — uniquement pour Trust Ops)"
                    : "Physical Street Address (Strictly private — Trust Ops vetting only)"}
                </label>
                <input
                  required
                  minLength={4}
                  placeholder="Quartier, repère, rue..."
                  value={streetAddressPrivate}
                  onChange={(e) => setStreetAddressPrivate(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-border bg-canvas px-3.5 py-2.5 text-sm dark:border-dark-border dark:bg-dark-canvas"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold">
                  {isFr ? "E-mail de connexion (sans mot de passe)" : "Login Email (Passwordless)"}
                </label>
                <input
                  type="email"
                  required
                  autoComplete="email"
                  placeholder="director@yourhome.org"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-border bg-canvas px-3.5 py-2.5 text-sm dark:border-dark-border dark:bg-dark-canvas"
                />
                <p className="mt-1 text-[11px] text-ink-500 dark:text-zinc-400">
                  {isFr
                    ? "Aucun mot de passe requis : vous vous connecterez à tout moment avec un code à 6 chiffres envoyé à cet e-mail."
                    : "No password needed — you'll sign in anytime using a 6-digit code sent to this email."}
                </p>
              </div>
            </div>

            {/* Legal / Vetting Document Upload (MINAS Accord, Arrêté, Association Declaration) */}
            <div className="mt-4 space-y-3 rounded-xl border border-indigo-200/70 bg-canvas p-4 dark:border-indigo-900/50 dark:bg-dark-canvas">
              <div className="flex items-start gap-2">
                <FileText className="mt-0.5 h-4 w-4 shrink-0 text-status-safeguarding" />
                <div>
                  <p className="text-xs font-bold text-ink-900 dark:text-white">
                    {isFr
                      ? "Document légal / Agrément MINAS (Optionnel — accélère la validation)"
                      : "Legal Vetting Document — MINAS Accord, Arrêté, or Association Declaration (Optional)"}
                  </p>
                  <p className="text-[11px] text-ink-500 dark:text-zinc-400">
                    {isFr
                      ? "Stocké en privé pour Trust Ops uniquement. L'IA extrait automatiquement le numéro d'enregistrement."
                      : "Stored privately for Trust Ops vetting only. Our AI extracts your registration number automatically."}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold">
                    {isFr ? "Type de document" : "Document Type"}
                  </label>
                  <select
                    value={legalDocType}
                    onChange={(e) =>
                      setLegalDocType(e.target.value as typeof legalDocType)
                    }
                    className="mt-1 w-full rounded-xl border border-border bg-surface px-3 py-2 text-xs dark:border-dark-border dark:bg-dark-surface"
                  >
                    <option value="MINAS_ACCORD">
                      MINAS Accord de Principe
                    </option>
                    <option value="ARRETE">Arrêté / Authorization</option>
                    <option value="ASSOCIATION_DECLARATION">
                      Récépissé / Association Declaration
                    </option>
                    <option value="OTHER">Other Official Document</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold">
                    {isFr
                      ? "N° d'enregistrement (Optionnel)"
                      : "Registration Number (Optional)"}
                  </label>
                  <input
                    placeholder="e.g. N° 0142/MINAS/SG/DSO"
                    value={legalRegistrationNumber}
                    onChange={(e) => setLegalRegistrationNumber(e.target.value)}
                    className="tabular-mono mt-1 w-full rounded-xl border border-border bg-surface px-3 py-2 text-xs dark:border-dark-border dark:bg-dark-surface"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-dashed border-border bg-surface px-3.5 py-2.5 text-xs hover:border-forest-900/40 dark:border-dark-border dark:bg-dark-surface">
                    <span className="truncate font-medium text-ink-600 dark:text-zinc-300">
                      {legalDocFileName
                        ? `✓ ${legalDocFileName}`
                        : isFr
                          ? "Joindre une photo ou un PDF du document (4 Mo max)…"
                          : "Attach scan / photo or PDF of MINAS Accord / Arrêté (max 4 MB)…"}
                    </span>
                    <span className="shrink-0 rounded-full bg-surface-sub px-3 py-1 text-[11px] font-bold text-ink-900 dark:bg-dark-canvas dark:text-white">
                      {isFr ? "Choisir" : "Choose File"}
                    </span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,application/pdf"
                      onChange={(e) =>
                        handleLegalDocChange(e.target.files?.[0] ?? null)
                      }
                      className="sr-only"
                    />
                  </label>
                </div>
              </div>
            </div>
          </section>

          {/* Section 3: Preferred Payout Route & Receiving Details */}
          <section className="space-y-4 rounded-2xl border border-emerald-200 bg-surface p-6 dark:border-emerald-900/70 dark:bg-dark-surface">
            <div className="flex items-center gap-2">
              <Landmark className="h-5 w-5 text-forest-900 dark:text-emerald-400" />
              <div>
                <h2 className="text-sm font-bold text-ink-900 dark:text-white">
                  {isFr
                    ? "3. Circuit de paiement préféré (Fournisseur Grossiste ou Compte Foyer)"
                    : "3. Preferred Payout Route & Receiving Details"}
                </h2>
                <p className="text-xs text-ink-500 dark:text-zinc-400">
                  {isFr
                    ? "Choisissez comment les donateurs règlent vos vivres (0 % de frais, jamais détenu par Maliga)."
                    : "Choose how donors fund your supplies (0% fees; Maliga never touches funds)."}
                </p>
              </div>
            </div>

            {/* Preferred Payout Route Toggle */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setPreferredPayoutRoute("WHOLESALE_SUPPLIER")}
                className={`flex items-start gap-3 rounded-xl border p-4 text-left transition cursor-pointer ${
                  preferredPayoutRoute === "WHOLESALE_SUPPLIER"
                    ? "border-forest-900 bg-sunburst-soft/70 ring-1 ring-forest-900 dark:border-sunburst dark:bg-amber-950/35"
                    : "border-border bg-canvas hover:border-forest-900/40 dark:border-dark-border dark:bg-dark-canvas"
                }`}
              >
                <Store className="mt-0.5 h-5 w-5 shrink-0 text-forest-900 dark:text-sunburst" />
                <div>
                  <span className="flex items-center gap-1.5 text-xs font-bold text-ink-900 dark:text-white">
                    {isFr
                      ? "Fournisseur Grossiste vérifié"
                      : "Vetted Wholesale Supplier (Grossiste)"}
                    <span className="rounded-full bg-forest-900 px-2 py-0.5 text-[9px] font-bold text-sunburst">
                      {isFr ? "Recommandé" : "Recommended"}
                    </span>
                  </span>
                  <p className="mt-1 text-[11px] text-ink-500 dark:text-zinc-400">
                    {isFr
                      ? "Les donateurs paient directement votre grossiste (ex. Marché Mboppi) pour éliminer la manipulation d'espèces."
                      : "Donors pay your local food wholesaler directly—eliminating cash-handling risk."}
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setPreferredPayoutRoute("DIRECT_ORG_ACCOUNT")}
                className={`flex items-start gap-3 rounded-xl border p-4 text-left transition cursor-pointer ${
                  preferredPayoutRoute === "DIRECT_ORG_ACCOUNT"
                    ? "border-forest-900 bg-sunburst-soft/70 ring-1 ring-forest-900 dark:border-sunburst dark:bg-amber-950/35"
                    : "border-border bg-canvas hover:border-forest-900/40 dark:border-dark-border dark:bg-dark-canvas"
                }`}
              >
                <Landmark className="mt-0.5 h-5 w-5 shrink-0 text-forest-900 dark:text-sunburst" />
                <div>
                  <span className="block text-xs font-bold text-ink-900 dark:text-white">
                    {isFr
                      ? "Compte MoMo / Banque de l'organisation"
                      : "Verified Organization MoMo / Bank"}
                  </span>
                  <p className="mt-1 text-[11px] text-ink-500 dark:text-zinc-400">
                    {isFr
                      ? "Transfert direct Mobile Money ou virement bancaire sur le compte vérifié de votre foyer."
                      : "Direct Mobile Money or bank transfer into your verified organization account."}
                  </p>
                </div>
              </button>
            </div>

            {preferredPayoutRoute === "WHOLESALE_SUPPLIER" && (
              <div className="space-y-3 rounded-xl border border-border bg-canvas p-4 dark:border-dark-border dark:bg-dark-canvas">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold">
                      {isFr
                        ? "Nom du Fournisseur / Grossiste local"
                        : "Preferred Wholesale Supplier / Market Vendor"}
                    </label>
                    <input
                      placeholder="e.g. Éts Mbarga & Fils — Marché Mboppi"
                      value={preferredSupplierName}
                      onChange={(e) => setPreferredSupplierName(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-border bg-surface px-3.5 py-2.5 text-sm dark:border-dark-border dark:bg-dark-surface"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold">
                      {isFr
                        ? "Téléphone / MoMo du Grossiste"
                        : "Supplier MoMo / Merchant Phone"}
                    </label>
                    <input
                      placeholder="+237 6XX XX XX XX"
                      value={preferredSupplierPhone}
                      onChange={(e) => setPreferredSupplierPhone(e.target.value)}
                      className="tabular-mono mt-1 w-full rounded-xl border border-border bg-surface px-3.5 py-2.5 text-sm dark:border-dark-border dark:bg-dark-surface"
                    />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setShowBackupOrgAccounts((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-forest-900 hover:text-tangerine dark:text-sunburst cursor-pointer"
                >
                  {showBackupOrgAccounts ? (
                    <ChevronUp className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" />
                  )}
                  {showBackupOrgAccounts
                    ? isFr
                      ? "Masquer le compte MoMo / Banque de secours de l'organisation"
                      : "Hide backup organization MoMo / Bank account"
                    : isFr
                      ? "Ajouter un compte MoMo / Banque de secours pour l'organisation (optionnel)"
                      : "Add backup organization MoMo / Bank account (optional)"}
                </button>
              </div>
            )}

            {(preferredPayoutRoute === "DIRECT_ORG_ACCOUNT" ||
              showBackupOrgAccounts) && (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-semibold">
                  {isFr ? "Opérateur Mobile Money" : "Mobile Money Provider"}
                </label>
                <select
                  value={momoProvider}
                  onChange={(e) =>
                    setMomoProvider(e.target.value as typeof momoProvider)
                  }
                  className="mt-1 w-full rounded-xl border border-border bg-canvas px-3.5 py-2.5 text-sm dark:border-dark-border dark:bg-dark-canvas"
                >
                  <option value="MTN_MOMO">MTN Mobile Money (MoMo)</option>
                  <option value="ORANGE_MONEY">Orange Money</option>
                  <option value="BOTH">MTN MoMo & Orange Money</option>
                  <option value="OTHER">Other Mobile Wallet</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold">
                  {isFr ? "Numéro Mobile Money" : "Mobile Money Number"}
                </label>
                <input
                  placeholder="+237 6XX XX XX XX"
                  value={momoNumber}
                  onChange={(e) => setMomoNumber(e.target.value)}
                  className="tabular-mono mt-1 w-full rounded-xl border border-border bg-canvas px-3.5 py-2.5 text-sm dark:border-dark-border dark:bg-dark-canvas"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold">
                  {isFr ? "Nom du Compte MoMo" : "Registered MoMo Account Name"}
                </label>
                <input
                  placeholder="e.g. FOYER ESPOIR BONABERI"
                  value={momoAccountName}
                  onChange={(e) => setMomoAccountName(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-border bg-canvas px-3.5 py-2.5 text-sm dark:border-dark-border dark:bg-dark-canvas"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold">
                  {isFr ? "Nom de la Banque" : "Bank Name"}
                </label>
                <input
                  placeholder="e.g. Afriland First Bank / UBA / SGBC"
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-border bg-canvas px-3.5 py-2.5 text-sm dark:border-dark-border dark:bg-dark-canvas"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold">
                  {isFr ? "Titulaire du Compte Bancaire" : "Bank Account Holder"}
                </label>
                <input
                  placeholder="Association / Foundation Legal Name"
                  value={bankAccountHolder}
                  onChange={(e) => setBankAccountHolder(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-border bg-canvas px-3.5 py-2.5 text-sm dark:border-dark-border dark:bg-dark-canvas"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold">
                  {isFr ? "Numéro de Compte / RIB / IBAN" : "Account Number / RIB / IBAN"}
                </label>
                <input
                  placeholder="10005-00001-..."
                  value={bankAccountNumber}
                  onChange={(e) => setBankAccountNumber(e.target.value)}
                  className="tabular-mono mt-1 w-full rounded-xl border border-border bg-canvas px-3.5 py-2.5 text-sm dark:border-dark-border dark:bg-dark-canvas"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold">
                  SWIFT / BIC (Optional)
                </label>
                <input
                  placeholder="CCEICMCX"
                  value={bankSwiftCode}
                  onChange={(e) => setBankSwiftCode(e.target.value)}
                  className="tabular-mono mt-1 w-full rounded-xl border border-border bg-canvas px-3.5 py-2.5 text-sm dark:border-dark-border dark:bg-dark-canvas"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold">
                  {isFr
                    ? "Instructions de transfert pour les donateurs (Optionnel)"
                    : "Transfer Memo / Supplier Instructions (Optional)"}
                </label>
                <input
                  placeholder={
                    isFr
                      ? "ex. Préciser 'Maliga' en motif du virement ou paiement fournisseur..."
                      : "e.g. Include 'Maliga' in transfer memo or pay market vendor directly"
                  }
                  value={paymentInstructions}
                  onChange={(e) => setPaymentInstructions(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-border bg-canvas px-3.5 py-2.5 text-sm dark:border-dark-border dark:bg-dark-canvas"
                />
              </div>
              </div>
            )}
          </section>

          {/* Section 4: Optional Priority Requirements (Single-Language Auto-Translated, Single Add Button) */}
          <section className="space-y-4 rounded-2xl border border-border bg-surface p-6 dark:border-dark-border dark:bg-dark-surface">
            <div className="flex items-start gap-2">
              <ClipboardList className="mt-0.5 h-5 w-5 shrink-0 text-forest-900 dark:text-emerald-400" />
              <div>
                <h2 className="text-sm font-bold text-ink-900 dark:text-white">
                  {isFr
                    ? "4. Besoins prioritaires (Optionnel — publiés dès validation)"
                    : "4. Priority Requirements (Optional — published once verified)"}
                </h2>
                <p className="text-xs text-ink-500 dark:text-zinc-400">
                  {isFr
                    ? "Écrivez dans votre langue (français ou anglais) : Maliga traduit automatiquement l'autre langue pour les donateurs internationaux."
                    : "Write in English or French—Maliga automatically translates the second language for international donors on save."}
                </p>
              </div>
            </div>

            <div className="space-y-3">
              {initialNeeds.map((req, idx) => (
                <div
                  key={req.id}
                  className="space-y-3 rounded-xl border border-border bg-canvas/70 p-4 dark:border-dark-border dark:bg-dark-canvas/60"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="tabular-mono text-[11px] font-bold uppercase tracking-wider text-forest-900 dark:text-emerald-400">
                      {isFr ? `Besoin #${idx + 1}` : `Requirement #${idx + 1}`}
                    </span>
                    {initialNeeds.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeRequirementRow(req.id)}
                        className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold text-rose-600 transition hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40 cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" />
                        {isFr ? "Retirer" : "Remove"}
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold">
                        {isFr
                          ? "Titre du besoin (Français ou Anglais — traduction auto)"
                          : "Requirement Title (English or French — auto-translated)"}
                      </label>
                      <input
                        placeholder={
                          idx === 0
                            ? isFr
                              ? "ex. Réapprovisionnement mensuel riz et huile"
                              : "e.g. Monthly Rice & Vegetable Oil Restock"
                            : isFr
                              ? "ex. Réparation de la toiture du dortoir"
                              : "e.g. Dormitory Roof Leak Repair (12 zinc sheets)"
                        }
                        value={req.title}
                        onChange={(e) =>
                          updateRequirementRow(req.id, {
                            title: e.target.value,
                          })
                        }
                        className="mt-1 w-full rounded-xl border border-border bg-surface px-3.5 py-2.5 text-sm dark:border-dark-border dark:bg-dark-surface"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold">
                        {isFr ? "Catégorie" : "Category"}
                      </label>
                      <select
                        value={req.category}
                        onChange={(e) => {
                          const nextCat = e.target.value as NeedCategory;
                          updateRequirementRow(req.id, {
                            category: nextCat,
                            ...(isFoodNeedCategory(nextCat)
                              ? {}
                              : { estimatedMeals: "0" }),
                          });
                        }}
                        className="mt-1 w-full rounded-xl border border-border bg-surface px-3.5 py-2.5 text-sm dark:border-dark-border dark:bg-dark-surface"
                      >
                        {NEED_CATEGORIES.map((c) => (
                          <option key={c.value} value={c.value}>
                            {isFr ? c.labelFr : `${c.labelEn} / ${c.labelFr}`}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold">
                          Target (XAF)
                        </label>
                        <input
                          type="number"
                          min={5000}
                          value={req.targetAmountXaf}
                          onChange={(e) =>
                            updateRequirementRow(req.id, {
                              targetAmountXaf: e.target.value,
                            })
                          }
                          className="tabular-mono mt-1 w-full rounded-xl border border-border bg-surface px-3 py-2.5 text-sm dark:border-dark-border dark:bg-dark-surface"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold">
                          {isFoodNeedCategory(req.category)
                            ? isFr
                              ? "Repas est."
                              : "Est. Meals"
                            : isFr
                              ? "Repas (opt.)"
                              : "Meals (opt.)"}
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={req.estimatedMeals}
                          onChange={(e) =>
                            updateRequirementRow(req.id, {
                              estimatedMeals: e.target.value,
                            })
                          }
                          className="tabular-mono mt-1 w-full rounded-xl border border-border bg-surface px-3 py-2.5 text-sm dark:border-dark-border dark:bg-dark-surface"
                        />
                      </div>
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold">
                        {isFr
                          ? "Détails du besoin ou du problème (Optionnel)"
                          : "Problem Details / Scope (Optional)"}
                      </label>
                      <input
                        placeholder={
                          suggestsAreaPhoto(req.category)
                            ? isFr
                              ? "ex. Fuite de toiture sur le dortoir — 12 tôles et chevrons nécessaires"
                              : "e.g. Leaking roof over dormitory — 12 zinc sheets and timber needed"
                            : isFr
                              ? "ex. Précisions utiles pour les donateurs..."
                              : "e.g. Any helpful details for donors..."
                        }
                        value={req.notes}
                        onChange={(e) =>
                          updateRequirementRow(req.id, {
                            notes: e.target.value,
                          })
                        }
                        className="mt-1 w-full rounded-xl border border-border bg-surface px-3.5 py-2.5 text-sm dark:border-dark-border dark:bg-dark-surface"
                      />
                      {suggestsAreaPhoto(req.category) && (
                        <p className="mt-1 text-[11px] text-forest-800 dark:text-emerald-400">
                          {isFr
                            ? "Astuce : vous pourrez ajouter des photos de la zone concernée juste après l'inscription dans votre espace foyer (GPS et visages automatiquement protégés)."
                            : "Tip: you can attach photos of the damaged area right after submitting inside your Organization Portal (GPS & faces are automatically protected)."}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {initialNeeds.length < 10 && (
              <button
                type="button"
                onClick={addRequirementRow}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-border py-2.5 text-xs font-semibold text-ink-600 transition hover:border-forest-900/40 hover:bg-forest-900/5 hover:text-forest-900 dark:border-dark-border dark:text-zinc-300 dark:hover:border-emerald-500/40 dark:hover:bg-emerald-950/30 dark:hover:text-emerald-300 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                {isFr
                  ? `Ajouter un autre besoin (${initialNeeds.length}/10)`
                  : `Add Another Requirement (${initialNeeds.length}/10)`}
              </button>
            )}
          </section>

          {error && (
            <div className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300">
              {error}
            </div>
          )}

          <div className="flex flex-col items-center justify-between gap-3 sm:flex-row">
            <p className="flex items-center gap-1.5 text-xs text-ink-500 dark:text-zinc-400">
              <CheckCircle2 className="h-4 w-4 text-status-verified" />
              {isFr
                ? "Gratuit · 0 % de commission · Les fonds vont directement à votre fournisseur vérifié ou à votre organisation."
                : "Free · 0% platform custody fees · Funds go directly to your vetted supplier or verified organization."}
            </p>
            <button
              type="submit"
              disabled={submitting}
              aria-busy={submitting}
              className="pressable inline-flex items-center gap-2 rounded-full bg-forest-900 px-6 py-3 text-sm font-bold text-white shadow-xs hover:bg-forest-950 disabled:cursor-wait disabled:opacity-90 cursor-pointer"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin text-sunburst" />
                  <span>
                    {isFr ? "Envoi de votre demande…" : "Submitting application…"}
                  </span>
                </>
              ) : (
                <>
                  <span>
                    {isFr
                      ? "Soumettre ma Demande de Vérification"
                      : "Submit Organization Application"}
                  </span>
                  <ArrowRight className="h-4 w-4 text-sunburst" />
                </>
              )}
            </button>
          </div>
        </form>

        {!actor && (
          <p className="text-center text-xs text-ink-500 dark:text-zinc-400">
            {isFr ? "Déjà inscrit ?" : "Already registered?"}{" "}
            <Link
              href="/login"
              className="font-bold text-forest-900 underline dark:text-emerald-400"
            >
              {isFr ? "Se connecter au portail terrain" : "Sign in to your Organization Portal"}
            </Link>
          </p>
        )}
      </main>

      {/* Organization Created — Email Confirmation & Admin Vetting Modal */}
      <dialog
        ref={confirmDialogRef}
        onCancel={(e) => e.preventDefault()}
        aria-labelledby={confirmTitleId}
        className="m-auto w-[min(94vw,34rem)] rounded-2xl border border-border bg-surface p-0 text-ink-900 shadow-2xl dark:border-dark-border dark:bg-dark-surface dark:text-zinc-100"
      >
        {submittedOrg && (
          <>
            <div className="topo-espresso px-6 py-5 text-white">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-sunburst text-forest-900">
                  <CheckCircle2 className="h-5 w-5" />
                </div>
                <div>
                  <h1 id={confirmTitleId} className="text-base font-bold">
                    {isFr
                      ? "Organisation créée avec succès !"
                      : "Organization Created Successfully!"}
                  </h1>
                  <p className="text-xs text-amber-100/80">
                    {submittedOrg.orgName} ·{" "}
                    {isFr ? "En attente de vérification" : "Pending Verification"}
                  </p>
                </div>
              </div>
            </div>

            <div className="space-y-4 p-6">
              <div className="space-y-3">
                <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 dark:border-emerald-900 dark:bg-emerald-950/35">
                  <MailCheck className="mt-0.5 h-5 w-5 shrink-0 text-status-verified" />
                  <div className="space-y-1 text-xs">
                    <p className="font-bold text-ink-900 dark:text-white">
                      {isFr
                        ? "1. Confirmez votre adresse e-mail"
                        : "1. Confirm your email address"}
                    </p>
                    <p className="leading-relaxed text-ink-600 dark:text-zinc-300">
                      {isFr ? (
                        <>
                          Nous avons envoyé un code à 6 chiffres à{" "}
                          <span className="font-semibold text-ink-900 dark:text-white">
                            {submittedOrg.email}
                          </span>
                          . Utilisez ce code sur la page de connexion pour confirmer
                          votre adresse e-mail et accéder à votre espace.
                        </>
                      ) : (
                        <>
                          We sent a 6-digit verification code to{" "}
                          <span className="font-semibold text-ink-900 dark:text-white">
                            {submittedOrg.email}
                          </span>
                          . Enter that code on the sign-in screen to confirm your
                          email and check your verification status.
                        </>
                      )}
                    </p>
                    <button
                      type="button"
                      disabled={resendingEmail}
                      onClick={() => void handleResendConfirmation()}
                      className="mt-1 inline-flex items-center gap-1 text-[11px] font-bold text-forest-900 underline hover:text-tangerine disabled:opacity-50 dark:text-sunburst cursor-pointer"
                    >
                      <RefreshCw
                        className={`h-3 w-3 ${resendingEmail ? "animate-spin" : ""}`}
                      />
                      {isFr
                        ? "Renvoyer le code à 6 chiffres"
                        : "Resend 6-digit code"}
                    </button>
                    {resendNote && (
                      <p className="text-[11px] font-semibold text-status-verified">
                        {resendNote}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 dark:border-amber-900/70 dark:bg-amber-950/30">
                  <BellRing className="mt-0.5 h-5 w-5 shrink-0 text-tangerine" />
                  <div className="space-y-1 text-xs">
                    <p className="font-bold text-ink-900 dark:text-white">
                      {isFr
                        ? "2. Nos administrateurs ont été notifiés"
                        : "2. Our admins have been notified"}
                    </p>
                    <p className="leading-relaxed text-ink-600 dark:text-zinc-300">
                      {isFr
                        ? "Votre organisation a bien été enregistrée, mais elle doit être vérifiée par l'équipe Trust Ops avant d'apparaître aux donateurs et avant de pouvoir soumettre des preuves de livraison."
                        : "Your organization is saved, but it must be verified by our Trust Ops admins before appearing to donors or accepting proof-of-delivery submissions."}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 rounded-xl bg-surface-sub px-3.5 py-2.5 text-xs text-ink-500 dark:bg-dark-canvas dark:text-zinc-400">
                  <Clock className="h-4 w-4 shrink-0" />
                  <span>
                    {isFr
                      ? "Une fois votre e-mail confirmé, connectez-vous pour suivre l'avancement de votre validation."
                      : "Once your email is confirmed, sign in anytime to track your approval status."}
                  </span>
                </div>
              </div>

              <div className="flex flex-col gap-2 pt-1 sm:flex-row">
                <Link
                  href={`/login?email=${encodeURIComponent(submittedOrg.email)}&sent=1`}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-full bg-forest-900 px-5 py-2.5 text-xs font-bold text-white hover:bg-forest-950"
                >
                  {isFr ? "Saisir le code & se connecter" : "Enter Code & Sign In"}
                  <ArrowRight className="h-3.5 w-3.5 text-sunburst" />
                </Link>
                <Link
                  href="/"
                  className="flex flex-1 items-center justify-center rounded-full border border-border bg-surface px-5 py-2.5 text-xs font-semibold text-ink-900 hover:bg-surface-sub dark:border-dark-border dark:bg-dark-canvas dark:text-zinc-200"
                >
                  {isFr ? "Retour au Registre Public" : "Back to Public Ledger"}
                </Link>
              </div>
            </div>
          </>
        )}
      </dialog>
    </div>
  );
}
