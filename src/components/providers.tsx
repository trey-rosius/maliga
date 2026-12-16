"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { DICTIONARY, type Lang } from "@/lib/i18n";
import { getBrowserBackend } from "@/lib/amplify-browser";
import { clearClientCache } from "@/lib/client-cache";
import type { UserRole } from "@/lib/schemas";

export interface ActorProfile {
  userId: string;
  email: string | null;
  name: string | null;
  role: UserRole;
  organizationId: string | null;
  organizationName?: string | null;
  organizationSlug?: string | null;
  organizationVettingStatus?: "PENDING" | "VERIFIED" | "SUSPENDED" | null;
  preferredLang: Lang;
}

interface AppContextValue {
  lang: Lang;
  setLang: (lang: Lang) => void;
  t: (typeof DICTIONARY)[Lang];
  theme: "light" | "dark";
  toggleTheme: () => void;
  actor: ActorProfile | null;
  authLoading: boolean;
  refreshAuth: () => Promise<void>;
  signOut: () => Promise<void>;
}

const ACTOR_CACHE_KEY = "maliga.actor_hint";

function readCachedActor(): ActorProfile | null {
  try {
    const raw = window.localStorage.getItem(ACTOR_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ActorProfile;
    if (parsed && typeof parsed.userId === "string" && typeof parsed.role === "string") {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function writeCachedActor(actor: ActorProfile | null) {
  try {
    if (actor) {
      window.localStorage.setItem(ACTOR_CACHE_KEY, JSON.stringify(actor));
    } else {
      window.localStorage.removeItem(ACTOR_CACHE_KEY);
    }
  } catch {
    // Ignore storage errors in private browsing
  }
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProviders({
  children,
  initialActor = null,
}: {
  children: React.ReactNode;
  initialActor?: ActorProfile | null;
}) {
  const [lang, setLangState] = useState<Lang>(initialActor?.preferredLang ?? "en");
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [actor, setActor] = useState<ActorProfile | null>(initialActor);
  const [authLoading, setAuthLoading] = useState<boolean>(initialActor === null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const savedLang = window.localStorage.getItem("maliga.lang");
      if (savedLang === "en" || savedLang === "fr") {
        setLangState(savedLang);
        document.documentElement.lang = savedLang;
      }

      const savedTheme = window.localStorage.getItem("maliga.theme");
      if (savedTheme === "dark") {
        setTheme("dark");
        document.documentElement.classList.add("dark");
      } else {
        document.documentElement.classList.remove("dark");
      }

      // Sync cached actor immediately on client hydration if SSR didn't have it
      if (initialActor) {
        writeCachedActor(initialActor);
      } else {
        const cached = readCachedActor();
        if (cached) {
          setActor(cached);
        }
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [initialActor]);

  const setLang = useCallback((nextLang: Lang) => {
    setLangState(nextLang);
    window.localStorage.setItem("maliga.lang", nextLang);
    document.documentElement.lang = nextLang;
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === "light" ? "dark" : "light";
      window.localStorage.setItem("maliga.theme", next);
      document.documentElement.classList.toggle("dark", next === "dark");
      return next;
    });
  }, []);

  const refreshAuth = useCallback(async () => {
    try {
      const backend = getBrowserBackend();
      const { data } = await backend.auth.getSession();
      const token = data?.session?.access_token;

      const headers: HeadersInit = token
        ? { authorization: `Bearer ${token}` }
        : {};
      const res = await fetch("/api/auth/me", {
        headers,
        cache: "no-store",
      });
      if (res.ok) {
        const payload = (await res.json()) as { actor: ActorProfile | null };
        const resolved = payload.actor ?? null;
        setActor(resolved);
        writeCachedActor(resolved);
      } else {
        setActor(null);
        writeCachedActor(null);
      }
    } catch {
      // Keep current actor on transient offline errors
    } finally {
      setAuthLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) void refreshAuth();
    });

    // Keep all open browser tabs in sync instantly on sign-in / sign-out
    const onStorage = (e: StorageEvent) => {
      if (e.key === ACTOR_CACHE_KEY) {
        setActor(readCachedActor());
        void refreshAuth();
      }
    };
    window.addEventListener("storage", onStorage);

    return () => {
      cancelled = true;
      window.removeEventListener("storage", onStorage);
    };
  }, [refreshAuth]);

  const signOut = useCallback(async () => {
    try {
      await getBrowserBackend().auth.signOut();
    } finally {
      clearClientCache();
      setActor(null);
      writeCachedActor(null);
    }
  }, []);

  const value = useMemo<AppContextValue>(
    () => ({
      lang,
      setLang,
      t: DICTIONARY[lang],
      theme,
      toggleTheme,
      actor,
      authLoading,
      refreshAuth,
      signOut,
    }),
    [lang, setLang, theme, toggleTheme, actor, authLoading, refreshAuth, signOut]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used inside AppProviders");
  return ctx;
}
