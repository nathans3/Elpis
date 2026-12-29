import Link from "next/link";
import { LogoMark } from "@/components/Logo";

export function Brand({ href = "/" }: { href?: string }) {
  return (
    <Link href={href} className="group flex items-center gap-2.5">
      <LogoMark className="h-7 w-7" />
      <span className="text-[19px] font-medium tracking-[-0.01em] text-ink">Elpis</span>
    </Link>
  );
}
