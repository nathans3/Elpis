import type { Locale } from "@/lib/types";
import { en } from "./en";

/** Translate a key, falling back to the raw key. Supports {name} interpolation. */
export function translate(
  _locale: Locale,
  key: string,
  vars?: Record<string, string | number>,
): string {
  const template = en[key] ?? key;

  if (!vars) {
    return template;
  }

  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in vars ? String(vars[name]) : match,
  );
}

export function createTranslator(locale: Locale) {
  return (key: string, vars?: Record<string, string | number>) =>
    translate(locale, key, vars);
}

export type Translator = ReturnType<typeof createTranslator>;
