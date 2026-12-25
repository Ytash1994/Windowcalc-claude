import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  SIG_NAME,
  SIG_PHONE,
  UF,
  UN,
  fdim,
  fmt,
  num,
  r6,
  shownV,
} from "../engine/calc";
import type { RuntimeCatalog } from "../engine/calc";
import type {
  AppState,
  BuildResult,
  PricingConfig,
  Step4CutGroup,
  Step4CutItem,
  Step4ExportData,
  Step4GlassCutItem,
  Step4SpecRow,
  WindowRow,
} from "../types";
import {
  DEFAULT_ACCESSORY_RATES,
  calculateAccessories,
  optimizeStockBars,
} from "../utils/workshopTools";
import type { AccessoryRates, StockCutPiece } from "../utils/workshopTools";

export const DEFAULT_PRICING: PricingConfig = {
  windowRate: "",
  glassRate: "",
  installCost: "",
  discountPct: "",
  currency: "د.أ",
};

const DIR_PRESETS = ["سحاب", "مفصلي يمين", "مفصلي يسار", "قلاب", "ثابت"];
const COLOR_PRESETS = ["أبيض", "رمادي أنثراسيت", "بني", "أسود", "شمبانيا", "خشبي"];
const GLASS_PRESETS = ["دبل شفاف", "دبل عاكس", "دبل مثلج", "مفرد 6 مم"];
const CURRENCY_PRESETS = ["د.أ", "ر.س", "$"];
const BAR_PRESETS_CM = [600, 580, 650];

type ActiveTool = null | "specs" | "cutlist" | "bars" | "accessories" | "pricing" | "labels";

export interface Step4ExportOptions {
  cutSel?: Record<string, boolean>;
  includeSpecs?: boolean;
  includeCutList?: boolean;
  includePricing?: boolean;
}

/** Pure builder shared by Step 4 UI and merged/separate Excel & PDF exporters */
export function buildStep4ExportData(
  state: AppState,
  res: BuildResult,
  cat: RuntimeCatalog,
  opts?: Step4ExportOptions
): Step4ExportData {
  const pricing: PricingConfig = {
    ...DEFAULT_PRICING,
    ...(state.pricing || {}),
  };
  const toMeters = UF[state.unit] / 100;
  let wSqM = 0;
  let gSqM = 0;

  const allSpecs: Step4SpecRow[] = res.data.map((d) => {
    if (d.L !== null && d.W !== null) {
      const awVal = shownV(state, "AW", d.res["AW"] ?? "", true);
      if (typeof awVal === "number" && awVal > 0) {
        wSqM += awVal * toMeters * toMeters * d.q;
      } else {
        const lCm = d.L * UF[state.unit];
        const wCm = d.W * UF[state.unit];
        wSqM += ((lCm + 10) / 100) * ((wCm + 10) / 100) * d.q;
      }
      const agVal = shownV(state, "AG", d.res["AG"] ?? "", true);
      if (typeof agVal === "number" && agVal > 0) {
        gSqM += agVal * toMeters * toMeters * d.q;
      } else {
        const gVal = shownV(state, "G", d.res["G"] ?? "", false);
        const hVal = shownV(state, "H", d.res["H"] ?? "", false);
        if (typeof gVal === "number" && typeof hVal === "number" && gVal > 0 && hVal > 0) {
          gSqM += gVal * toMeters * (hVal * toMeters) * d.q;
        }
      }
    }
    const dim = `${d.L !== null ? fmt(d.L, state.unit) : "—"} × ${d.W !== null ? fmt(d.W, state.unit) : "—"}`;
    return {
      num: d.n,
      name: d.nm || "",
      dim,
      qty: d.q,
      dir: (d.row.dir || "").trim(),
      color: (d.row.color || "").trim(),
      glass: (d.row.glass || "").trim(),
      note: (d.row.note || "").trim(),
    };
  });

  const includeSpecs = opts?.includeSpecs !== false;
  const includeCutList = opts?.includeCutList !== false;
  const includePricing = opts?.includePricing !== false;
  const cutSel = opts?.cutSel;
  const isCutSelected = (id: string) => !cutSel || cutSel[id] !== false;

  const specs = includeSpecs ? allSpecs : [];
  const hasAnySpec = specs.some((s) => Boolean(s.dir || s.color || s.glass || s.note));
  const windowAreaSqM = r6(wSqM);
  const glassAreaSqM = r6(gSqM);

  const linearKeys = res.keys.filter((k) => fdim(cat, k) === 1 && k !== "G" && k !== "H");
  const profileGroups: Step4CutGroup[] = [];

  if (includeCutList) {
    linearKeys.forEach((k) => {
      const label = cat.LABEL[k] || k;
      if (!isCutSelected(label)) return;
      const m = new Map<string, Step4CutItem & { valueNum: number }>();
      res.data.forEach((d) => {
        const val = shownV(state, k, d.res[k], false);
        if (typeof val !== "number" || val <= 0) return;
        const vStr = fmt(val, state.unit);
        let item = m.get(vStr);
        if (!item) {
          item = { valueStr: vStr, valueNum: val, qty: 0, winNums: [] };
          m.set(vStr, item);
        }
        item.qty += d.q;
        item.winNums.push(d.n);
      });
      if (m.size > 0) {
        const items = [...m.values()]
          .sort((a, b) => b.valueNum - a.valueNum)
          .map(({ valueStr, qty, winNums }) => ({ valueStr, qty, winNums }));
        profileGroups.push({ label, items });
      }
    });
  }

  const gMap = new Map<string, Step4GlassCutItem>();
  if (includeCutList && isCutSelected("__GLASS__")) {
    res.data.forEach((d) => {
      const gVal = shownV(state, "G", d.res["G"] ?? "", false);
      const hVal = shownV(state, "H", d.res["H"] ?? "", false);
      if (typeof gVal !== "number" || typeof hVal !== "number" || gVal <= 0 || hVal <= 0) return;
      const gStr = fmt(gVal, state.unit);
      const hStr = fmt(hVal, state.unit);
      const gType = (d.row.glass || "").trim() || "غير محدد";
      const mapKey = `${gStr}|${hStr}|${gType}`;
      let entry = gMap.get(mapKey);
      if (!entry) {
        entry = { gStr, hStr, glassType: gType, qty: 0, areaSqM: 0, winNums: [] };
        gMap.set(mapKey, entry);
      }
      entry.qty += d.q;
      entry.areaSqM = r6(entry.areaSqM + gVal * toMeters * (hVal * toMeters) * d.q);
      entry.winNums.push(d.n);
    });
  }

  const glassList = [...gMap.values()].sort((a, b) => b.qty - a.qty || b.areaSqM - a.areaSqM);

  const windowRate = Math.max(0, num(pricing.windowRate) || 0);
  const glassRate = Math.max(0, num(pricing.glassRate) || 0);
  const installCost = Math.max(0, num(pricing.installCost) || 0);
  const discountPct = Math.min(100, Math.max(0, num(pricing.discountPct) || 0));
  const winSubtotal = r6(windowAreaSqM * windowRate);
  const glassSubtotal = r6(glassAreaSqM * glassRate);
  const gross = r6(winSubtotal + glassSubtotal + installCost);
  const discountAmt = r6((gross * discountPct) / 100);
  const grandTotal = r6(Math.max(0, gross - discountAmt));
  const perWindow = res.qtotal > 0 ? r6(grandTotal / res.qtotal) : 0;

  return {
    unitLabel: UN[state.unit],
    specs,
    hasAnySpec,
    glassList,
    profileGroups,
    hidePricing: !includePricing,
    pricing: {
      currency: pricing.currency || "د.أ",
      windowAreaSqM,
      glassAreaSqM,
      windowRate,
      glassRate,
      winSubtotal,
      glassSubtotal,
      installCost,
      discountPct,
      discountAmt,
      grandTotal,
      perWindow,
      totalWindows: res.qtotal,
    },
  };
}

