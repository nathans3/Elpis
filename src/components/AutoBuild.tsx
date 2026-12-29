"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { autoRunSignatures } from "@/lib/api/agents";
import type { AgentJob } from "@/lib/research/job-types";

/**
 * Keeps the petition building while the overview is open: every research
 * step the user's uploads make possible runs (or resumes) on its own, and the
 * page refreshes as each one finishes, so new parts appear without pressing
 * anything. Steps whose data did not change are not run again.
 */
export function AutoBuild({
  petitionId,
  signatures,
  building,
}: {
  petitionId: string;
  signatures: Partial<Record<AgentJob, string>>;
  /** Something is being built now (refresh every few seconds until it is done). */
  building: boolean;
}) {
  const router = useRouter();
  const key = JSON.stringify(signatures);
  const started = useRef<string | null>(null);

  useEffect(() => {
    if (started.current === key) return;

    started.current = key;
    autoRunSignatures(petitionId, signatures, () => router.refresh());
  }, [petitionId, key, signatures, router]);

  useEffect(() => {
    if (!building) return;

    const timer = setInterval(() => router.refresh(), 8000);

    return () => clearInterval(timer);
  }, [building, router]);

  return null;
}
