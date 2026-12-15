"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";

import { useAuth } from "@/features/auth/auth-context";
import { Button, Spinner } from "@/components/ui";

const NAV = [
  { href: "/overview", label: "Overview", icon: "◈" },
  { href: "/groups", label: "Groups", icon: "◎" },
  { href: "/posts", label: "Posts", icon: "✎" },
  { href: "/campaigns", label: "Campaigns", icon: "➤" },
  { href: "/calendar", label: "Calendar", icon: "▦" },
  { href: "/executions", label: "Executions", icon: "⚙" },
  { href: "/history", label: "History", icon: "◷" },
  { href: "/settings", label: "Settings", icon: "⚒" },
];

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { ready, user, logout } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (ready && !user) router.replace("/login");
  }, [ready, user, router]);

  if (!ready || !user) {
    return (
      <main className="auth-shell">
        <Spinner label="Checking session…" />
      </main>
    );
  }

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark">G</span>
          <div>
            <div className="brand-name">Grupora</div>
            <div className="brand-tagline">One post. Every community.</div>
          </div>
        </div>
        {NAV.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className={`nav-link${pathname === item.href ? " active" : ""}`}
          >
            <span className="nav-icon" aria-hidden>
              {item.icon}
            </span>
            {item.label}
          </Link>
        ))}
        <div className="sidebar-footer">
          <span className="muted" style={{ fontSize: "0.8rem", padding: "0 4px" }}>
            {user.email}
          </span>
          <Button variant="ghost" small onClick={logout}>
            Sign out
          </Button>
        </div>
      </aside>
      <main className="content">{children}</main>
    </div>
  );
}
