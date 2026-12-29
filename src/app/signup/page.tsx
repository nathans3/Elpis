"use client";

import { useState } from "react";
import Link from "next/link";
import { demoEnabled } from "@/lib/demo/enabled";
import { useRouter } from "next/navigation";
import { useI18n } from "@/lib/i18n/context";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/env";
import { AuthShell } from "@/components/AuthShell";

export default function SignupPage() {
  const { t } = useI18n();
  const router = useRouter();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setMessage(null);

    if (!consent) {
      setError(t("auth.consent"));

      return;
    }

    if (!isSupabaseConfigured()) {
      setError("Supabase is not configured. Set environment variables to sign up.");

      return;
    }

    setLoading(true);
    const supabase = createClient();
    const { data, error: signUpError } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { full_name: fullName } },
    });
    setLoading(false);

    if (signUpError) {
      setError(signUpError.message);

      return;
    }

    if (data.session) {
      router.push("/dashboard");
      router.refresh();

      return;
    }

    setMessage("Check your email to confirm your account, then sign in.");
  };

  return (
    <AuthShell>
      <h1 className="font-serif text-3xl tracking-tight text-ink">
        {t("auth.signUp")}
      </h1>
      {demoEnabled ? (
        <>
      <Link
        href="/api/auth/demo"
        className="btn-primary mt-6 w-full py-3 text-base"
      >
        {t("auth.demoCta")}
      </Link>
      <p className="mt-2 text-center text-xs text-ink-faint">{t("auth.demoHint")}</p>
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
          <label className="label" htmlFor="fullName">
            {t("auth.fullName")}
          </label>
          <input
            id="fullName"
            className="input"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            required
          />
        </div>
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
            minLength={8}
            required
          />
        </div>
        <label className="flex items-start gap-2 text-sm text-ink-soft">
          <input
            type="checkbox"
            className="mt-1"
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
          />
          <span>{t("auth.consent")}</span>
        </label>
        {error ? (
          <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </p>
        ) : null}
        {message ? (
          <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
            {message}
          </p>
        ) : null}
        <button type="submit" className="btn-secondary w-full" disabled={loading}>
          {loading ? t("common.loading") : t("auth.signUp")}
        </button>
      </form>
      <p className="mt-4 text-sm text-ink-soft">
        {t("auth.haveAccount")}{" "}
        <Link href="/login" className="font-medium text-brand-600">
          {t("auth.signIn")}
        </Link>
      </p>
    </AuthShell>
  );
}
