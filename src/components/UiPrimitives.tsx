import React, { useCallback, useEffect, useRef, useState } from "react";
import { AR_DIGITS, num } from "../engine/calc";

export function TypeIcon({ iconKey }: { iconKey: "a" | "b" | "c" | "d" | "e" }) {
  if (iconKey === "a") {
    return (
      <svg viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="6" y="7" width="52" height="11" rx="2" />
        <path d="M14 12.5h36" />
        <rect x="6" y="18" width="52" height="39" rx="3" />
        <path d="M23 18v39M41 18v39" />
        <path d="M12 37h5M29 37h6M47 37h5" />
      </svg>
    );
  }
  if (iconKey === "b") {
    return (
      <svg viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="4" y="14" width="56" height="38" rx="3" />
        <path d="M32 14v38" />
        <path d="M12 33h10M18 28l-6 5 6 5M52 33H42M46 28l6 5-6 5" />
      </svg>
    );
  }
  if (iconKey === "c") {
    return (
      <svg viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="6" y="8" width="52" height="12" rx="2" />
        <path d="M14 14h36" />
        <rect x="6" y="20" width="52" height="36" rx="3" />
        <path d="M32 20v36" />
        <path d="M16 40h8M40 40h8" />
      </svg>
    );
  }
  if (iconKey === "d") {
    return (
      <svg viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="6" y="12" width="52" height="40" rx="3" />
        <path d="M23 12v40M41 12v40" />
        <path d="M12 32h5M29 32h6M47 32h5" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="8" y="9" width="48" height="46" rx="3" />
      <path d="M20 32h24M32 20v24" />
    </svg>
  );
}

export function ScaledDecimalInput({
  storedCm,
  scaleFactor,
  placeholder,
  zeroAsEmpty = false,
  unsigned = false,
  onCommitCm,
}: {
  storedCm: string;
  scaleFactor: number;
  placeholder?: string;
  zeroAsEmpty?: boolean;
  unsigned?: boolean;
  onCommitCm: (nextCm: string) => void;
}) {
  const formatDisplay = useCallback(
    (rawCm: string) => {
      if (rawCm === "" || rawCm == null) return "";
      const n = num(rawCm);
      if (n === null || isNaN(n)) return rawCm;
      const val = Math.round((n / scaleFactor) * 1e6) / 1e6;
      if (zeroAsEmpty && val === 0) return "";
      return String(val);
    },
    [scaleFactor, zeroAsEmpty]
  );

  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState(() => formatDisplay(storedCm));
  const lastSentRef = useRef<string | null>(null);
  const prevScaleRef = useRef(scaleFactor);

  useEffect(() => {
    const scaleChanged = prevScaleRef.current !== scaleFactor;
    prevScaleRef.current = scaleFactor;
    if (!focused || scaleChanged || storedCm !== lastSentRef.current) {
      setDraft(formatDisplay(storedCm));
      if (scaleChanged || storedCm !== lastSentRef.current) {
        lastSentRef.current = null;
      }
    }
  }, [storedCm, scaleFactor, focused, formatDisplay]);

  return (
    <input
      inputMode="decimal"
      placeholder={placeholder}
      value={focused ? draft : formatDisplay(storedCm)}
      onFocus={() => {
        lastSentRef.current = null;
        setDraft(formatDisplay(storedCm));
        setFocused(true);
      }}
      onBlur={() => {
        setFocused(false);
        lastSentRef.current = null;
        setDraft(formatDisplay(storedCm));
      }}
      onChange={(ev) => {
        const cleaned = ev.target.value
          .replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)))
          .replace(/[٫،,]/g, ".")
          .replace(unsigned ? /[^0-9.]/g : /[^0-9.\-+]/g, "");
        setDraft(cleaned);
        if (cleaned === "" || cleaned === "." || cleaned === "-" || cleaned === "+") {
          const fallback = zeroAsEmpty ? "0" : "";
          lastSentRef.current = fallback;
          onCommitCm(fallback);
          return;
        }
        const parsed = num(cleaned);
        if (parsed !== null && !isNaN(parsed)) {
          const cmStr = String(Math.round(parsed * scaleFactor * 1e6) / 1e6);
          lastSentRef.current = cmStr;
          onCommitCm(cmStr);
        } else {
          lastSentRef.current = cleaned;
          onCommitCm(cleaned);
        }
      }}
    />
  );
}
