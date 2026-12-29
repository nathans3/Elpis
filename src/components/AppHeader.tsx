"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Brand } from "@/components/Brand";
import { useI18n } from "@/lib/i18n/context";

export function AppHeader() {
  const { t } = useI18n();
  const router = useRouter();
  const pathname = usePathname();

  const signOut = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  };

  const onDashboard = pathname === "/dashboard";

  return (
    <header className="sticky top-0 z-30 border-b border-[color:var(--hairline)] bg-paper">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6">
        <div className="flex items-center gap-8">
          <Brand href="/dashboard" />
          <nav className="hidden md:flex">
            <Link
              href="/dashboard"
              aria-current={onDashboard ? "page" : undefined}
              className={`relative py-5 text-[15px] font-medium transition-colors ${
                onDashboard
                  ? "text-ink after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-ink"
                  : "text-ink-faint hover:text-ink"
              }`}
            >
              {t("nav.dashboard")}
            </Link>
          </nav>
        </div>
        <button type="button" onClick={signOut} className="btn-ghost">
          {t("common.signOut")}
        </button>
      </div>
    </header>
  );
}
