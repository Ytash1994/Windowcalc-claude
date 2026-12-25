import {
  BUILTIN_TYPE_NAMES,
  CKEY,
  DEF_TYPE_DEFS,
  KEY,
  PKEY,
  RKEY,
  buildResults,
  clean,
  createDefaultState,
  defaultLayout,
  syncLayoutWithCustom,
  validLayout,
} from "../engine/calc";
import { DEFAULT_PRICING } from "../components/Step4Workspace";
import type {
  AppState,
  PendingMode,
  RoundDir,
  SavedProject,
  StepNum,
  UnitCode,
  WindowRow,
} from "../types";

export const PALS: [string, string, string][] = [
  ["mouse", "جرافيت", "#66708a"],
  ["amoled", "AMOLED أسود", "#000000"],
  ["sunlit", "نهاري (تحت الشمس)", "#0b4fa8"],
  ["titanium", "تيتانيوم ونحاس", "#D97745"],
  ["crimson", "عنّابي ياقوتي", "#9F1239"],
  ["blue", "أزرق", "#0f6fd6"],
  ["navy", "كحلي ملكي", "#1e3a8a"],
  ["emerald", "زمردي", "#047857"],
  ["slate", "فحمي وذهبي", "#2b3440"],
  ["indigo", "نيلي", "#5a49d8"],
  ["coffee", "قهوة", "#8a5a3b"],
  ["cyan", "سماوي نيون", "#22E5FF"],
  ["violet", "بنفسجي نيون", "#B28DFF"],
  ["flame", "برتقالي ناري", "#FF6B3D"],
];

export const LEGACY_PAL_MAP: Record<string, string> = {
  bolt: "blue",
  teal: "emerald",
  forest: "emerald",
  steel: "navy",
  lime: "cyan",
  mint: "cyan",
  neon: "cyan",
  gold: "slate",
  amber: "flame",
};

export const DARK_ONLY_PALS = new Set(["mouse", "amoled", "cyan", "violet", "flame"]);

export const FONT_LEVELS: { level: number; scale: number; label: string }[] = [
  { level: 1, scale: 0.88, label: "صغير" },
  { level: 2, scale: 1, label: "عادي" },
  { level: 3, scale: 1.12, label: "كبير" },
  { level: 4, scale: 1.24, label: "كبير جداً" },
  { level: 5, scale: 1.36, label: "الأكبر" },
];

export const SNAP_KEYS = [
  "sel",
  "inc",
  "dec",
  "rel",
  "rnd",
  "gr",
  "custom",
  "cn",
  "utypes",
  "layout",
  "cascade",
] as const;

export interface ConfirmConfig {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
}

export interface PendingChoice {
  r: WindowRow;
  i: number;
  ml: boolean;
  mw: boolean;
  draftL: string;
  draftW: string;
}

export function withTrailingEmpty(rows: WindowRow[]): WindowRow[] {
  const r = rows[rows.length - 1];
  if (!r || r.L || r.W || r.p) return [...rows, { n: "", L: "", W: "" }];
  return rows;
}

