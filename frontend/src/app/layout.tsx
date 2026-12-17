import type { Metadata } from "next";

import { AuthProvider } from "@/features/auth/auth-context";
import { I18nProvider } from "@/features/i18n/i18n-context";

import "./globals.css";

export const metadata: Metadata = {
  title: "Grupora",
  description: "One post. Every community. One place.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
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
