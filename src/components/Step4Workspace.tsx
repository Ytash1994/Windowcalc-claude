import React, { useMemo, useState } from "react";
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

type SubTab = "specs" | "cutlist" | "pricing";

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
  onCopyText: (txt: string, msg?: string) => void;
  onToast: (msg: string, ms?: number) => void;
}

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
  onCopyText,
  onToast,
}: Step4WorkspaceProps) {
  const [subTab, setSubTab] = useState<SubTab>("specs");
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkDir, setBulkDir] = useState("");
  const [bulkColor, setBulkColor] = useState("");
  const [bulkGlass, setBulkGlass] = useState("");
  const [openWins, setOpenWins] = useState<Record<string, boolean>>({});
  const [openCuts, setOpenCuts] = useState<Record<string, boolean>>({});
  const [cutFilter, setCutFilter] = useState<string>("ALL");

  const pricing: PricingConfig = {
    ...DEFAULT_PRICING,
    ...(state.pricing || {}),
  };

  const s4 = useMemo(() => buildStep4ExportData(state, res, cat), [state, res, cat]);
  const { glassList, profileGroups } = s4;
  const { windowAreaSqM, glassAreaSqM } = s4.pricing;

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

  const money = (v: number) => `${v.toFixed(2)} ${pricing.currency || "د.أ"}`;

  const toggleWin = (n: string) =>
    setOpenWins((prev) => ({ ...prev, [n]: !prev[n] }));

  const allWinsOpen = res.data.length > 0 && res.data.every((d) => Boolean(openWins[d.n]));
  const toggleAllWins = () => {
    if (allWinsOpen) {
      setOpenWins({});
    } else {
      const next: Record<string, boolean> = {};
      res.data.forEach((d) => {
        next[d.n] = true;
      });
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
    if (allCutsOpen) {
      setOpenCuts({});
    } else {
      const next: Record<string, boolean> = {};
      allCutIds.forEach((id) => {
        next[id] = true;
      });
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

  const copyCutListText = (glassOnly = false) => {
    const u = UN[state.unit];
    const lines: string[] = [];
    lines.push(`✂️ ${glassOnly ? "قائمة طلب الزجاج" : "قائمة التقطيع (Cut List)"}`);
    if (pjName) lines.push(`المشروع: ${pjName}`);
    lines.push(`النوع: ${state.type} | عدد الشبابيك: ${res.qtotal}`);
    lines.push("────────────────────");

    if (glassList.length > 0) {
      lines.push("🪟 الزجاج (طول × عرض):");
      glassList.forEach((g) => {
        const typeTxt = g.glassType !== "غير محدد" ? ` [${g.glassType}]` : "";
        lines.push(`• ${g.gStr} × ${g.hStr} ${u}${typeTxt} — العدد: ${g.qty} (${g.areaSqM.toFixed(2)} م²) — شبابيك: ${g.winNums.join("، ")}`);
      });
      lines.push(`إجمالي مساحة الزجاج: ${glassAreaSqM.toFixed(2)} م²`);
    }

    if (!glassOnly && profileGroups.length > 0) {
      lines.push("");
      lines.push("📐 المقاطع والتقطيع:");
      profileGroups.forEach((grp) => {
        lines.push(`▸ ${grp.label}:`);
        grp.items.forEach((it) => {
          lines.push(`   • ${it.valueStr} ${u} × ${it.qty} (شبابيك: ${it.winNums.join("، ")})`);
        });
      });
    }

    const withSpecs = s4.specs.filter((sp) => sp.dir || sp.color || sp.glass || sp.note);
    if (!glassOnly && withSpecs.length > 0) {
      lines.push("");
      lines.push("📝 تفاصيل الشبابيك:");
      withSpecs.forEach((sp) => {
        const parts = [
          sp.dir && `الفتح: ${sp.dir}`,
          sp.color && `اللون: ${sp.color}`,
          sp.glass && `الزجاج: ${sp.glass}`,
          sp.note && `ملاحظة: ${sp.note}`,
        ].filter(Boolean);
        lines.push(`• شباك #${sp.num}${sp.name ? ` (${sp.name})` : ""}: ${parts.join(" | ")}`);
      });
    }

    onCopyText(lines.join("\n"), glassOnly ? "تم نسخ قائمة الزجاج ✓" : "تم نسخ قائمة التقطيع ✓");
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
    if (p.windowRate > 0) {
      lines.push(`  السعر (${p.windowRate} ${p.currency}/م²): ${money(p.winSubtotal)}`);
    }
    if (p.glassRate > 0) {
      lines.push(`• إجمالي مساحة الزجاج: ${glassAreaSqM.toFixed(2)} م²`);
      lines.push(`  السعر (${p.glassRate} ${p.currency}/م²): ${money(p.glassSubtotal)}`);
    }
    if (p.installCost > 0) {
      lines.push(`• تركيب وإضافات: ${money(p.installCost)}`);
    }
    if (p.discountAmt > 0) {
      lines.push(`• خصم (${p.discountPct}%): − ${money(p.discountAmt)}`);
    }
    lines.push("────────────────────");
    lines.push(`💰 الإجمالي النهائي: ${money(p.grandTotal)}`);
    lines.push("");
    lines.push(`${SIG_NAME} — ${SIG_PHONE}`);
    onCopyText(lines.join("\n"), "تم نسخ عرض السعر للعميل ✓");
  };

  return (
    <section className="step s4w">
      <div className="s4w-head">
        <h2>التفاصيل والتقطيع والتسعير</h2>
        <p className="lead" style={{ marginBottom: 0 }}>
          خطوة اختيارية: اضغط على أي شباك أو قسم لفتحه ومعاينته أو تعبئته، ومن «حفظ ومشاركة» اختر تنزيلاً منفصلاً أو مدمجاً مع النتائج.
        </p>
      </div>

      {/* التبويبات الفرعية داخل التاب الرابعة */}
      <div className="seg s4w-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "specs"}
          className={subTab === "specs" ? "on" : ""}
          onClick={() => setSubTab("specs")}
        >
          🪟 التفاصيل
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "cutlist"}
          className={subTab === "cutlist" ? "on" : ""}
          onClick={() => setSubTab("cutlist")}
        >
          ✂️ التقطيع
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "pricing"}
          className={subTab === "pricing" ? "on" : ""}
          onClick={() => setSubTab("pricing")}
        >
          💰 التسعير
        </button>
      </div>

      {/* ==================== 1. تفاصيل ومواصفات الشبابيك (مطوية افتراضياً) ==================== */}
      {subTab === "specs" && (
        <div className="s4w-pane">
          {/* شريط التطبيق السريع — مطوي افتراضياً */}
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
                    <input
                      list="s4w-dir-list"
                      placeholder="مثلاً: سحاب"
                      value={bulkDir}
                      onChange={(e) => setBulkDir(e.target.value)}
                    />
                  </label>
                  <label className="s4w-field">
                    <span>لون الألمنيوم</span>
                    <input
                      list="s4w-color-list"
                      placeholder="مثلاً: رمادي"
                      value={bulkColor}
                      onChange={(e) => setBulkColor(e.target.value)}
                    />
                  </label>
                  <label className="s4w-field">
                    <span>نوع الزجاج</span>
                    <input
                      list="s4w-glass-list"
                      placeholder="مثلاً: دبل عاكس"
                      value={bulkGlass}
                      onChange={(e) => setBulkGlass(e.target.value)}
                    />
                  </label>
                </div>
                <button
                  type="button"
                  className="btn p sm"
                  style={{ width: "100%", marginTop: 10 }}
                  onClick={handleBulkApply}
                >
                  ✓ تطبيق على كل الشبابيك ({res.data.length})
                </button>
              </div>
            )}
          </div>

          <datalist id="s4w-dir-list">
            {DIR_PRESETS.map((x) => <option key={x} value={x} />)}
          </datalist>
          <datalist id="s4w-color-list">
            {COLOR_PRESETS.map((x) => <option key={x} value={x} />)}
          </datalist>
          <datalist id="s4w-glass-list">
            {GLASS_PRESETS.map((x) => <option key={x} value={x} />)}
          </datalist>

          {/* زر فتح/طي كل الشبابيك */}
          <div className="s4w-toolbar">
            <span className="s4w-count">الشبابيك ({res.data.length}) — اضغط على الشباك للتعبئة</span>
            <button type="button" className="s4w-mini-btn" onClick={toggleAllWins}>
              {allWinsOpen ? "▲ طي الكل" : "▼ فتح الكل"}
            </button>
          </div>

          {/* بطاقات الشبابيك — مطوية افتراضياً وتعرض الرقم والاسم والقياس فقط */}
          {res.data.map((d) => {
            const isOpen = Boolean(openWins[d.n]);
            const filledTags = [d.row.dir, d.row.color, d.row.glass, d.row.note]
              .map((v) => (v || "").trim())
              .filter(Boolean);
            return (
              <div key={d.n} className={`card s4w-acc${isOpen ? " open" : ""}`}>
                <button
                  type="button"
                  className="s4w-acc-btn"
                  aria-expanded={isOpen}
                  onClick={() => toggleWin(d.n)}
                >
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
                        <input
                          list="s4w-color-list"
                          placeholder="أبيض، رمادي..."
                          value={d.row.color || ""}
                          onChange={(e) => onUpdateRowSpec(d.row, { color: e.target.value.slice(0, 40) })}
                        />
                      </label>
                      <label className="s4w-field">
                        <span>الزجاج</span>
                        <input
                          list="s4w-glass-list"
                          placeholder="دبل عاكس..."
                          value={d.row.glass || ""}
                          onChange={(e) => onUpdateRowSpec(d.row, { glass: e.target.value.slice(0, 40) })}
                        />
                      </label>
                      <label className="s4w-field">
                        <span>ملاحظة</span>
                        <input
                          placeholder="مطبخ، شفاط..."
                          value={d.row.note || ""}
                          onChange={(e) => onUpdateRowSpec(d.row, { note: e.target.value.slice(0, 80) })}
                        />
                      </label>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* ==================== 2. قائمة التقطيع (مطوية افتراضياً مع اختيار الأقسام) ==================== */}
      {subTab === "cutlist" && (
        <div className="s4w-pane">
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
                const lines: string[] = [];
                lines.push("✂️ قائمة التقطيع المحددة (Cut List)");
                if (pjName) lines.push(`المشروع: ${pjName}`);
                lines.push(`النوع: ${state.type} | عدد الشبابيك: ${res.qtotal}`);
                lines.push("────────────────────");
                if (filtered.glassList.length > 0) {
                  lines.push("🪟 الزجاج (طول × عرض):");
                  filtered.glassList.forEach((g) => {
                    const typeTxt = g.glassType !== "غير محدد" ? ` [${g.glassType}]` : "";
                    lines.push(`• ${g.gStr} × ${g.hStr} ${u}${typeTxt} — العدد: ${g.qty} (${g.areaSqM.toFixed(2)} م²) — شبابيك: ${g.winNums.join("، ")}`);
                  });
                }
                if (filtered.profileGroups.length > 0) {
                  if (filtered.glassList.length > 0) lines.push("");
                  lines.push("📐 المقاطع المختارة:");
                  filtered.profileGroups.forEach((grp) => {
                    lines.push(`▸ ${grp.label}:`);
                    grp.items.forEach((it) => {
                      lines.push(`   • ${it.valueStr} ${u} × ${it.qty} (شبابيك: ${it.winNums.join("، ")})`);
                    });
                  });
                }
                onCopyText(lines.join("\n"), `تم نسخ الأقسام المحددة (${selectedCutCount}) ✓`);
              }}
            >
              📋 نسخ المحدد ({selectedCutCount})
            </button>
            {glassList.length > 0 && (
              <button type="button" className="btn g sm" onClick={() => copyCutListText(true)}>
                🪟 نسخ الزجاج فقط
              </button>
            )}
          </div>

          <div className="s4w-toolbar">
            <span className="s4w-count">المحدد للتصدير: {selectedCutCount} من {allSectionIds.length}</span>
            <div className="s4w-tbtns">
              <button type="button" className="s4w-mini-btn" onClick={toggleAllCutSel}>
                {allCutsSelected ? "☐ إلغاء الكل" : "☑ تحديد الكل"}
              </button>
              <button type="button" className="s4w-mini-btn" onClick={toggleAllCuts}>
                {allCutsOpen ? "▲ طي الكل" : "▼ فتح الكل"}
              </button>
            </div>
          </div>

          {/* قائمة الزجاج المجمّعة — مطوية افتراضياً مع مربع اختيار */}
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
                <button
                  type="button"
                  className="s4w-acc-btn"
                  aria-expanded={Boolean(openCuts["__GLASS__"])}
                  onClick={() => toggleCut("__GLASS__")}
                >
                  <span className="s4w-acc-title">
                    🪟 قائمة طلب الزجاج ({glassAreaSqM.toFixed(2)} م²)
                  </span>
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
                          <th>المساحة (م²)</th>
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

          {/* فلتر المقاطع */}
          {profileGroups.length > 1 && (
            <div className="s4w-filter-row">
              <label className="s4w-filter-lbl">
                <span>تصفية حسب المقطع:</span>
                <select
                  className="s4w-select"
                  value={cutFilter}
                  onChange={(e) => {
                    const val = e.target.value;
                    setCutFilter(val);
                    if (val !== "ALL") {
                      setOpenCuts((prev) => ({ ...prev, [val]: true }));
                    }
                  }}
                >
                  <option value="ALL">الكل ({profileGroups.length} مقطع)</option>
                  {profileGroups.map((g) => (
                    <option key={g.label} value={g.label}>
                      {g.label} ({g.items.length})
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}

          {/* بطاقات المقاطع — مطوية افتراضياً مع مربع اختيار لكل مقطع */}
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
                  <button
                    type="button"
                    className="s4w-acc-btn"
                    aria-expanded={isOpen}
                    onClick={() => toggleCut(grp.label)}
                  >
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
                            <th>المقاس ({UN[state.unit]})</th>
                            <th>العدد</th>
                            <th>أرقام الشبابيك</th>
                          </tr>
                        </thead>
                        <tbody>
                          {grp.items.map((it) => (
                            <tr key={it.valueStr}>
                              <td>
                                <button
                                  type="button"
                                  className="s4w-copyval"
                                  onClick={() => onCopyText(it.valueStr, `تم نسخ ${it.valueStr}`)}
                                >
                                  {it.valueStr}
                                </button>
                              </td>
                              <td><span className="s4w-pill">× {it.qty}</span></td>
                              <td className="s4w-nums">{it.winNums.join("، ")}</td>
                            </tr>
                          ))}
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

      {/* ==================== 3. التسعير وعرض السعر ==================== */}
      {subTab === "pricing" && (
        <div className="s4w-pane">
          <div className="card s4w-pricecard">
            <div className="s4w-card-title">💰 إعدادات التسعير</div>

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
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder="مثلاً: 85"
                  value={pricing.windowRate}
                  onChange={(e) => onUpdatePricing({ windowRate: e.target.value })}
                />
              </label>
              <label className="s4w-field">
                <span>سعر متر الزجاج — اختياري ({pricing.currency}/م²)</span>
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder="اتركه فارغاً إن كان مشمولاً"
                  value={pricing.glassRate}
                  onChange={(e) => onUpdatePricing({ glassRate: e.target.value })}
                />
              </label>
              <label className="s4w-field">
                <span>تركيب / نقل / إضافات ({pricing.currency})</span>
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder="0"
                  value={pricing.installCost}
                  onChange={(e) => onUpdatePricing({ installCost: e.target.value })}
                />
              </label>
              <label className="s4w-field">
                <span>خصم (%)</span>
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder="0"
                  value={pricing.discountPct}
                  onChange={(e) => onUpdatePricing({ discountPct: e.target.value })}
                />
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

            <button
              type="button"
              className="btn p"
              style={{ width: "100%", marginTop: 12 }}
              onClick={copyQuoteText}
            >
              💬 نسخ عرض السعر للعميل (واتساب)
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
