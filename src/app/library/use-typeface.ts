"use client";

import { useEffect, useState } from "react";

import type { TypefaceId } from "@/components/settings/types";
import { TYPEFACES } from "@/components/settings/typefaces";

const STORAGE_KEY = "foleyard:typeface";

export function loadTypeface(): TypefaceId {
  if (typeof window === "undefined") return TYPEFACES[0].id;
  const stored = window.localStorage.getItem(STORAGE_KEY);
  return TYPEFACES.some((face) => face.id === stored)
    ? (stored as TypefaceId)
    : TYPEFACES[0].id;
}

export function applyTypeface(id: TypefaceId) {
  if (typeof document === "undefined") return;
  const face = TYPEFACES.find((entry) => entry.id === id) ?? TYPEFACES[0];
  document.documentElement.style.setProperty("--font-ui", face.stack);
}

/** Active UI typeface, persisted per device. */
export function useTypeface() {
  const [typeface, setTypefaceState] = useState<TypefaceId>(loadTypeface);

  useEffect(() => {
    applyTypeface(typeface);
    window.localStorage.setItem(STORAGE_KEY, typeface);
  }, [typeface]);

  return { typeface, setTypeface: setTypefaceState };
}
