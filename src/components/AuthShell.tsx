import Link from "next/link";
import { Brand } from "@/components/Brand";

/** Sign in and create account: one centred card on a plain white page. */
export function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative flex min-h-screen flex-col bg-white">
      <header className="relative mx-auto flex h-16 w-full max-w-[1200px] items-center justify-between px-6 lg:px-10">
        <Brand />
        <Link href="/" className="text-[14px] text-ink-soft transition-colors hover:text-ink">
          Back to home
        </Link>
      </header>
      <main className="relative flex flex-1 items-center justify-center px-6 pb-20 pt-6">
        <div className="w-full max-w-[420px] rounded-[18px] border border-[color:var(--hairline)] bg-white p-8 shadow-[0_30px_60px_-36px_rgba(20,40,32,0.35)] sm:p-10">
          {children}
        </div>
      </main>
    </div>
  );
}
