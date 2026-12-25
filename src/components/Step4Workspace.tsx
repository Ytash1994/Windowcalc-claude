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
import type { AppState, BuildResult, PricingConfig, WindowRow } from "../types";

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

interface Step4WorkspaceProps {
  state: AppState;
  res: BuildResult;
  cat: RuntimeCatalog;
  pjName: string;
  onUpdateRowSpec: (rowRef: WindowRow, patch: Partial<WindowRow>) => void;
  onApplySpecsToAll: (patch: Partial<WindowRow>) => void;
  onUpdatePricing: (patch: Partial<PricingConfig>) => void;
  onCopyText: (txt: string, msg?: string) => void;
  onToast: (msg: string, ms?: number) => void;
}

interface CutItem {
  key: string;
  label: string;
  valueStr: string;
  valueNum: number;
  qty: number;
  winNums: string[];
}

interface GlassCutItem {
  gStr: string;
  hStr: string;
  glassType: string;
  qty: number;
  areaSqM: number;
  winNums: string[];
}

export default function Step4Workspace({
  state,
  res,
  cat,
  pjName,
  onUpdateRowSpec,
  onApplySpecsToAll,
  onUpdatePricing,
  onCopyText,
  onToast,
}: Step4WorkspaceProps) {
  const [subTab, setSubTab] = useState<SubTab>("specs");
  const [bulkDir, setBulkDir] = useState("");
  const [bulkColor, setBulkColor] = useState("");
  const [bulkGlass, setBulkGlass] = useState("");
  const [cutFilter, setCutFilter] = useState<string>("ALL");

  const pricing: PricingConfig = {
    ...DEFAULT_PRICING,
    ...(state.pricing || {}),
  };

  // Compute total window area (AW) and glass area (AG) in m² even if user hid them in Step 3
  const { windowAreaSqM, glassAreaSqM } = useMemo(() => {
    const toMeters = UF[state.unit] / 100;
    let wSqM = 0;
    let gSqM = 0;
    res.data.forEach((d) => {
      if (d.L !== null && d.W !== null) {
        const awVal = shownV(state, "AW", d.res["AW"] ?? "", true);
        if (typeof awVal === "number" && awVal > 0) {
          wSqM += awVal * toMeters * toMeters * d.q;
        } else {
          // Fallback: compute (L + 10cm) * (W + 10cm) in m²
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
    });
    return {
      windowAreaSqM: r6(wSqM),
      glassAreaSqM: r6(gSqM),
    };
  }, [res.data, state]);

  // Build aggregated Cut List (Profiles + Glass)
  const { profileGroups, glassList, profileKeys } = useMemo(() => {
    const linearKeys = res.keys.filter((k) => fdim(cat, k) === 1 && k !== "G" && k !== "H");
    const byField = new Map<string, Map<string, CutItem>>();

    linearKeys.forEach((k) => {
      const m = new Map<string, CutItem>();
      res.data.forEach((d) => {
        const val = shownV(state, k, d.res[k], false);
        if (typeof val !== "number" || val <= 0) return;
        const vStr = fmt(val, state.unit);
        let item = m.get(vStr);
        if (!item) {
          item = {
            key: k,
            label: cat.LABEL[k] || k,
            valueStr: vStr,
            valueNum: val,
            qty: 0,
            winNums: [],
          };
          m.set(vStr, item);
        }
        item.qty += d.q;
        item.winNums.push(d.n);
      });
      if (m.size > 0) {
        byField.set(k, m);
      }
    });

    const groups: { key: string; label: string; items: CutItem[] }[] = [];
    byField.forEach((m, k) => {
      const items = [...m.values()].sort((a, b) => b.valueNum - a.valueNum);
      groups.push({ key: k, label: cat.LABEL[k] || k, items });
    });

    // Glass cut list grouped by (G x H + glass type)
    const gMap = new Map<string, GlassCutItem>();
    const toMeters = UF[state.unit] / 100;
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
        entry = {
          gStr,
          hStr,
          glassType: gType,
          qty: 0,
          areaSqM: 0,
          winNums: [],
        };
        gMap.set(mapKey, entry);
      }
      entry.qty += d.q;
      entry.areaSqM = r6(entry.areaSqM + gVal * toMeters * (hVal * toMeters) * d.q);
      entry.winNums.push(d.n);
    });

    const gList = [...gMap.values()].sort((a, b) => b.qty - a.qty || b.areaSqM - a.areaSqM);
    return {
      profileGroups: groups,
      glassList: gList,
      profileKeys: groups.map((g) => ({ key: g.key, label: g.label })),
    };
  }, [res.data, res.keys, cat, state]);

  // Pricing calculation
  const pricingSummary = useMemo(() => {
    const wRate = Math.max(0, num(pricing.windowRate) || 0);
    const gRate = Math.max(0, num(pricing.glassRate) || 0);
    const install = Math.max(0, num(pricing.installCost) || 0);
    const discPct = Math.min(100, Math.max(0, num(pricing.discountPct) || 0));

    const winSubtotal = r6(windowAreaSqM * wRate);
    const glassSubtotal = r6(glassAreaSqM * gRate);
    const gross = r6(winSubtotal + glassSubtotal + install);
    const discountAmt = r6((gross * discPct) / 100);
    const grandTotal = r6(Math.max(0, gross - discountAmt));
    const perWindow = res.qtotal > 0 ? r6(grandTotal / res.qtotal) : 0;

    return {
      wRate,
      gRate,
      install,
      discPct,
      winSubtotal,
      glassSubtotal,
      gross,
      discountAmt,
      grandTotal,
      perWindow,
    };
  }, [pricing, windowAreaSqM, glassAreaSqM, res.qtotal]);

  const money = (v: number) => `${v.toFixed(2)} ${pricing.currency || "د.أ"}`;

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

    // Add specs summary if any window has direction/color/note
    const withSpecs = res.data.filter(
      (d) => d.row.dir || d.row.color || d.row.glass || d.row.note
    );
    if (!glassOnly && withSpecs.length > 0) {
      lines.push("");
      lines.push("📝 تفاصيل الشبابيك:");
      withSpecs.forEach((d) => {
        const parts = [
          d.row.dir && `الفتح: ${d.row.dir}`,
          d.row.color && `اللون: ${d.row.color}`,
          d.row.glass && `الزجاج: ${d.row.glass}`,
          d.row.note && `ملاحظة: ${d.row.note}`,
        ].filter(Boolean);
        lines.push(`• شباك #${d.n}${d.nm ? ` (${d.nm})` : ""}: ${parts.join(" | ")}`);
      });
    }

    onCopyText(lines.join("\n"), glassOnly ? "تم نسخ قائمة الزجاج ✓" : "تم نسخ قائمة التقطيع ✓");
  };

  const copyQuoteText = () => {
    const colors = [...new Set(res.data.map((d) => (d.row.color || "").trim()).filter(Boolean))];
    const glasses = [...new Set(res.data.map((d) => (d.row.glass || "").trim()).filter(Boolean))];
    const lines: string[] = [];
    lines.push("📋 عرض سعر — أعمال الألمنيوم والشبابيك");
    if (pjName) lines.push(`المشروع: ${pjName}`);
    lines.push(`النوع: ${state.type}`);
    lines.push(`عدد الشبابيك: ${res.qtotal}`);
    if (colors.length) lines.push(`اللون: ${colors.join(" / ")}`);
    if (glasses.length) lines.push(`الزجاج: ${glasses.join(" / ")}`);
    lines.push("────────────────────");
    lines.push(`• إجمالي مساحة الشبابيك: ${windowAreaSqM.toFixed(2)} م²`);
    if (pricingSummary.wRate > 0) {
      lines.push(`  السعر (${pricingSummary.wRate} ${pricing.currency}/م²): ${money(pricingSummary.winSubtotal)}`);
    }
    if (pricingSummary.gRate > 0) {
      lines.push(`• إجمالي مساحة الزجاج: ${glassAreaSqM.toFixed(2)} م²`);
      lines.push(`  السعر (${pricingSummary.gRate} ${pricing.currency}/م²): ${money(pricingSummary.glassSubtotal)}`);
    }
    if (pricingSummary.install > 0) {
      lines.push(`• تركيب وإضافات: ${money(pricingSummary.install)}`);
    }
    if (pricingSummary.discountAmt > 0) {
      lines.push(`• خصم (${pricingSummary.discPct}%): − ${money(pricingSummary.discountAmt)}`);
    }
    lines.push("────────────────────");
    lines.push(`💰 الإجمالي النهائي: ${money(pricingSummary.grandTotal)}`);
    lines.push("");
    lines.push(`${SIG_NAME} — ${SIG_PHONE}`);
    onCopyText(lines.join("\n"), "تم نسخ عرض السعر للعميل ✓");
  };

  const visibleGroups =
    cutFilter === "ALL"
      ? profileGroups
      : profileGroups.filter((g) => g.key === cutFilter);

  return (
    <section className="step s4w">
      <div className="s4w-head">
        <div>
          <h2>التفاصيل والتقطيع والتسعير</h2>
          <p className="lead" style={{ marginBottom: 0 }}>
            خطوة اختيارية لإضافة مواصفات الشبابيك، تجميع قائمة التقطيع للورشة، وحساب عرض السعر.
          </p>
        </div>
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

      {/* ==================== 1. تفاصيل ومواصفات الشبابيك ==================== */}
      {subTab === "specs" && (
        <div className="s4w-pane">
          {/* شريط التطبيق السريع على جميع الشبابيك */}
          <div className="card s4w-bulk">
            <div className="s4w-card-title">⚡ تطبيق سريع على جميع الشبابيك</div>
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
            <button type="button" className="btn p sm" style={{ width: "100%", marginTop: 10 }} onClick={handleBulkApply}>
              ✓ تطبيق على كل الشبابيك ({res.data.length})
            </button>

            <datalist id="s4w-dir-list">
              {DIR_PRESETS.map((x) => <option key={x} value={x} />)}
            </datalist>
            <datalist id="s4w-color-list">
              {COLOR_PRESETS.map((x) => <option key={x} value={x} />)}
            </datalist>
            <datalist id="s4w-glass-list">
              {GLASS_PRESETS.map((x) => <option key={x} value={x} />)}
            </datalist>
          </div>

          {/* بطاقة مواصفات لكل شباك */}
          {res.data.map((d) => (
            <div key={d.n} className="card s4w-wcard">
              <div className="s4w-whead">
                <div className="s4w-wtitle">
                  <span className="badge">{d.n}</span>
                  <b>{d.nm ? d.nm : `شباك ${d.n}`}</b>
                  {d.q > 1 && <span className="s4w-pill">× {d.q}</span>}
                </div>
                <span className="s4w-dim">
                  {d.L !== null ? fmt(d.L, state.unit) : "⏳"} × {d.W !== null ? fmt(d.W, state.unit) : "⏳"} {UN[state.unit]}
                </span>
              </div>

              {/* اتجاه الفتح */}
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

              {/* اللون والزجاج والملاحظة */}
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
          ))}
        </div>
      )}

      {/* ==================== 2. قائمة التقطيع (Cut List) ==================== */}
      {subTab === "cutlist" && (
        <div className="s4w-pane">
          <div className="s4w-actions">
            <button type="button" className="btn p sm" onClick={() => copyCutListText(false)}>
              📋 نسخ قائمة التقطيع كاملة
            </button>
            {glassList.length > 0 && (
              <button type="button" className="btn g sm" onClick={() => copyCutListText(true)}>
                🪟 نسخ قائمة الزجاج فقط
              </button>
            )}
          </div>

          {/* قائمة الزجاج المجمعة */}
          {glassList.length > 0 && (
            <div className="card s4w-cutcard">
              <div className="s4w-card-title">
                🪟 قائمة طلب الزجاج المجمّعة ({glassAreaSqM.toFixed(2)} م²)
              </div>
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
                        <td><b>{g.gStr} × {g.hStr}</b></td>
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

          {/* فلتر المقاطع */}
          {profileKeys.length > 1 && (
            <div className="s4w-chips" style={{ marginBottom: 10 }}>
              <button
                type="button"
                className={`s4w-chip${cutFilter === "ALL" ? " on" : ""}`}
                onClick={() => setCutFilter("ALL")}
              >
                الكل ({profileKeys.length})
              </button>
              {profileKeys.map((pk) => (
                <button
                  key={pk.key}
                  type="button"
                  className={`s4w-chip${cutFilter === pk.key ? " on" : ""}`}
                  onClick={() => setCutFilter(pk.key)}
                >
                  {pk.label}
                </button>
              ))}
            </div>
          )}

          {/* جداول تقطيع المقاطع */}
          {visibleGroups.map((grp) => (
            <div key={grp.key} className="card s4w-cutcard">
              <div className="s4w-card-title">📐 {grp.label}</div>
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
          ))}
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

          {/* ملخص السعر النهائي */}
          <div className="card s4w-summary">
            <div className="s4w-sum-row">
              <span>إجمالي مساحة الشبابيك ({res.qtotal} شباك)</span>
              <b>{windowAreaSqM.toFixed(2)} م²</b>
            </div>
            {pricingSummary.wRate > 0 && (
              <div className="s4w-sum-row">
                <span>تكلفة الشبابيك ({pricingSummary.wRate} {pricing.currency}/م²)</span>
                <b>{money(pricingSummary.winSubtotal)}</b>
              </div>
            )}
            <div className="s4w-sum-row">
              <span>إجمالي مساحة الزجاج</span>
              <b>{glassAreaSqM.toFixed(2)} م²</b>
            </div>
            {pricingSummary.gRate > 0 && (
              <div className="s4w-sum-row">
                <span>تكلفة الزجاج ({pricingSummary.gRate} {pricing.currency}/م²)</span>
                <b>{money(pricingSummary.glassSubtotal)}</b>
              </div>
            )}
            {pricingSummary.install > 0 && (
              <div className="s4w-sum-row">
                <span>تركيب وإضافات</span>
                <b>{money(pricingSummary.install)}</b>
              </div>
            )}
            {pricingSummary.discountAmt > 0 && (
              <div className="s4w-sum-row s4w-disc">
                <span>خصم ({pricingSummary.discPct}%)</span>
                <b>− {money(pricingSummary.discountAmt)}</b>
              </div>
            )}

            <div className="s4w-total">
              <div>
                <span>الإجمالي النهائي للعرض</span>
                {res.qtotal > 0 && pricingSummary.grandTotal > 0 && (
                  <small>متوسط الشباك الواحد: {money(pricingSummary.perWindow)}</small>
                )}
              </div>
              <strong>{money(pricingSummary.grandTotal)}</strong>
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
