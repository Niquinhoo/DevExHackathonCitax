import { useSyncExternalStore } from "react";

export type Lang = "en" | "es";

const STORAGE_KEY = "citax_lang";

function detectInitialLang(): Lang {
  if (typeof window === "undefined") return "en";
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === "en" || saved === "es") return saved;
  } catch {
    // ignore storage errors in restricted contexts
  }
  const nav = (window.navigator?.language ?? "en").toLowerCase();
  return nav.startsWith("es") ? "es" : "en";
}

let currentLang: Lang = detectInitialLang();
const listeners = new Set<() => void>();

export function getLang(): Lang {
  return currentLang;
}

export function setLang(next: Lang): void {
  if (next === currentLang) return;
  currentLang = next;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  }
  for (const fn of listeners) fn();
}

export function toggleLang(): void {
  setLang(currentLang === "en" ? "es" : "en");
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function useLang(): Lang {
  return useSyncExternalStore(subscribe, getLang, () => "en");
}

/** Inline bilingual helper: returns Spanish (`es`) or English (`en`) based on active `lang`. */
export function tr(lang: Lang, es: string, en: string): string {
  return lang === "es" ? es : en;
}
