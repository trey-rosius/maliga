import type { Metadata } from "next";
import { Plus_Jakarta_Sans, JetBrains_Mono } from "next/font/google";
import { AppHeader } from "@/components/app-shell";
import { AppProviders } from "@/components/providers";
import { WelcomeAlertDialog } from "@/components/welcome-alert-dialog";
import { getAuthenticatedActor } from "@/lib/amplify-server";
import "./globals.css";

const plusJakarta = Plus_Jakarta_Sans({
  variable: "--font-plus-jakarta",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
});

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Maliga — Charity needs a trust layer.",
  description:
    "Charity needs a trust layer. See the real supplies, checked receipts, and local confirmation for every delivery — with privacy for children and anonymity for donors.",
  manifest: "/manifest.webmanifest",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const initialActor = await getAuthenticatedActor().catch(() => null);

  return (
    <html
      lang={initialActor?.preferredLang ?? "en"}
      className={`${plusJakarta.variable} ${jetbrainsMono.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <body className="min-h-full flex flex-col bg-canvas text-ink-900 dark:bg-dark-canvas dark:text-[#f2f5f3]">
        <AppProviders initialActor={initialActor}>
          <AppHeader />
          <WelcomeAlertDialog />
          <div className="flex flex-1 flex-col pb-24 md:pb-0">{children}</div>
        </AppProviders>
      </body>
    </html>
  );
}