interface Step4WorkspaceProps {
  state: AppState;
  res: BuildResult;
  cat: RuntimeCatalog;
  pjName: string;
  cutSel: Record<string, boolean>;
  onChangeCutSel: (next: Record<string, boolean>) => void;
  onUpdateRowSpec: (rowRef: WindowRow, patch: Partial<WindowRow>) => void;
  onApplySpecsToAll: (patch: Partial<WindowRow>) => void;
  onUpdatePricing: (patch: Partial<PricingConfig>) => void;
  onExportLabelsPdf: (mode: "save" | "share") => void;
  onCopyText: (txt: string, msg?: string) => void;
  onToast: (msg: string, ms?: number) => void;
}

const TOOL_TITLES: Record<Exclude<ActiveTool, null>, string> = {
  specs: "🪟 تفاصيل الشبابيك",
  cutlist: "✂️ التقطيع ووضع الورشة",
  bars: "🪚 حاسبة القضبان وتقليل الهدر",
  accessories: "🔩 حاسبة الإكسسوارات",
  pricing: "💰 التسعير وعرض السعر",
  labels: "🏷️ ملصقات الشبابيك (PDF)",
};

export default function Step4Workspace({
  state,
  res,
  cat,
  pjName,
  cutSel,
  onChangeCutSel,
  onUpdateRowSpec,
  onApplySpecsToAll,
  onUpdatePricing,
  onExportLabelsPdf,
  onCopyText,
  onToast,
}: Step4WorkspaceProps) {
  const [activeTool, setActiveTool] = useState<ActiveTool>(null);

  // Specs state
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkDir, setBulkDir] = useState("");
  const [bulkColor, setBulkColor] = useState("");
  const [bulkGlass, setBulkGlass] = useState("");
  const [openWins, setOpenWins] = useState<Record<string, boolean>>({});

  // Cut list + Workshop mode state
  const [openCuts, setOpenCuts] = useState<Record<string, boolean>>({});
  const [cutFilter, setCutFilter] = useState<string>("ALL");
  const [doneCuts, setDoneCuts] = useState<Record<string, boolean>>(() => {
    try {
      return JSON.parse(localStorage.getItem("winCalcDoneCutsV1") || "{}");
    } catch {
      return {};
    }
  });
  const [wakeOn, setWakeOn] = useState(false);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);

  // Stock Bar Optimizer state
  const [barProfile, setBarProfile] = useState<string>("");
  const [barLenCm, setBarLenCm] = useState<string>("600");
  const [kerfCm, setKerfCm] = useState<string>("0.3");

  // Accessories state
  const [accRates, setAccRates] = useState<AccessoryRates>(DEFAULT_ACCESSORY_RATES);
  const [accEditOpen, setAccEditOpen] = useState(false);

  const pricing: PricingConfig = {
    ...DEFAULT_PRICING,
    ...(state.pricing || {}),
  };

  const s4 = useMemo(() => buildStep4ExportData(state, res, cat), [state, res, cat]);
  const { glassList, profileGroups } = s4;
  const { windowAreaSqM, glassAreaSqM } = s4.pricing;

  // Persist cut progress
  useEffect(() => {
    try {
      localStorage.setItem("winCalcDoneCutsV1", JSON.stringify(doneCuts));
    } catch {
      // ignore
    }
  }, [doneCuts]);

  // Release Wake Lock on unmount
  useEffect(() => {
    return () => {
      void wakeLockRef.current?.release().catch(() => {});
    };
  }, []);

  const toggleWakeLock = async () => {
    if (wakeOn) {
      try {
        await wakeLockRef.current?.release();
      } catch {
        // ignore
      }
      wakeLockRef.current = null;
      setWakeOn(false);
      onToast("تم إيقاف وضع إبقاء الشاشة مضاءة");
      return;
    }
    const navAny = navigator as unknown as {
      wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> };
    };
    if (!navAny.wakeLock) {
      onToast("ميزة إبقاء الشاشة مضاءة غير مدعومة في هذا المتصفح", 3000);
      return;
    }
    try {
      wakeLockRef.current = await navAny.wakeLock.request("screen");
      setWakeOn(true);
      onToast("☀️ الشاشة ستبقى مضاءة أثناء العمل في الورشة");
    } catch {
      onToast("تعذّر تفعيل إبقاء الشاشة مضاءة", 2800);
    }
  };

  // Selection helpers
  const isCutChecked = (id: string) => cutSel[id] !== false;
  const toggleCutSel = (id: string) =>
    onChangeCutSel({ ...cutSel, [id]: !isCutChecked(id) });

  const allSectionIds = [
    ...(glassList.length > 0 ? ["__GLASS__"] : []),
    ...profileGroups.map((g) => g.label),
  ];
  const selectedCutCount = allSectionIds.filter((id) => isCutChecked(id)).length;
  const allCutsSelected = allSectionIds.length > 0 && selectedCutCount === allSectionIds.length;
  const toggleAllCutSel = () => {
    const next: Record<string, boolean> = {};
    allSectionIds.forEach((id) => {
      next[id] = !allCutsSelected;
    });
    onChangeCutSel(next);
  };

  // Cut completion progress across all profile cut rows
  const { totalCutRows, doneCutRows } = useMemo(() => {
    let total = 0;
    let done = 0;
    profileGroups.forEach((grp) => {
      grp.items.forEach((it) => {
        total++;
        if (doneCuts[`${grp.label}|${it.valueStr}`]) done++;
      });
    });
    return { totalCutRows: total, doneCutRows: done };
  }, [profileGroups, doneCuts]);

  const toggleDoneCut = (key: string) =>
    setDoneCuts((prev) => ({ ...prev, [key]: !prev[key] }));

  // Stock Bar Optimizer calculation for selected profile
  const activeBarProfile = barProfile && profileGroups.some((g) => g.label === barProfile)
    ? barProfile
    : profileGroups[0]?.label || "";

  const barPlan = useMemo(() => {
    const grp = profileGroups.find((g) => g.label === activeBarProfile);
    if (!grp) return null;
    const toCm = UF[state.unit];
    const pieces: StockCutPiece[] = [];
    grp.items.forEach((it) => {
      const valNum = num(it.valueStr);
      if (valNum === null || isNaN(valNum) || valNum <= 0) return;
      const lenCm = r6(valNum * toCm);
      for (let i = 0; i < it.qty; i++) {
        pieces.push({ lenCm, winNum: it.winNums[i] || it.winNums[0] || "" });
      }
    });
    return optimizeStockBars(
      pieces,
      num(barLenCm) || 600,
      num(kerfCm) ?? 0.3
    );
  }, [profileGroups, activeBarProfile, state.unit, barLenCm, kerfCm]);

  // Accessories calculation
  const accessories = useMemo(
    () => calculateAccessories(state, res, accRates),
    [state, res, accRates]
  );

  const money = (v: number) => `${v.toFixed(2)} ${pricing.currency || "د.أ"}`;

  const toggleWin = (n: string) =>
    setOpenWins((prev) => ({ ...prev, [n]: !prev[n] }));

  const allWinsOpen = res.data.length > 0 && res.data.every((d) => Boolean(openWins[d.n]));
  const toggleAllWins = () => {
    if (allWinsOpen) setOpenWins({});
    else {
      const next: Record<string, boolean> = {};
      res.data.forEach((d) => { next[d.n] = true; });
      setOpenWins(next);
    }
  };

  const toggleCut = (id: string) =>
    setOpenCuts((prev) => ({ ...prev, [id]: !prev[id] }));

  const visibleGroups =
    cutFilter === "ALL"
      ? profileGroups
      : profileGroups.filter((g) => g.label === cutFilter);

  const allCutIds = [
    ...(glassList.length > 0 ? ["__GLASS__"] : []),
    ...visibleGroups.map((g) => g.label),
  ];
  const allCutsOpen = allCutIds.length > 0 && allCutIds.every((id) => Boolean(openCuts[id]));
  const toggleAllCuts = () => {
    if (allCutsOpen) setOpenCuts({});
    else {
      const next: Record<string, boolean> = {};
      allCutIds.forEach((id) => { next[id] = true; });
      setOpenCuts(next);
    }
  };

  const handleBulkApply = () => {
    const patch: Partial<WindowRow> = {};
    if (bulkDir.trim()) patch.dir = bulkDir.trim();
    if (bulkColor.trim()) patch.color = bulkColor.trim();
    if (bulkGlass.trim()) patch.glass = bulkGlass.trim();
    if (!Object.keys(patch).length) {
      onToast("اختر لوناً أو زجاجاً أو اتجاه فتح أولاً");
      return;
    }
    onApplySpecsToAll(patch);
    setBulkOpen(false);
    onToast("تم التطبيق على جميع الشبابيك ✓");
  };

  const copyBarPlanText = () => {
    if (!barPlan || !activeBarProfile) return;
    const lines = [
      `🪚 خطة قص القضبان — ${activeBarProfile}`,
      ...(pjName ? [`المشروع: ${pjName}`] : []),
      `طول القضيب: ${barPlan.barLengthCm} سم | سماكة المنشار: ${barPlan.kerfCm} سم`,
      `عدد القضبان المطلوبة: ${barPlan.totalBars} قضيب | إجمالي الهدر: ${(barPlan.totalWasteCm / 100).toFixed(2)} م (${barPlan.wastePct}%)`,
      "────────────────────",
      ...barPlan.bars.map(
        (b, i) =>
          `قضيب #${i + 1}: ${b.cuts.map((c) => `${c.lenCm}`).join(" + ")} سم (المتبقي: ${b.wasteCm} سم)`
      ),
    ];
    onCopyText(lines.join("\n"), "تم نسخ خطة قص القضبان ✓");
  };

  const copyAccessoriesText = () => {
    const lines = [
      `🔩 قائمة الإكسسوارات واللوازم`,
      ...(pjName ? [`المشروع: ${pjName}`] : []),
      `النوع: ${state.type} | عدد الشبابيك: ${res.qtotal}`,
      "────────────────────",
      ...accessories.map((a) => `• ${a.name}: ${a.qty} ${a.unit} (${a.detail})`),
    ];
    onCopyText(lines.join("\n"), "تم نسخ قائمة الإكسسوارات ✓");
  };

  const copyQuoteText = () => {
    const colors = [...new Set(s4.specs.map((sp) => sp.color).filter(Boolean))];
    const glasses = [...new Set(s4.specs.map((sp) => sp.glass).filter(Boolean))];
    const p = s4.pricing;
    const lines: string[] = [];
    lines.push("📋 عرض سعر — أعمال الألمنيوم والشبابيك");
    if (pjName) lines.push(`المشروع: ${pjName}`);
    lines.push(`النوع: ${state.type}`);
    lines.push(`عدد الشبابيك: ${res.qtotal}`);
    if (colors.length) lines.push(`اللون: ${colors.join(" / ")}`);
    if (glasses.length) lines.push(`الزجاج: ${glasses.join(" / ")}`);
    lines.push("────────────────────");
    lines.push(`• إجمالي مساحة الشبابيك: ${windowAreaSqM.toFixed(2)} م²`);
    if (p.windowRate > 0) lines.push(`  السعر (${p.windowRate} ${p.currency}/م²): ${money(p.winSubtotal)}`);
    if (p.glassRate > 0) {
      lines.push(`• إجمالي مساحة الزجاج: ${glassAreaSqM.toFixed(2)} م²`);
      lines.push(`  السعر (${p.glassRate} ${p.currency}/م²): ${money(p.glassSubtotal)}`);
    }
    if (p.installCost > 0) lines.push(`• تركيب وإضافات: ${money(p.installCost)}`);
    if (p.discountAmt > 0) lines.push(`• خصم (${p.discountPct}%): − ${money(p.discountAmt)}`);
    lines.push("────────────────────");
    lines.push(`💰 الإجمالي النهائي: ${money(p.grandTotal)}`);
    lines.push("");
    lines.push(`${SIG_NAME} — ${SIG_PHONE}`);
    onCopyText(lines.join("\n"), "تم نسخ عرض السعر للعميل ✓");
  };

  const filledSpecsCount = s4.specs.filter((sp) => sp.dir || sp.color || sp.glass || sp.note).length;

  return (
    <section className="step s4w">
      {/* ==================== القائمة الرئيسية للتاب الرابعة (لوحة أزرار مرتّبة بدون عجقة) ==================== */}
      {activeTool === null ? (
        <>
          <div className="s4w-head">
            <h2>أدوات الورشة والتفاصيل</h2>
            <p className="lead" style={{ marginBottom: 0 }}>
              اختر الأداة التي تحتاجها فقط — كل أداة تفتح بصفحة مرتّبة وبسيطة، والباقي يبقى نظيفاً بدون ازدحام.
            </p>
          </div>

          <div className="s4w-launcher">
            <button type="button" className="s4w-tile" onClick={() => setActiveTool("specs")}>
              <span className="s4w-tile-ico">🪟</span>
              <b>تفاصيل الشبابيك</b>
              <small>اتجاه الفتح، اللون، الزجاج، ملاحظة</small>
              <span className="s4w-tile-meta">
                {filledSpecsCount > 0 ? `معبّأ ${filledSpecsCount} من ${res.data.length}` : `${res.data.length} شباك`}
              </span>
            </button>

            <button type="button" className="s4w-tile" onClick={() => setActiveTool("cutlist")}>
              <span className="s4w-tile-ico">✂️</span>
              <b>التقطيع ووضع الورشة</b>
              <small>المقاسات المجمّعة، تشطيب القص ✓، الشاشة المضاءة</small>
              <span className="s4w-tile-meta">
                {doneCutRows > 0 ? `تم قص ${doneCutRows}/${totalCutRows}` : `${allSectionIds.length} أقسام`}
              </span>
            </button>

            <button type="button" className="s4w-tile" onClick={() => setActiveTool("bars")}>
              <span className="s4w-tile-ico">🪚</span>
              <b>حاسبة القضبان (6م)</b>
              <small>عدد القضبان المطلوبة وتقليل الهدر</small>
              <span className="s4w-tile-meta">توزيع ذكي</span>
            </button>

            <button type="button" className="s4w-tile" onClick={() => setActiveTool("accessories")}>
              <span className="s4w-tile-ico">🔩</span>
              <b>حاسبة الإكسسوارات</b>
              <small>العجلات، الأقفال، الزوايا، الربر، الفرشاة</small>
              <span className="s4w-tile-meta">{res.qtotal} شباك</span>
            </button>

            <button type="button" className="s4w-tile" onClick={() => setActiveTool("pricing")}>
              <span className="s4w-tile-ico">💰</span>
              <b>التسعير وعرض السعر</b>
              <small>حساب التكلفة ونسخ العرض للعميل</small>
              <span className="s4w-tile-meta">
                {s4.pricing.grandTotal > 0 ? money(s4.pricing.grandTotal) : `${windowAreaSqM.toFixed(2)} م²`}
              </span>
            </button>

            <button type="button" className="s4w-tile" onClick={() => setActiveTool("labels")}>
              <span className="s4w-tile-ico">🏷️</span>
              <b>ملصقات الشبابيك</b>
              <small>بطاقات PDF للطباعة واللصق على كل شباك</small>
              <span className="s4w-tile-meta">{Math.max(1, Math.ceil(res.data.length / 8))} صفحة A4</span>
            </button>
          </div>
        </>
      ) : (
        <>
          {/* شريط الرجوع العلوي الواضح داخل أي أداة */}
          <div className="s4w-toolhead">
            <button type="button" className="s4w-backbtn" onClick={() => setActiveTool(null)}>
              → الأدوات
            </button>
            <b className="s4w-tooltitle">{TOOL_TITLES[activeTool]}</b>
          </div>

          {/* ==================== 1. تفاصيل ومواصفات الشبابيك ==================== */}
          {activeTool === "specs" && (
            <div className="s4w-pane">
              <div className="card s4w-acc">
                <button
                  type="button"
                  className="s4w-acc-btn"
                  aria-expanded={bulkOpen}
                  onClick={() => setBulkOpen((v) => !v)}
                >
                  <span className="s4w-acc-title">⚡ تطبيق سريع على جميع الشبابيك</span>
                  <span className="s4w-arrow">{bulkOpen ? "▲" : "▼"}</span>
                </button>
                {bulkOpen && (
                  <div className="s4w-acc-body">
                    <div className="s4w-grid3">
                      <label className="s4w-field">
                        <span>اتجاه الفتح</span>
                        <input list="s4w-dir-list" placeholder="مثلاً: سحاب" value={bulkDir} onChange={(e) => setBulkDir(e.target.value)} />
                      </label>
                      <label className="s4w-field">
                        <span>لون الألمنيوم</span>
                        <input list="s4w-color-list" placeholder="مثلاً: رمادي" value={bulkColor} onChange={(e) => setBulkColor(e.target.value)} />
                      </label>
                      <label className="s4w-field">
                        <span>نوع الزجاج</span>
                        <input list="s4w-glass-list" placeholder="مثلاً: دبل عاكس" value={bulkGlass} onChange={(e) => setBulkGlass(e.target.value)} />
                      </label>
                    </div>
                    <button type="button" className="btn p sm" style={{ width: "100%", marginTop: 10 }} onClick={handleBulkApply}>
                      ✓ تطبيق على كل الشبابيك ({res.data.length})
                    </button>
                  </div>
                )}
              </div>

              <datalist id="s4w-dir-list">{DIR_PRESETS.map((x) => <option key={x} value={x} />)}</datalist>
              <datalist id="s4w-color-list">{COLOR_PRESETS.map((x) => <option key={x} value={x} />)}</datalist>
              <datalist id="s4w-glass-list">{GLASS_PRESETS.map((x) => <option key={x} value={x} />)}</datalist>

              <div className="s4w-toolbar">
                <span className="s4w-count">الشبابيك ({res.data.length}) — اضغط على الشباك للتعبئة</span>
                <button type="button" className="s4w-mini-btn" onClick={toggleAllWins}>
                  {allWinsOpen ? "▲ طي الكل" : "▼ فتح الكل"}
                </button>
              </div>

              {res.data.map((d) => {
                const isOpen = Boolean(openWins[d.n]);
                const filledTags = [d.row.dir, d.row.color, d.row.glass, d.row.note]
                  .map((v) => (v || "").trim())
                  .filter(Boolean);
                return (
                  <div key={d.n} className={`card s4w-acc${isOpen ? " open" : ""}`}>
                    <button type="button" className="s4w-acc-btn" aria-expanded={isOpen} onClick={() => toggleWin(d.n)}>
                      <div className="s4w-wrow-left">
                        <span className="badge">{d.n}</span>
                        <div className="s4w-wmeta">
                          <div className="s4w-wline">
                            <b>{d.nm ? d.nm : `شباك ${d.n}`}</b>
                            {d.q > 1 && <span className="s4w-pill">× {d.q}</span>}
                          </div>
                          {filledTags.length > 0 && !isOpen && (
                            <div className="s4w-tags-preview">{filledTags.join(" · ")}</div>
                          )}
                        </div>
                      </div>
                      <div className="s4w-wrow-right">
                        <span className="s4w-dim">
                          {d.L !== null ? fmt(d.L, state.unit) : "⏳"} × {d.W !== null ? fmt(d.W, state.unit) : "⏳"} {UN[state.unit]}
                        </span>
                        <span className="s4w-arrow">{isOpen ? "▲" : "▼"}</span>
                      </div>
                    </button>
                    {isOpen && (
                      <div className="s4w-acc-body">
                        <div className="s4w-sec">
                          <span className="s4w-lbl">اتجاه الفتح:</span>
                          <div className="s4w-chips">
                            {DIR_PRESETS.map((opt) => (
                              <button
                                key={opt}
                                type="button"
                                className={`s4w-chip${d.row.dir === opt ? " on" : ""}`}
                                onClick={() => onUpdateRowSpec(d.row, { dir: d.row.dir === opt ? "" : opt })}
                              >
                                {opt}
                              </button>
                            ))}
                          </div>
                        </div>
                        <div className="s4w-grid3" style={{ marginTop: 10 }}>
                          <label className="s4w-field">
                            <span>اللون</span>
                            <input list="s4w-color-list" placeholder="أبيض، رمادي..." value={d.row.color || ""} onChange={(e) => onUpdateRowSpec(d.row, { color: e.target.value.slice(0, 40) })} />
                          </label>
                          <label className="s4w-field">
                            <span>الزجاج</span>
                            <input list="s4w-glass-list" placeholder="دبل عاكس..." value={d.row.glass || ""} onChange={(e) => onUpdateRowSpec(d.row, { glass: e.target.value.slice(0, 40) })} />
                          </label>
                          <label className="s4w-field">
                            <span>ملاحظة</span>
                            <input placeholder="مطبخ، شفاط..." value={d.row.note || ""} onChange={(e) => onUpdateRowSpec(d.row, { note: e.target.value.slice(0, 80) })} />
                          </label>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* ==================== 2. قائمة التقطيع ووضع الورشة ==================== */}
          {activeTool === "cutlist" && (
            <div className="s4w-pane">
              {/* شريط وضع الورشة: إبقاء الشاشة مضاءة + تقدم القص */}
              <div className="card s4w-wsbar">
                <div className="s4w-wsrow">
                  <button
                    type="button"
                    className={`s4w-wakebtn${wakeOn ? " on" : ""}`}
                    onClick={() => void toggleWakeLock()}
                  >
                    {wakeOn ? "☀️ الشاشة مضاءة (نشط)" : "☀️ إبقاء الشاشة مضاءة"}
                  </button>
                  {doneCutRows > 0 && (
                    <button
                      type="button"
                      className="s4w-mini-btn"
                      onClick={() => {
                        setDoneCuts({});
                        onToast("تم تصفير علامات القص");
                      }}
                    >
                      ↺ تصفير القص
                    </button>
                  )}
                </div>
                {totalCutRows > 0 && (
                  <div className="s4w-prog">
                    <div className="s4w-prog-txt">
                      <span>تقدم القص في الورشة</span>
                      <b>{doneCutRows} / {totalCutRows}</b>
                    </div>
                    <div className="s4w-prog-track">
                      <div
                        className="s4w-prog-fill"
                        style={{ width: `${Math.round((doneCutRows / totalCutRows) * 100)}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="s4w-actions">
                <button
                  type="button"
                  className="btn p sm"
                  onClick={() => {
                    if (selectedCutCount === 0) {
                      onToast("حدد قسماً واحداً على الأقل للنسخ");
                      return;
                    }
                    const filtered = buildStep4ExportData(state, res, cat, { cutSel });
                    const u = UN[state.unit];
                    const lines: string[] = ["✂️ قائمة التقطيع المحددة (Cut List)"];
                    if (pjName) lines.push(`المشروع: ${pjName}`);
                    lines.push(`النوع: ${state.type} | عدد الشبابيك: ${res.qtotal}`, "────────────────────");
                    if (filtered.glassList.length > 0) {
                      lines.push("🪟 الزجاج (طول × عرض):");
                      filtered.glassList.forEach((g) => {
                        const t = g.glassType !== "غير محدد" ? ` [${g.glassType}]` : "";
                        lines.push(`• ${g.gStr} × ${g.hStr} ${u}${t} — العدد: ${g.qty} (${g.areaSqM.toFixed(2)} م²)`);
                      });
                    }
                    if (filtered.profileGroups.length > 0) {
                      if (filtered.glassList.length > 0) lines.push("");
                      lines.push("📐 المقاطع المختارة:");
                      filtered.profileGroups.forEach((grp) => {
                        lines.push(`▸ ${grp.label}:`);
                        grp.items.forEach((it) => lines.push(`   • ${it.valueStr} ${u} × ${it.qty} (شبابيك: ${it.winNums.join("، ")})`));
                      });
                    }
                    onCopyText(lines.join("\n"), `تم نسخ الأقسام المحددة (${selectedCutCount}) ✓`);
                  }}
                >
                  📋 نسخ المحدد ({selectedCutCount})
                </button>
              </div>

              <div className="s4w-toolbar">
                <span className="s4w-count">المحدد: {selectedCutCount} من {allSectionIds.length}</span>
                <div className="s4w-tbtns">
                  <button type="button" className="s4w-mini-btn" onClick={toggleAllCutSel}>
                    {allCutsSelected ? "☐ إلغاء الكل" : "☑ تحديد الكل"}
                  </button>
                  <button type="button" className="s4w-mini-btn" onClick={toggleAllCuts}>
                    {allCutsOpen ? "▲ طي الكل" : "▼ فتح الكل"}
                  </button>
                </div>
              </div>

              {glassList.length > 0 && (
                <div className={`card s4w-acc${openCuts["__GLASS__"] ? " open" : ""}${!isCutChecked("__GLASS__") ? " off" : ""}`}>
                  <div className="s4w-acc-row">
                    <input
                      type="checkbox"
                      className="s4w-chk"
                      checked={isCutChecked("__GLASS__")}
                      aria-label="تضمين قائمة طلب الزجاج"
                      onChange={() => toggleCutSel("__GLASS__")}
                    />
                    <button type="button" className="s4w-acc-btn" aria-expanded={Boolean(openCuts["__GLASS__"])} onClick={() => toggleCut("__GLASS__")}>
                      <span className="s4w-acc-title">🪟 قائمة طلب الزجاج ({glassAreaSqM.toFixed(2)} م²)</span>
                      <div className="s4w-wrow-right">
                        <span className="s4w-pill">{glassList.length} مقاس</span>
                        <span className="s4w-arrow">{openCuts["__GLASS__"] ? "▲" : "▼"}</span>
                      </div>
                    </button>
                  </div>
                  {openCuts["__GLASS__"] && (
                    <div className="s4w-acc-body">
                      <div className="s4w-table-wrap">
                        <table className="s4w-tbl">
                          <thead>
                            <tr>
                              <th>الطول × العرض ({UN[state.unit]})</th>
                              <th>النوع</th>
                              <th>العدد</th>
                              <th>م²</th>
                              <th>الشبابيك</th>
                            </tr>
                          </thead>
                          <tbody>
                            {glassList.map((g, i) => (
                              <tr key={i}>
                                <td className="s4w-nowrap"><b>{g.gStr} × {g.hStr}</b></td>
                                <td>{g.glassType}</td>
                                <td><span className="s4w-pill">× {g.qty}</span></td>
                                <td>{g.areaSqM.toFixed(2)}</td>
                                <td className="s4w-nums">{g.winNums.join("، ")}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {profileGroups.length > 1 && (
                <div className="s4w-filter-row">
                  <label className="s4w-filter-lbl">
                    <span>تصفية المقطع:</span>
                    <select
                      className="s4w-select"
                      value={cutFilter}
                      onChange={(e) => {
                        const val = e.target.value;
                        setCutFilter(val);
                        if (val !== "ALL") setOpenCuts((prev) => ({ ...prev, [val]: true }));
                      }}
                    >
                      <option value="ALL">الكل ({profileGroups.length} مقطع)</option>
                      {profileGroups.map((g) => (
                        <option key={g.label} value={g.label}>{g.label} ({g.items.length})</option>
                      ))}
                    </select>
                  </label>
                </div>
              )}

              {visibleGroups.map((grp) => {
                const isOpen = Boolean(openCuts[grp.label]);
                const isSel = isCutChecked(grp.label);
                const totalPieces = grp.items.reduce((a, it) => a + it.qty, 0);
                return (
                  <div key={grp.label} className={`card s4w-acc${isOpen ? " open" : ""}${!isSel ? " off" : ""}`}>
                    <div className="s4w-acc-row">
                      <input
                        type="checkbox"
                        className="s4w-chk"
                        checked={isSel}
                        aria-label={`تضمين ${grp.label}`}
                        onChange={() => toggleCutSel(grp.label)}
                      />
                      <button type="button" className="s4w-acc-btn" aria-expanded={isOpen} onClick={() => toggleCut(grp.label)}>
                        <span className="s4w-acc-title">📐 {grp.label}</span>
                        <div className="s4w-wrow-right">
                          <span className="s4w-pill">× {totalPieces}</span>
                          <span className="s4w-arrow">{isOpen ? "▲" : "▼"}</span>
                        </div>
                      </button>
                    </div>
                    {isOpen && (
                      <div className="s4w-acc-body">
                        <div className="s4w-table-wrap">
                          <table className="s4w-tbl">
                            <thead>
                              <tr>
                                <th>قص✓</th>
                                <th>المقاس ({UN[state.unit]})</th>
                                <th>العدد</th>
                                <th>الشبابيك</th>
                              </tr>
                            </thead>
                            <tbody>
                              {grp.items.map((it) => {
                                const doneKey = `${grp.label}|${it.valueStr}`;
                                const isDone = Boolean(doneCuts[doneKey]);
                                return (
                                  <tr key={it.valueStr} className={isDone ? "s4w-cutdone" : ""}>
                                    <td>
                                      <input
                                        type="checkbox"
                                        className="s4w-chk"
                                        checked={isDone}
                                        aria-label={`تم قص ${it.valueStr}`}
                                        onChange={() => toggleDoneCut(doneKey)}
                                      />
                                    </td>
                                    <td>
                                      <button type="button" className="s4w-copyval" onClick={() => onCopyText(it.valueStr, `تم نسخ ${it.valueStr}`)}>
                                        {it.valueStr}
                                      </button>
                                    </td>
                                    <td><span className="s4w-pill">× {it.qty}</span></td>
                                    <td className="s4w-nums">{it.winNums.join("، ")}</td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* ==================== 3. حاسبة القضبان وتقليل الهدر (6 متر) ==================== */}
          {activeTool === "bars" && (
            <div className="s4w-pane">
              <div className="card">
                <div className="s4w-field" style={{ marginBottom: 10 }}>
                  <span>اختر المقطع لحساب قضبانه</span>
                  <select className="s4w-select" value={activeBarProfile} onChange={(e) => setBarProfile(e.target.value)}>
                    {profileGroups.map((g) => (
                      <option key={g.label} value={g.label}>{g.label}</option>
                    ))}
                  </select>
                </div>

                <div className="s4w-grid2">
                  <label className="s4w-field">
                    <span>طول القضيب (سم)</span>
                    <input type="text" inputMode="decimal" value={barLenCm} onChange={(e) => setBarLenCm(e.target.value)} />
                  </label>
                  <label className="s4w-field">
                    <span>سماكة شفرة المنشار (سم)</span>
                    <input type="text" inputMode="decimal" value={kerfCm} onChange={(e) => setKerfCm(e.target.value)} />
                  </label>
                </div>

                <div className="s4w-chips" style={{ marginTop: 8 }}>
                  {BAR_PRESETS_CM.map((len) => (
                    <button
                      key={len}
                      type="button"
                      className={`s4w-chip${String(len) === barLenCm ? " on" : ""}`}
                      onClick={() => setBarLenCm(String(len))}
                    >
                      {len / 100} متر ({len} سم)
                    </button>
                  ))}
                </div>
              </div>

              {barPlan && (
                <>
                  <div className="s4w-kpis">
                    <div className="card s4w-kpi">
                      <small>القضبان المطلوبة</small>
                      <strong>{barPlan.totalBars}</strong>
                      <span>قضيب</span>
                    </div>
                    <div className="card s4w-kpi">
                      <small>إجمالي الهدر</small>
                      <strong>{(barPlan.totalWasteCm / 100).toFixed(2)}</strong>
                      <span>متر</span>
                    </div>
                    <div className="card s4w-kpi">
                      <small>نسبة الهدر</small>
                      <strong>{barPlan.wastePct}%</strong>
                      <span>من الإجمالي</span>
                    </div>
                  </div>

                  {barPlan.oversized.length > 0 && (
                    <div className="card s4w-warn">
                      ⚠️ يوجد {barPlan.oversized.length} قطعة أطول من طول القضيب ({barPlan.barLengthCm} سم).
                    </div>
                  )}

                  <button type="button" className="btn p sm" style={{ width: "100%" }} onClick={copyBarPlanText}>
                    📋 نسخ خطة قص القضبان (للواتساب)
                  </button>

                  {barPlan.bars.map((bar, idx) => (
                    <div key={idx} className="card s4w-barcard">
                      <div className="s4w-barhead">
                        <b>قضيب #{idx + 1}</b>
                        <span className="s4w-dim">
                          المستخدم: {bar.usedCm} سم · المتبقي: {bar.wasteCm} سم
                        </span>
                      </div>
                      <div className="s4w-barviz">
                        {bar.cuts.map((c, ci) => (
                          <div
                            key={ci}
                            className="s4w-barseg"
                            style={{ width: `${Math.max(8, (c.lenCm / barPlan.barLengthCm) * 100)}%` }}
                            title={`${c.lenCm} سم (شباك #${c.winNum})`}
                          >
                            {c.lenCm}
                          </div>
                        ))}
                        {bar.wasteCm > 0 && (
                          <div className="s4w-barwaste" style={{ flex: 1 }}>
                            {bar.wasteCm}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </>
              )}
            </div>
          )}

          {/* ==================== 4. حاسبة الإكسسوارات ==================== */}
          {activeTool === "accessories" && (
            <div className="s4w-pane">
              <div className="card s4w-acc">
                <button type="button" className="s4w-acc-btn" onClick={() => setAccEditOpen((v) => !v)}>
                  <span className="s4w-acc-title">⚙ تعديل عدد القطع لكل شباك</span>
                  <span className="s4w-arrow">{accEditOpen ? "▲" : "▼"}</span>
                </button>
                {accEditOpen && (
                  <div className="s4w-acc-body">
                    <div className="s4w-grid2">
                      <label className="s4w-field">
                        <span>عجلات لكل شباك</span>
                        <input type="number" min={0} value={accRates.rollersPerWin} onChange={(e) => setAccRates((p) => ({ ...p, rollersPerWin: Math.max(0, Number(e.target.value) || 0) }))} />
                      </label>
                      <label className="s4w-field">
                        <span>أقفال ومقابض لكل شباك</span>
                        <input type="number" min={0} value={accRates.locksPerWin} onChange={(e) => setAccRates((p) => ({ ...p, locksPerWin: Math.max(0, Number(e.target.value) || 0) }))} />
                      </label>
                      <label className="s4w-field">
                        <span>زوايا تجميع لكل شباك</span>
                        <input type="number" min={0} value={accRates.cornersPerWin} onChange={(e) => setAccRates((p) => ({ ...p, cornersPerWin: Math.max(0, Number(e.target.value) || 0) }))} />
                      </label>
                      <label className="s4w-field">
                        <span>براغي لكل شباك</span>
                        <input type="number" min={0} value={accRates.screwsPerWin} onChange={(e) => setAccRates((p) => ({ ...p, screwsPerWin: Math.max(0, Number(e.target.value) || 0) }))} />
                      </label>
                    </div>
                  </div>
                )}
              </div>

              <div className="card">
                {accessories.map((a) => (
                  <div key={a.id} className="s4w-acc-item">
                    <div>
                      <b>{a.icon} {a.name}</b>
                      <small>{a.detail}</small>
                    </div>
                    <span className="s4w-pill">{a.qty} {a.unit}</span>
                  </div>
                ))}
              </div>

              <button type="button" className="btn p" style={{ width: "100%" }} onClick={copyAccessoriesText}>
                📋 نسخ قائمة الإكسسوارات (للطلب)
              </button>
            </div>
          )}

          {/* ==================== 5. التسعير وعرض السعر ==================== */}
          {activeTool === "pricing" && (
            <div className="s4w-pane">
              <div className="card s4w-pricecard">
                <div className="s4w-sec" style={{ marginBottom: 12 }}>
                  <span className="s4w-lbl">العملة:</span>
                  <div className="s4w-chips">
                    {CURRENCY_PRESETS.map((cur) => (
                      <button
                        key={cur}
                        type="button"
                        className={`s4w-chip${pricing.currency === cur ? " on" : ""}`}
                        onClick={() => onUpdatePricing({ currency: cur })}
                      >
                        {cur}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="s4w-grid2">
                  <label className="s4w-field">
                    <span>سعر متر الشباك ({pricing.currency}/م²)</span>
                    <input type="text" inputMode="decimal" placeholder="مثلاً: 85" value={pricing.windowRate} onChange={(e) => onUpdatePricing({ windowRate: e.target.value })} />
                  </label>
                  <label className="s4w-field">
                    <span>سعر متر الزجاج — اختياري ({pricing.currency}/م²)</span>
                    <input type="text" inputMode="decimal" placeholder="اتركه فارغاً إن كان مشمولاً" value={pricing.glassRate} onChange={(e) => onUpdatePricing({ glassRate: e.target.value })} />
                  </label>
                  <label className="s4w-field">
                    <span>تركيب / نقل / إضافات ({pricing.currency})</span>
                    <input type="text" inputMode="decimal" placeholder="0" value={pricing.installCost} onChange={(e) => onUpdatePricing({ installCost: e.target.value })} />
                  </label>
                  <label className="s4w-field">
                    <span>خصم (%)</span>
                    <input type="text" inputMode="decimal" placeholder="0" value={pricing.discountPct} onChange={(e) => onUpdatePricing({ discountPct: e.target.value })} />
                  </label>
                </div>
              </div>

              <div className="card s4w-summary">
                <div className="s4w-sum-row">
                  <span>إجمالي مساحة الشبابيك ({res.qtotal} شباك)</span>
                  <b>{windowAreaSqM.toFixed(2)} م²</b>
                </div>
                {s4.pricing.windowRate > 0 && (
                  <div className="s4w-sum-row">
                    <span>تكلفة الشبابيك ({s4.pricing.windowRate} {s4.pricing.currency}/م²)</span>
                    <b>{money(s4.pricing.winSubtotal)}</b>
                  </div>
                )}
                <div className="s4w-sum-row">
                  <span>إجمالي مساحة الزجاج</span>
                  <b>{glassAreaSqM.toFixed(2)} م²</b>
                </div>
                {s4.pricing.glassRate > 0 && (
                  <div className="s4w-sum-row">
                    <span>تكلفة الزجاج ({s4.pricing.glassRate} {s4.pricing.currency}/م²)</span>
                    <b>{money(s4.pricing.glassSubtotal)}</b>
                  </div>
                )}
                {s4.pricing.installCost > 0 && (
                  <div className="s4w-sum-row">
                    <span>تركيب وإضافات</span>
                    <b>{money(s4.pricing.installCost)}</b>
                  </div>
                )}
                {s4.pricing.discountAmt > 0 && (
                  <div className="s4w-sum-row s4w-disc">
                    <span>خصم ({s4.pricing.discountPct}%)</span>
                    <b>− {money(s4.pricing.discountAmt)}</b>
                  </div>
                )}
                <div className="s4w-total">
                  <div>
                    <span>الإجمالي النهائي للعرض</span>
                    {res.qtotal > 0 && s4.pricing.grandTotal > 0 && (
                      <small>متوسط الشباك الواحد: {money(s4.pricing.perWindow)}</small>
                    )}
                  </div>
                  <strong>{money(s4.pricing.grandTotal)}</strong>
                </div>
                <button type="button" className="btn p" style={{ width: "100%", marginTop: 12 }} onClick={copyQuoteText}>
                  💬 نسخ عرض السعر للعميل (واتساب)
                </button>
              </div>
            </div>
          )}

          {/* ==================== 6. ملصقات الشبابيك للطباعة (PDF) ==================== */}
          {activeTool === "labels" && (
            <div className="s4w-pane">
              <div className="card">
                <div className="s4w-card-title">🏷️ بطاقات جاهزة للطباعة واللصق على كل شباك</div>
                <p className="lead" style={{ marginTop: 0 }}>
                  يولّد ملف PDF بحجم A4 مقسّماً إلى <b>8 ملصقات في الصفحة</b> (يحتوي كل ملصق على رقم الشباك، اسمه، مقاسه، العدد، اتجاه الفتح، اللون، والزجاج).
                </p>

                <div className="s4w-lbl-preview">
                  {s4.specs.slice(0, 2).map((sp) => (
                    <div key={sp.num} className="s4w-lbl-card">
                      <div className="s4w-lbl-top">
                        <b>شباك #{sp.num}{sp.name ? ` — ${sp.name}` : ""}</b>
                        {sp.qty > 1 && <span>× {sp.qty}</span>}
                      </div>
                      <div className="s4w-lbl-dim">{sp.dim} {s4.unitLabel}</div>
                      <div className="s4w-lbl-sub">
                        {[sp.dir, sp.color, sp.glass].filter(Boolean).join(" · ") || state.type}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="s4w-actions" style={{ marginTop: 12 }}>
                  <button type="button" className="btn p" onClick={() => onExportLabelsPdf("save")}>
                    📄 تنزيل ملصقات PDF ({s4.specs.length})
                  </button>
                  <button type="button" className="btn g" onClick={() => onExportLabelsPdf("share")}>
                    📤 مشاركة الملصقات
                  </button>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
