"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ShieldCheck,
  ArrowRight,
  MailCheck,
  KeyRound,
  RefreshCw,
  ArrowLeft,
  Loader2,
} from "lucide-react";
import { useApp } from "@/components/providers";
import { getBrowserBackend } from "@/lib/amplify-browser";
import { clearClientCache } from "@/lib/client-cache";

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-12">
          <div className="h-72 animate-pulse rounded-2xl border border-border bg-surface dark:border-dark-border dark:bg-dark-surface" />
        </div>
      }
    >
      <PasswordlessLoginContent />
    </Suspense>
  );
}

function PasswordlessLoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { lang, t, refreshAuth } = useApp();
  const isFr = lang === "fr";

  const initialEmail = searchParams.get("email")?.trim() ?? "";
  const initialSent = searchParams.get("sent") === "1" && Boolean(initialEmail);

  const [step, setStep] = useState<"email" | "code">(
    initialSent ? "code" : "email"
  );
  const [email, setEmail] = useState(initialEmail);
  const [fullName, setFullName] = useState("");
  const [otp, setOtp] = useState("");
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [cooldown, setCooldown] = useState(initialSent ? 60 : 0);
  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(
    initialSent
      ? isFr
        ? `Un code à 6 chiffres a été envoyé à ${initialEmail}. Vérifiez votre boîte de réception.`
        : `We sent a 6-digit sign-in code to ${initialEmail}. Check your inbox (and spam folder).`
      : null
  );

  useEffect(() => {
    if (cooldown <= 0) return;
    const id = window.setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [cooldown]);

  async function sendOtpCode(targetEmail: string, isResend = false) {
    const cleanEmail = targetEmail.trim().toLowerCase();
    if (!cleanEmail) return;

    if (isResend) setResending(true);
    else setLoading(true);
    setError(null);

    try {
      const backend = getBrowserBackend();
      const res = await backend.auth.emailOtp.sendVerificationOtp({
        email: cleanEmail,
      });

      if (res.error) {
        const code = res.error.code;
        if (code === "over_request_rate_limit" || res.error.status === 429) {
          setError(
            isFr
              ? "Trop de demandes. Veuillez patienter une minute avant de demander un nouveau code."
              : "Too many code requests. Please wait a minute before trying again."
          );
          setCooldown(60);
        } else {
          setError(
            res.error.message ||
              (isFr
                ? "Impossible d'envoyer le code de vérification."
                : "Could not send verification code.")
          );
        }
        return;
      }

      setEmail(cleanEmail);
      setStep("code");
      setOtp("");
      setCooldown(60);
      setInfoMessage(
        isFr
          ? `Code à 6 chiffres envoyé à ${cleanEmail}. Saisissez-le ci-dessous pour vous connecter.`
          : `6-digit sign-in code sent to ${cleanEmail}. Enter it below to continue.`
      );
    } catch {
      setError(
        isFr
          ? "Impossible de joindre le serveur d'authentification."
          : "Could not reach the authentication server."
      );
    } finally {
      setLoading(false);
      setResending(false);
    }
  }

  async function handleSendCode(e: React.FormEvent) {
    e.preventDefault();
    await sendOtpCode(email, false);
  }

  async function handleVerifyCode(e: React.FormEvent) {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    const cleanOtp = otp.replace(/\D/g, "").slice(0, 6);

    if (cleanOtp.length < 6) {
      setError(
        isFr
          ? "Veuillez saisir le code complet à 6 chiffres."
          : "Please enter the full 6-digit code."
      );
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const backend = getBrowserBackend();
      const signInRes = await backend.auth.signIn.emailOtp({
        email: cleanEmail,
        otp: cleanOtp,
      });

      if (signInRes.error) {
        const code = signInRes.error.code;
        if (code === "INVALID_OTP" || code === "OTP_EXPIRED") {
          setError(
            isFr
              ? "Code invalide ou expiré. Vérifiez les 6 chiffres ou demandez un nouveau code."
              : "Invalid or expired code. Double-check the 6 digits or request a new code."
          );
        } else if (code === "TOO_MANY_ATTEMPTS") {
          setError(
            isFr
              ? "Trop de tentatives incorrectes. Demandez un nouveau code à 6 chiffres."
              : "Too many incorrect attempts. Please request a fresh 6-digit code."
          );
        } else {
          setError(
            signInRes.error.message ||
              (isFr
                ? "Échec de la vérification du code."
                : "Could not verify sign-in code.")
          );
        }
        return;
      }

      // If a first-time donor typed their name on Step 1, save it on their Better Auth profile
      const trimmedName = fullName.trim();
      if (trimmedName) {
        try {
          await backend.auth.updateUser({ name: trimmedName });
        } catch {
          // Non-fatal — profile falls back cleanly to email prefix
        }
      }

      clearClientCache();
      await refreshAuth();

      // Honor safe same-origin ?next= redirect
      const nextParam = searchParams.get("next");
      if (
        nextParam &&
        nextParam.startsWith("/") &&
        !nextParam.startsWith("//")
      ) {
        router.push(nextParam);
        return;
      }

      // Fetch resolved role to route to the right portal cleanly
      const token = signInRes.data?.session?.access_token;
      const meRes = await fetch("/api/auth/me", {
        headers: token ? { authorization: `Bearer ${token}` } : {},
        credentials: "include",
      });
      if (meRes.ok) {
        const { actor } = (await meRes.json()) as {
          actor: { role?: string } | null;
        };
        if (actor?.role === "ADMIN") {
          router.push("/admin");
          return;
        }
        if (actor?.role === "ORG_STAFF") {
          router.push("/org");
          return;
        }
      }

      router.push("/donor");
    } catch {
      setError(
        isFr
          ? "Impossible de joindre le serveur d'authentification."
          : "Could not reach the authentication server."
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex flex-1 flex-col">
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-12">
        <div className="rounded-2xl border border-border bg-surface p-6 shadow-xs dark:border-dark-border dark:bg-dark-surface sm:p-8">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-forest-900 text-sunburst">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight text-ink-900 dark:text-white">
                {step === "email"
                  ? t.auth.titleSignIn
                  : isFr
                    ? "Saisissez votre code"
                    : "Enter your 6-digit code"}
              </h1>
              <p className="text-xs text-ink-500 dark:text-zinc-400">
                Maliga ·{" "}
                {isFr ? "Connexion sans mot de passe" : "Passwordless Sign-In"}
              </p>
            </div>
          </div>

          <p className="mt-3 text-xs leading-relaxed text-ink-500 dark:text-zinc-400">
            {t.auth.subtitle}
          </p>

          {infoMessage && (
            <div className="mt-4 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200">
              <MailCheck className="mt-0.5 h-4 w-4 shrink-0 text-status-verified" />
              <span>{infoMessage}</span>
            </div>
          )}

          {step === "email" ? (
            <form onSubmit={handleSendCode} className="mt-6 space-y-4">
              <div>
                <label
                  htmlFor="email"
                  className="block text-xs font-semibold text-ink-900 dark:text-zinc-200"
                >
                  {t.auth.email}
                </label>
                <input
                  id="email"
                  type="email"
                  required
                  autoComplete="email"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-border bg-canvas px-3.5 py-2.5 text-sm text-ink-900 outline-none focus:border-forest-900 dark:border-dark-border dark:bg-dark-canvas dark:text-white"
                />
              </div>

              <div>
                <label
                  htmlFor="full-name"
                  className="block text-xs font-semibold text-ink-500 dark:text-zinc-400"
                >
                  {t.auth.fullName}
                </label>
                <input
                  id="full-name"
                  type="text"
                  autoComplete="name"
                  placeholder={isFr ? "ex. Aminata Diallo" : "e.g. Aminata Diallo"}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-border bg-canvas px-3.5 py-2.5 text-sm text-ink-900 outline-none focus:border-forest-900 dark:border-dark-border dark:bg-dark-canvas dark:text-white"
                />
              </div>

              {error && (
                <div className="rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                aria-busy={loading}
                className="pressable flex w-full items-center justify-center gap-2 rounded-full bg-forest-900 px-5 py-3 text-sm font-semibold text-white hover:bg-forest-950 disabled:cursor-wait disabled:opacity-90 cursor-pointer"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin text-sunburst" />
                    <span>
                      {isFr ? "Envoi du code…" : "Sending code…"}
                    </span>
                  </>
                ) : (
                  <>
                    <span>{t.auth.submitSendCode}</span>
                    <ArrowRight className="h-4 w-4 text-sunburst" />
                  </>
                )}
              </button>
            </form>
          ) : (
            <form onSubmit={handleVerifyCode} className="mt-6 space-y-4">
              <div className="flex items-center justify-between rounded-xl border border-border bg-surface-sub px-3.5 py-2.5 text-xs dark:border-dark-border dark:bg-dark-canvas">
                <span className="truncate font-semibold text-ink-900 dark:text-white">
                  {email}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setStep("email");
                    setOtp("");
                    setError(null);
                    setInfoMessage(null);
                  }}
                  className="inline-flex shrink-0 items-center gap-1 font-bold text-forest-900 hover:underline dark:text-sunburst cursor-pointer"
                >
                  <ArrowLeft className="h-3 w-3" />
                  {t.auth.changeEmail}
                </button>
              </div>

              <div>
                <label
                  htmlFor="otp-code"
                  className="flex items-center gap-1.5 text-xs font-semibold text-ink-900 dark:text-zinc-200"
                >
                  <KeyRound className="h-3.5 w-3.5 text-tangerine" />
                  {t.auth.code}
                </label>
                <input
                  id="otp-code"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  autoFocus
                  required
                  maxLength={6}
                  placeholder="000000"
                  value={otp}
                  onChange={(e) =>
                    setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))
                  }
                  className="tabular-mono mt-1.5 w-full rounded-xl border border-border bg-canvas px-4 py-3 text-center text-2xl font-extrabold tracking-[0.4em] text-ink-900 outline-none focus:border-forest-900 dark:border-dark-border dark:bg-dark-canvas dark:text-white"
                />
              </div>

              {error && (
                <div className="rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={loading || otp.length < 6}
                aria-busy={loading}
                className={`pressable flex w-full items-center justify-center gap-2 rounded-full bg-forest-900 px-5 py-3 text-sm font-semibold text-white hover:bg-forest-950 cursor-pointer ${
                  loading
                    ? "disabled:cursor-wait disabled:opacity-90"
                    : "disabled:cursor-not-allowed disabled:opacity-45"
                }`}
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin text-sunburst" />
                    <span>
                      {isFr ? "Vérification et connexion…" : "Verifying & signing in…"}
                    </span>
                  </>
                ) : (
                  <>
                    <span>{t.auth.submitVerifyCode}</span>
                    <ArrowRight className="h-4 w-4 text-sunburst" />
                  </>
                )}
              </button>

              <div className="flex items-center justify-center pt-1">
                <button
                  type="button"
                  disabled={resending || cooldown > 0}
                  onClick={() => void sendOtpCode(email, true)}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-forest-900 hover:underline disabled:cursor-not-allowed disabled:opacity-50 dark:text-sunburst cursor-pointer"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${resending ? "animate-spin" : ""}`}
                  />
                  {cooldown > 0
                    ? isFr
                      ? `Renvoyer le code dans ${cooldown}s`
                      : `Resend code in ${cooldown}s`
                    : t.auth.resendCode}
                </button>
              </div>
            </form>
          )}

          <div className="mt-6 border-t border-border pt-4 text-center dark:border-dark-border">
            <Link
              href="/apply"
              className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-sunburst bg-[#FFFDF5] px-4 py-3 text-xs font-extrabold text-forest-900 transition hover:bg-sunburst dark:border-amber-600/60 dark:bg-amber-950/30 dark:text-sunburst"
            >
              {isFr
                ? "Vous dirigez une association, ONG ou orphelinat ? Inscrire mon organisation →"
                : "Run a charity, NGO, or orphanage? Register your organization →"}
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
