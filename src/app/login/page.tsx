"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { demoEnabled } from "@/lib/demo/enabled";
import { useRouter, useSearchParams } from "next/navigation";
import { AuthShell } from "@/components/AuthShell";
import { useI18n } from "@/lib/i18n/context";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/env";

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}

function LoginForm() {
  const { t } = useI18n();
  const router = useRouter();
  const params = useSearchParams();
  // Same-site paths only ("//host" would leave the site).
  const requested = params.get("next");
  const next = requested && /^\/(?![\/\\])/.test(requested) ? requested : "/dashboard";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);

    if (!isSupabaseConfigured()) {
      setError(t("auth.demoHint"));

      return;
    }

    setLoading(true);
    const supabase = createClient();
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email,
      password,
    });
    setLoading(false);

    if (signInError) {
      setError(signInError.message);

      return;
    }

    router.push(next);
    router.refresh();
  };

  return (
    <AuthShell>
      <p className="text-[13px] font-medium text-brand-700">
        Elpis
      </p>
      <h1 className="mt-2 font-serif text-3xl tracking-tight text-ink">
        {t("auth.signIn")}
      </h1>
      {demoEnabled ? (
        <>
      <p className="mt-2 text-sm text-ink-soft">{t("auth.demoHint")}</p>

      <Link href="/api/auth/demo" className="btn-primary mt-6 w-full py-3 text-base">
        {t("auth.demoCta")}
      </Link>
      <p className="mt-2 text-center text-xs text-ink-faint">{t("auth.demoEmail")}</p>

      <div className="relative my-8">
        <div className="absolute inset-0 flex items-center">
          <div className="w-full border-t border-stone-200" />
        </div>
        <div className="relative flex justify-center">
          <span className="bg-paper-raised px-3 text-[13px] text-ink-faint">
            {t("auth.orEmail")}
          </span>
        </div>
      </div>
        </>
      ) : null}

      <form onSubmit={onSubmit} className="space-y-4">
        <div>
          <label className="label" htmlFor="email">
            {t("auth.email")}
          </label>
          <input
            id="email"
            type="email"
            className="input"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            required
          />
        </div>
        <div>
          <label className="label" htmlFor="password">
            {t("auth.password")}
          </label>
          <input
            id="password"
            type="password"
            className="input"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            required
          />
        </div>
        {error ? (
          <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </p>
        ) : null}
        <button type="submit" className="btn-secondary w-full" disabled={loading}>
          {loading ? t("common.loading") : t("auth.signIn")}
        </button>
      </form>
      <p className="mt-5 text-center text-sm text-ink-soft">
        {t("auth.noAccount")}{" "}
        <Link href="/signup" className="font-medium text-brand-700">
          {t("auth.signUp")}
        </Link>
      </p>
    </AuthShell>
  );
}
