"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { useAuth } from "@/features/auth/auth-context";
import { useAttentionCount } from "@/features/executions/use-attention-count";
import { useI18n } from "@/features/i18n/i18n-context";
import { Button, Spinner } from "@/components/ui";
import { localizedSystemText, plural, type MessageId } from "@/lib/i18n";

type NavItem = { href: string; icon: string; label: MessageId };

const NAV: NavItem[] = [
  { href: "/overview", label: "Overview", icon: "◈" },
  { href: "/groups", label: "Groups", icon: "◎" },
  { href: "/posts", label: "Posts", icon: "✎" },
  { href: "/campaigns", label: "Campaigns", icon: "➤" },
  { href: "/executions", label: "Executions", icon: "⚙" },
];

const COLLAPSED_KEY = "grupora.sidebar.collapsed";

function ExecutionsAttentionBadge() {
  const count = useAttentionCount();
  const { locale } = useI18n();
  if (count <= 0) return null;
  const label = plural(
    locale,
    count,
    "{count} target needs attention",
    "{count} targets need attention"
  );
  return (
    <span
      className="badge badge-warning"
      role="status"
      aria-label={label}
      title={label}
      style={{
        position: "absolute",
        top: 2,
        right: 4,
        minWidth: 16,
        justifyContent: "center",
        padding: "0 4px",
        fontSize: "0.62rem",
        lineHeight: "1.6",
      }}
    >
      {count > 9 ? "9+" : count}
    </span>
  );
}

function Brand() {
  const { t } = useI18n();
  return (
    <div className="brand">
      <span className="brand-mark" aria-hidden>
        G
      </span>
      <div>
        <div className="brand-name">Grupora</div>
        <div className="brand-tagline">{t("One post. Every community.")}</div>
      </div>
    </div>
  );
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { ready, user, logout } = useAuth();
  const { t, locale } = useI18n();
  const router = useRouter();
  const pathname = usePathname();

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const drawerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (ready && !user) router.replace("/login");
  }, [ready, user, router]);

  useEffect(() => {
    setCollapsed(window.localStorage.getItem(COLLAPSED_KEY) === "1");
  }, []);

  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  function toggleCollapsed() {
    const next = !collapsed;
    setCollapsed(next);
    window.localStorage.setItem(COLLAPSED_KEY, next ? "1" : "0");
  }

  useEffect(() => {
    if (!drawerOpen) return;
    const drawer = drawerRef.current;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    drawer?.querySelector<HTMLElement>('a[href], button:not([disabled])')?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setDrawerOpen(false);
        return;
      }
      if (event.key !== "Tab" || !drawer) return;
      const focusable = drawer.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled])'
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = "";
      previouslyFocused?.focus?.();
    };
  }, [drawerOpen]);

  if (!ready || !user) {
    return (
      <main className="auth-shell">
        <Spinner label={t("Checking session…")} />
      </main>
    );
  }

  return (
    <div className={`shell${collapsed ? " sidebar-collapsed" : ""}`}>
      <a className="skip-link" href="#main-content">
        {t("Skip to content")}
      </a>

      <header className="topbar">
        <button
          type="button"
          className="menu-button"
          aria-label={localizedSystemText(locale, "Open navigation menu")}
          aria-expanded={drawerOpen}
          aria-controls="app-sidebar"
          onClick={() => setDrawerOpen(true)}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
            <line x1="3" y1="6" x2="21" y2="6" />
            <line x1="3" y1="12" x2="21" y2="12" />
            <line x1="3" y1="18" x2="21" y2="18" />
          </svg>
        </button>
        <Brand />
      </header>

      {drawerOpen ? (
        <div className="sidebar-backdrop" onClick={() => setDrawerOpen(false)} aria-hidden />
      ) : null}

      <aside id="app-sidebar" ref={drawerRef} className={`sidebar${drawerOpen ? " open" : ""}`}>
        <div className="sidebar-top">
          <div className="brand">
            <span className="brand-mark" aria-hidden>
              G
            </span>
            <div>
              <div className="brand-name">Grupora</div>
              <div className="brand-tagline">{t("One post. Every community.")}</div>
            </div>
            <button
              type="button"
              className="drawer-close"
              aria-label={localizedSystemText(locale, "Close navigation menu")}
              onClick={() => setDrawerOpen(false)}
            >
              ✕
            </button>
          </div>
          <button
            type="button"
            className="sidebar-toggle"
            aria-label={t(collapsed ? "Expand sidebar" : "Collapse sidebar")}
            title={t(collapsed ? "Expand sidebar" : "Collapse sidebar")}
            aria-pressed={collapsed}
            onClick={toggleCollapsed}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              {collapsed ? (
                <polyline points="13 17 18 12 13 7" />
              ) : (
                <polyline points="11 17 6 12 11 7" />
              )}
            </svg>
          </button>
        </div>

        <nav className="sidebar-nav" aria-label={t("Main")}>
          {NAV.map((item) => {
            const active = pathname === item.href;
            const labelText = t(item.label);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`nav-link${active ? " active" : ""}`}
                aria-current={active ? "page" : undefined}
                aria-label={labelText}
                title={labelText}
                style={item.href === "/executions" ? { position: "relative" } : undefined}
              >
                <span className="nav-icon" aria-hidden>
                  {item.icon}
                </span>
                <span className="nav-label">{labelText}</span>
                {item.href === "/executions" ? <ExecutionsAttentionBadge /> : null}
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
          <Link
            href="/settings"
            className={`nav-link${pathname === "/settings" ? " active" : ""}`}
            aria-current={pathname === "/settings" ? "page" : undefined}
            aria-label={t("Settings")}
            title={t("Settings")}
          >
            <span className="nav-icon" aria-hidden>
              ⚒
            </span>
            <span className="nav-label">{t("Settings")}</span>
          </Link>
          <Button
            variant="ghost"
            small
            onClick={logout}
            aria-label={t("Sign out")}
            title={t("Sign out")}
          >
            <span className="signout-text">{t("Sign out")}</span>
            <span className="signout-icon" aria-hidden>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                <polyline points="16 17 21 12 16 7" />
                <line x1="21" y1="12" x2="9" y2="12" />
              </svg>
            </span>
          </Button>
        </div>
      </aside>

      <main id="main-content" className="content" tabIndex={-1}>
        {children}
      </main>
    </div>
  );
}
