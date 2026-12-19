import type { Metadata } from "next";
import { connection } from "next/server";

import { AuthProvider } from "@/features/auth/auth-context";
import { I18nProvider } from "@/features/i18n/i18n-context";

import "./globals.css";

export const metadata: Metadata = {
  title: "Grupora",
  description: "One post. Every community. One place.",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // The CSP nonce is generated per request in src/proxy.ts and applied during
  // SSR, so every route must render dynamically for the nonce to reach the
  // script tags. See the Next.js Content Security Policy guide.
  await connection();

  return (
    <html lang="en">
      <body>
        <AuthProvider>
          <I18nProvider>{children}</I18nProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
