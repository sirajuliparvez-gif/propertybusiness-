"use client";

import { useEffect, useSyncExternalStore } from "react";

// The last few tenants and markets opened on this device, newest first, for the menu's
// "recently opened". Kept only in this browser; nothing is sent anywhere.
export type RecentPage = { href: string; label: string; detail?: string; kind: "tenant" | "property" };

const KEY = "recentPages";
const EVENT = "recentPages";
const MAX = 5;
const NONE: RecentPage[] = [];

let cachedRaw: string | null = null;
let cachedList: RecentPage[] = NONE;

function read(): RecentPage[] {
  let raw: string | null = null;
  try { raw = localStorage.getItem(KEY); } catch { return NONE; }
  if (raw === cachedRaw) return cachedList;
  cachedRaw = raw;
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    cachedList = Array.isArray(parsed)
      ? parsed.filter((item): item is RecentPage => typeof item?.href === "string" && item.href.startsWith("/") && typeof item?.label === "string").slice(0, MAX)
      : NONE;
  } catch {
    cachedList = NONE;
  }
  return cachedList;
}

function subscribe(notify: () => void) {
  const onStorage = (event: StorageEvent) => { if (event.key === KEY) notify(); };
  window.addEventListener(EVENT, notify);
  window.addEventListener("storage", onStorage);
  return () => { window.removeEventListener(EVENT, notify); window.removeEventListener("storage", onStorage); };
}

export function useRecentPages() {
  return useSyncExternalStore(subscribe, read, () => NONE);
}

function remember(page: RecentPage) {
  const next = [page, ...read().filter((item) => item.href !== page.href)].slice(0, MAX);
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { return; }
  window.dispatchEvent(new Event(EVENT));
}

// Put on a tenant's or a market's page: notes the visit.
export function RememberVisit({ href, label, detail, kind }: RecentPage) {
  useEffect(() => { remember({ href, label, detail, kind }); }, [href, label, detail, kind]);
  return null;
}
