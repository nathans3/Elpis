import { CLAIMS, claimKeyOf, listCriteria } from "@/lib/criteria/registry";
import type { CriterionDefinition } from "@/lib/criteria/schema";

/**
 * Which criteria the petitioner claims. Stored as JSON in criterion_inputs
 * under CLAIMS_KEY (kept apart from the profile so editors never overwrite it).
 */

export const CLAIMS_KEY = "claims";

export type ClaimState = Record<string, boolean>;

export function readClaims(inputs: Record<string, string> | undefined): ClaimState {
  const state: ClaimState = Object.fromEntries(
    CLAIMS.map((claim) => [claim.key, claim.defaultClaimed]),
  );
  const raw = inputs?.claimed;

  if (!raw) {
    return state;
  }

  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;

    for (const claim of CLAIMS) {
      if (typeof parsed[claim.key] === "boolean") {
        state[claim.key] = parsed[claim.key] as boolean;
      }
    }
  } catch {
    // Corrupt value: fall back to defaults.
  }

  return state;
}

export function serializeClaims(state: ClaimState): Record<string, string> {
  return { claimed: JSON.stringify(state) };
}

/** Is this criterion part of the petition? */
export function isIncluded(criterion: CriterionDefinition, claims: ClaimState): boolean {
  if (criterion.alwaysIncluded) {
    return true;
  }

  return claims[claimKeyOf(criterion)] === true;
}

/** Claimed regulatory criteria in petition order (one entry per claim key). */
export function claimedRegulatory(claims: ClaimState): string[] {
  const seen = new Set<string>();
  const ordered: string[] = [];

  for (const criterion of listCriteria()) {
    const key = claimKeyOf(criterion);

    if (criterion.part === 1 && claims[key] && !seen.has(key)) {
      seen.add(key);
      ordered.push(key);
    }
  }

  return ordered;
}

const ORDINALS = [
  "first",
  "second",
  "third",
  "fourth",
  "fifth",
  "sixth",
  "seventh",
  "eighth",
  "ninth",
  "tenth",
];

export function ordinalWord(index: number): string {
  return ORDINALS[index] ?? `${index + 1}th`;
}

const NUMBER_WORDS = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
  "twenty",
];

export function numberWord(value: number): string {
  return NUMBER_WORDS[value] ?? String(value);
}