export function hydrateState(rawObj: unknown): AppState {
  const s = createDefaultState();
  if (rawObj && typeof rawObj === "object" && !Array.isArray(rawObj)) {
    const o = rawObj as Record<string, unknown>;
    if (Array.isArray(o.utypes)) {
      s.utypes = o.utypes
        .filter((u): u is { name: string } => Boolean(u && typeof u === "object" && typeof (u as { name?: unknown }).name === "string"))
        .map((u) => ({ name: clean(u.name).trim() }))
        .filter((u) => u.name && !BUILTIN_TYPE_NAMES.includes(u.name));
    }
    if (typeof o.type === "string" && (DEF_TYPE_DEFS[o.type] || s.utypes.some((u) => u.name === o.type))) {
      s.type = o.type;
    }
    if (Array.isArray(o.rows)) {
      const rr = o.rows
        .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === "object"))
        .slice(0, 300)
        .map((r) => ({
          n: clean(String(r.n || "")).slice(0, 60),
          L: String(r.L == null ? "" : r.L).slice(0, 20),
          W: String(r.W == null ? "" : r.W).slice(0, 20),
          p: (["L", "W", "B"].includes(String(r.p)) ? String(r.p) : "") as PendingMode,
          q: String(r.q == null ? "" : r.q).replace(/[^0-9]/g, "").slice(0, 4),
          dir: r.dir ? clean(String(r.dir)).slice(0, 40) : undefined,
          color: r.color ? clean(String(r.color)).slice(0, 40) : undefined,
          glass: r.glass ? clean(String(r.glass)).slice(0, 40) : undefined,
          note: r.note ? clean(String(r.note)).slice(0, 80) : undefined,
        }));
      if (rr.length) s.rows = rr;
    }
    if (o.pricing && typeof o.pricing === "object") {
      const pr = o.pricing as Record<string, unknown>;
      s.pricing = {
        windowRate: String(pr.windowRate ?? "").slice(0, 20),
        glassRate: String(pr.glassRate ?? "").slice(0, 20),
        installCost: String(pr.installCost ?? "").slice(0, 20),
        discountPct: String(pr.discountPct ?? "").slice(0, 10),
        currency: clean(String(pr.currency || DEFAULT_PRICING.currency)).slice(0, 12) || DEFAULT_PRICING.currency,
      };
    }
    if (o.gr && typeof o.gr === "object") {
      const g = o.gr as { s?: unknown; d?: unknown };
      if (Number(g.s) > 0) {
        s.gr = {
          s: Number(g.s),
          d: (["n", "d", "u"].includes(String(g.d)) ? String(g.d) : "n") as RoundDir,
        };
      }
    }
    if (o.sel && typeof o.sel === "object") s.sel = o.sel as Record<string, boolean>;
    if (o.inc && typeof o.inc === "object") s.inc = o.inc as Record<string, string>;
    if (o.dec && typeof o.dec === "object") s.dec = o.dec as Record<string, string>;
    if (o.rel && typeof o.rel === "object") s.rel = o.rel as AppState["rel"];
    if (o.rnd && typeof o.rnd === "object") s.rnd = o.rnd as AppState["rnd"];
    if (o.custom && typeof o.custom === "object") s.custom = o.custom as AppState["custom"];
    s.cn = Number(o.cn) || 0;
    if (["m", "cm", "mm"].includes(String(o.unit))) s.unit = o.unit as UnitCode;
    s.cascade = o.cascade !== false;
    s.view = o.view === "table" ? "table" : "cards";
    s.layout = validLayout(o.layout) || defaultLayout();
    const svStep = Number(o.step);
    if ([1, 2, 3, 4, 5].includes(svStep)) s.step = svStep as StepNum;
  }
  return s;
}

export function loadInitialState(): AppState {
  let raw: Record<string, unknown> = {};
  try {
    const o = JSON.parse(localStorage.getItem(KEY) || "null");
    if (o && typeof o === "object") raw = o;
  } catch {
    // ignore
  }
  try {
    const r = JSON.parse(localStorage.getItem(RKEY) || "null");
    if (r && typeof r === "object" && !Array.isArray(r)) raw.rel = r;
  } catch {
    // ignore
  }
  try {
    const c = JSON.parse(localStorage.getItem(CKEY) || "null");
    if (c && typeof c === "object") {
      if (c.custom && typeof c.custom === "object") raw.custom = c.custom;
      if (c.cn) raw.cn = Math.max(Number(raw.cn) || 0, Number(c.cn) || 0);
      if (Array.isArray(c.utypes)) raw.utypes = c.utypes;
    }
  } catch {
    // ignore
  }

  const s = hydrateState(raw);
  Object.keys(s.custom).forEach((n) => {
    if (!Array.isArray(s.custom[n])) s.custom[n] = [];
    s.custom[n].forEach((c) => {
      c.name = clean(c.name);
      c.group = clean(c.group);
      s.cn = Math.max(s.cn, Number(String(c.id).slice(1)) || 0);
    });
  });
  s.layout = syncLayoutWithCustom(s);
  s.rows = withTrailingEmpty(s.rows);

  if (s.step >= 3) {
    const check = buildResults(s);
    if (!check.data.length) {
      s.step = 2;
    } else if (s.step === 3) {
      s.step = 4;
    }
  }
  return s;
}

export function loadSavedProjects(): SavedProject[] {
  try {
    const raw = JSON.parse(localStorage.getItem(PKEY) || "[]");
    if (!Array.isArray(raw)) return [];
    return raw.filter((p): p is SavedProject => Boolean(p && p.id && p.name && p.data));
  } catch {
    return [];
  }
}

export const dstr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
