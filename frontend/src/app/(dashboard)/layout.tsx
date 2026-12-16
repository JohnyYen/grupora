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
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark" aria-hidden>
            G
          </span>
          <div>
            <div className="brand-name">Grupora</div>
            <div className="brand-tagline">One post. Every community.</div>
          </div>
        </div>
        <nav className="sidebar-nav" aria-label="Main">
          {NAV.map((item) => {
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`nav-link${active ? " active" : ""}`}
                aria-current={active ? "page" : undefined}
              >
                <span className="nav-icon" aria-hidden>
                  {item.icon}
                </span>
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="sidebar-footer">
          <span
            className="muted"
            style={{ fontSize: "0.8rem", padding: "0 4px", overflowWrap: "anywhere" }}
            title={user.email}
          >
            {user.email}
          </span>
          <Button variant="ghost" small onClick={logout}>
            Sign out
          </Button>
        </div>
      </aside>
      <main id="main-content" className="content">
        {children}
      </main>
    </div>
  );
}
