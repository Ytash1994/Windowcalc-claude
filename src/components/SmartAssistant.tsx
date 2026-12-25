import React, { useEffect, useRef, useState } from "react";
import {
  AR_DIGITS,
  UF,
  UN,
  buildResults,
  createRuntimeCatalog,
  fdim,
  fmt,
  num,
  r6,
  relParen,
  shownV,
} from "../engine/calc";
import type { RuntimeCatalog } from "../engine/calc";
import type {
  AppState,
  BuildResult,
  ComputedWindow,
  SavedProject,
  StepNum,
  ViewMode,
} from "../types";
import { DEFAULT_PRICING, buildStep4ExportData } from "./Step4Workspace";
import RobotIcon3D from "./RobotIcon3D";
import { getNativeMediaPlugin } from "../utils/nativeMedia";

export interface AssistantActions {
  openProject: (proj: SavedProject) => void;
  exportPdf: (mode: "save" | "share", kind: "standard" | "merged" | "separate") => void;
  exportXlsx: (mode: "save" | "share", kind: "standard" | "merged" | "separate") => void;
  exportBackup: () => void;
  openSaveDialog: () => void;
  goToStep: (step: StepNum) => void;
  setViewMode: (view: ViewMode) => void;
}

interface ChatMsg {
  id: number;
  role: "user" | "bot";
  text: string;
  actionNote?: string;
}

interface SmartAssistantProps {
  open: boolean;
  onClose: () => void;
  state: AppState;
  res: BuildResult;
  cat: RuntimeCatalog;
  pjName: string;
  projects: SavedProject[];
  actions: AssistantActions;
  onCopyText: (txt: string, msg?: string) => void;
  onToast: (msg: string, ms?: number) => void;
}

const QUICK_PROMPTS = [
  "لخّص المشروع",
  "المشاريع المحفوظة",
  "قائمة الزجاج",
  "احفظ PDF مدمج",
  "احفظ إكسل",
  "ملخص السعر",
  "معادلات الحساب",
];

function normAr(raw: string): string {
  return raw
    .replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)))
    .replace(/[\u064B-\u065F\u0670]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .toLowerCase()
    .trim();
}

function computeAreas(state: AppState, res: BuildResult) {
  const toM = UF[state.unit] / 100;
  let winSqM = 0;
  let glassSqM = 0;
  res.data.forEach((d) => {
    if (d.L !== null && d.W !== null) {
      const aw = shownV(state, "AW", d.res["AW"] ?? "", true);
      if (typeof aw === "number" && aw > 0) {
        winSqM += aw * toM * toM * d.q;
      } else {
        winSqM += ((d.L * UF[state.unit] + 10) / 100) * ((d.W * UF[state.unit] + 10) / 100) * d.q;
      }
      const ag = shownV(state, "AG", d.res["AG"] ?? "", true);
      if (typeof ag === "number" && ag > 0) {
        glassSqM += ag * toM * toM * d.q;
      } else {
        const g = shownV(state, "G", d.res["G"] ?? "", false);
        const h = shownV(state, "H", d.res["H"] ?? "", false);
        if (typeof g === "number" && typeof h === "number" && g > 0 && h > 0) {
          glassSqM += g * toM * (h * toM) * d.q;
        }
      }
    }
  });
  return { winSqM: r6(winSqM), glassSqM: r6(glassSqM) };
}

function formatWindowDetails(
  d: ComputedWindow,
  state: AppState,
  res: BuildResult,
  cat: RuntimeCatalog,
  partFilter?: string
): string {
  const u = UN[state.unit];
  const lines: string[] = [];
  const title = `🪟 شباك #${d.n}${d.nm ? ` (${d.nm})` : ""}${d.q > 1 ? ` × ${d.q}` : ""}`;
  lines.push(title);
  lines.push(
    `القياس: ${d.L !== null ? fmt(d.L, state.unit) : "غير جاهز"} × ${d.W !== null ? fmt(d.W, state.unit) : "غير جاهز"} ${u}`
  );
  const specs = [
    d.row.dir && `الفتح: ${d.row.dir}`,
    d.row.color && `اللون: ${d.row.color}`,
    d.row.glass && `الزجاج: ${d.row.glass}`,
    d.row.note && `ملاحظة: ${d.row.note}`,
  ].filter(Boolean);
  if (specs.length) lines.push(`المواصفات: ${specs.join(" | ")}`);

  const keysToShow = partFilter
    ? res.keys.filter((k) => normAr(cat.LABEL[k] || "").includes(partFilter))
    : res.keys;

  if (keysToShow.length) {
    lines.push("──────────");
    keysToShow.forEach((k) => {
      const val = shownV(state, k, d.res[k], fdim(cat, k) === 2);
      if (val === "") return;
      const unitTxt = fdim(cat, k) === 2 ? `${u}²` : u;
      lines.push(`• ${cat.LABEL[k]}: ${fmt(val, state.unit)} ${unitTxt}`);
    });
  }
  return lines.join("\n");
}

function findMatchingProject(qNorm: string, projects: SavedProject[]): SavedProject | null {
  if (!projects.length) return null;
  // Exact or substring match on normalized project name (longest match first)
  const sorted = [...projects].sort((a, b) => b.name.length - a.name.length);
  for (const p of sorted) {
    const pn = normAr(p.name);
    if (pn && qNorm.includes(pn)) return p;
  }
  // Word overlap match
  const qWords = qNorm.split(/\s+/).filter((w) => w.length >= 2 && !["مشروع", "افتح", "شغل", "لخص", "ملخص", "اعطني", "من", "في", "عن"].includes(w));
  for (const p of sorted) {
    const pn = normAr(p.name);
    if (qWords.some((w) => pn.includes(w))) return p;
  }
  return null;
}

interface LocalReply {
  text: string;
  actionNote?: string;
}

function answerLocally(
  question: string,
  state: AppState,
  res: BuildResult,
  cat: RuntimeCatalog,
  pjName: string,
  projects: SavedProject[],
  actions: AssistantActions
): LocalReply {
  const q = normAr(question);

  // ---------- 1. Safe Actions: Open Saved Project ----------
  if (/افتح|شغل|حمل|انتقل الي|غير الي/.test(q) && /مشروع/.test(q)) {
    const hit = findMatchingProject(q, projects);
    if (hit) {
      actions.openProject(hit);
      return {
        text: `تم فتح مشروع «${hit.name}» بنجاح ✓ يمكنك الآن سؤالي عن أي تفصيل فيه.`,
        actionNote: `📂 فُتح المشروع: ${hit.name}`,
      };
    }
    if (!projects.length) {
      return { text: "لا توجد مشاريع محفوظة حالياً لفتحها." };
    }
    return {
      text: `لم أجد مشروعاً بهذا الاسم. المشاريع المحفوظة لديك:\n${projects.map((p) => `• ${p.name}`).join("\n")}`,
    };
  }

  // ---------- 2. List Saved Projects ----------
  if (/مشاريع|المشاريع/.test(q) && !/لخص|ملخص|كم|مقاس|مساح|سعر/.test(q)) {
    if (!projects.length) {
      return { text: "لا توجد مشاريع محفوظة حالياً. يمكنك حفظ مشروعك من قائمة المشاريع في الأعلى." };
    }
    const lines = [`📁 المشاريع المحفوظة (${projects.length}):`];
    projects.forEach((p, i) => {
      const pState: AppState = { ...p.data, raw: false };
      const pRes = buildResults(pState);
      lines.push(`${i + 1}. ${p.name} — ${pState.type} (${pRes.qtotal} شباك)`);
    });
    lines.push("\nقل مثلاً: «افتح مشروع [الاسم]» أو «لخّص مشروع [الاسم]».");
    return { text: lines.join("\n") };
  }

  // ---------- 3. Query a SPECIFIC Saved Project directly without switching ----------
  if (/مشروع/.test(q) && projects.length > 0) {
    const hit = findMatchingProject(q, projects);
    if (hit && normAr(hit.name) !== normAr(pjName)) {
      const pState: AppState = { ...hit.data, raw: false };
      const pCat = createRuntimeCatalog(pState);
      const pRes = buildResults(pState);
      // Remove project name from query and answer using that project's live state!
      const cleanedQ = q.replace(normAr(hit.name), "").trim() || "لخص المشروع";
      const subReply = answerLocally(
        cleanedQ,
        pState,
        pRes,
        pCat,
        hit.name,
        [],
        actions
      );
      return {
        text: `📁 من المشروع المحفوظ «${hit.name}»:\n${subReply.text}`,
        actionNote: subReply.actionNote,
      };
    }
  }

  // ---------- 4. Safe Actions: Save / Share / Export ----------
  const wantsShare = /شارك|ارسل|واتساب|واتس/.test(q);
  const wantsSave = /احفظ|نزل|حمل|تصدير|صدر|ملف/.test(q) || wantsShare;
  if (wantsSave) {
    const mode: "save" | "share" = wantsShare ? "share" : "save";
    const kind: "standard" | "merged" | "separate" = /مدمج|شامل|كامل/.test(q)
      ? "merged"
      : /منفصل|التفاصيل فقط|التقطيع فقط/.test(q)
        ? "separate"
        : state.step === 5
          ? "merged"
          : "standard";

    if (/نسخه احتياطيه|باك اب|backup/.test(q)) {
      actions.exportBackup();
      return {
        text: "تم بدء حفظ النسخة الاحتياطية (JSON) لجميع أنواعك وعلاقاتك ✓",
        actionNote: "💾 حفظ نسخة احتياطية",
      };
    }
    if (/pdf|بي دي اف|بيديف/.test(q)) {
      actions.exportPdf(mode, kind);
      const kindLbl = kind === "merged" ? "مدمج" : kind === "separate" ? "منفصل" : "";
      return {
        text: `تم بدء ${mode === "share" ? "مشاركة" : "حفظ"} ملف PDF ${kindLbl} ✓`.replace(/\s+/g, " "),
        actionNote: `📄 ${mode === "share" ? "مشاركة" : "حفظ"} PDF ${kindLbl}`.trim(),
      };
    }
    if (/اكسل|اكسيل|excel|xlsx/.test(q)) {
      actions.exportXlsx(mode, kind);
      const kindLbl = kind === "merged" ? "مدمج" : kind === "separate" ? "منفصل" : "";
      return {
        text: `تم بدء ${mode === "share" ? "مشاركة" : "حفظ"} ملف إكسل ${kindLbl} ✓`.replace(/\s+/g, " "),
        actionNote: `📊 ${mode === "share" ? "مشاركة" : "حفظ"} إكسل ${kindLbl}`.trim(),
      };
    }
    if (/نافذه الحفظ|خيارات الحفظ/.test(q)) {
      actions.openSaveDialog();
      return { text: "تم فتح نافذة الحفظ والمشاركة ✓", actionNote: "💾 نافذة الحفظ" };
    }
  }

  // ---------- 5. Safe Actions: View & Navigation ----------
  if (/اعرض الجدول|عرض جدول|حول لجدول/.test(q)) {
    actions.setViewMode("table");
    actions.goToStep(4);
    return { text: "تم التحويل إلى عرض الجدول في النتائج ✓", actionNote: "📊 عرض الجدول" };
  }
  if (/اعرض البطاقات|عرض بطاقات|حول لبطاقات/.test(q)) {
    actions.setViewMode("cards");
    actions.goToStep(4);
    return { text: "تم التحويل إلى عرض البطاقات في النتائج ✓", actionNote: "🃏 عرض البطاقات" };
  }
  if (/روح للتفاصيل|افتح التفاصيل|افتح التقطيع|افتح التسعير/.test(q)) {
    actions.goToStep(5);
    return { text: "تم الانتقال إلى التاب الرابعة (التفاصيل والتقطيع والتسعير) ✓", actionNote: "✂️ التاب الرابعة" };
  }
  if (/روح للنتائج|افتح النتائج/.test(q)) {
    actions.goToStep(4);
    return { text: "تم الانتقال إلى شاشة النتائج ✓", actionNote: "✅ النتائج" };
  }

  // ---------- 6. Data Queries (Read-only) ----------
  if (!res.data.length) {
    return {
      text: "لا توجد شبابيك مدخلة حالياً. أدخل قياسات شباك واحد على الأقل أو اطلب مني فتح مشروع محفوظ.",
    };
  }

  const u = UN[state.unit];
  const { winSqM, glassSqM } = computeAreas(state, res);

  // Dynamic match against ALL field labels (including user custom fields!)
  const dynamicFieldMatch = res.keys.find((k) => {
    const lbl = normAr(cat.LABEL[k] || "");
    if (!lbl || lbl.length < 2) return false;
    return q.includes(lbl) || lbl.split(/[\s\-]+/).some((w) => w.length >= 3 && q.includes(w));
  });

  const partKeywords: [RegExp, string][] = [
    [/زجاج|قزاز/, "زجاج"],
    [/حلق/, "حلق"],
    [/زرفيل|سكين/, "زرفيل"],
    [/درفه|ارضيه/, "درفه"],
    [/منخل|شبك/, "منخل"],
    [/صندوق/, "صندوق"],
    [/كشفه/, "كشفه"],
    [/حصيره|اباجور/, "حصيره"],
    [/عامود|عمود/, "عامود"],
  ];
  const matchedPart =
    partKeywords.find(([re]) => re.test(q))?.[1] ||
    (dynamicFieldMatch ? normAr(cat.LABEL[dynamicFieldMatch]) : undefined);

  // Formulas & Settings query
  if (/معادل|كيف ينحسب|كيف تحسب|قانون|تقريب|تعديلات/.test(q)) {
    if (matchedPart) {
      const hits = res.keys.filter((k) => normAr(cat.LABEL[k] || "").includes(matchedPart));
      if (hits.length) {
        return {
          text: [
            `🧮 معادلة الحساب (${state.type}):`,
            ...hits.map((k) => `• ${cat.LABEL[k]} = ${relParen(cat, state, k)}`),
          ].join("\n"),
        };
      }
    }
    const lines = [
      `🧮 معادلات وإعدادات «${state.type}» (الوحدة: ${u}):`,
      ...res.keys.map((k) => `• ${cat.LABEL[k]} = ${relParen(cat, state, k)}`),
    ];
    if (state.gr.s > 0) lines.push(`\n• التقريب العام: ${state.gr.s} ${u}`);
    if (res.adj) lines.push(`• التعديلات النشطة: ${res.adj}`);
    return { text: lines.join("\n") };
  }

  // Specific window by number
  const numMatch = q.match(/(?:شباك|رقم|#)\s*(\d+)/) || q.match(/^\s*(\d+)\s*$/);
  if (numMatch) {
    const targetNum = numMatch[1];
    const found = res.data.find((d) => d.n === targetNum);
    if (!found) {
      return { text: `لم أجد شباكاً برقم ${targetNum}. الأرقام المتوفرة من 1 إلى ${res.data.length}.` };
    }
    return { text: formatWindowDetails(found, state, res, cat, matchedPart) };
  }

  // Specific window by name
  const byName = res.data.find(
    (d) => d.nm && d.nm.trim().length >= 2 && q.includes(normAr(d.nm))
  );
  if (byName) {
    return { text: formatWindowDetails(byName, state, res, cat, matchedPart) };
  }

  // Project Summary
  if (/لخص|ملخص|تقرير|نظره عامه|معلومات|اعطني الكل/.test(q) && !/سعر|تكلفه/.test(q)) {
    const colors = [...new Set(res.data.map((d) => (d.row.color || "").trim()).filter(Boolean))];
    const glasses = [...new Set(res.data.map((d) => (d.row.glass || "").trim()).filter(Boolean))];
    const lines = [
      `📋 ملخص ${pjName ? `مشروع «${pjName}»` : "المشروع الحالي"}:`,
      `• نوع المنتج: ${state.type} (الوحدة: ${u})`,
      `• عدد الشبابيك: ${res.data.length} صف (${res.qtotal} شباك إجمالاً)`,
      `• إجمالي مساحة الشبابيك: ${winSqM.toFixed(2)} م²`,
      `• إجمالي مساحة الزجاج: ${glassSqM.toFixed(2)} م²`,
    ];
    if (res.dups.length) lines.push(`• قياسات مكررة: ${res.dups.length} مقاسات متكررة`);
    if (res.pend.length) lines.push(`• شبابيك بقياس غير جاهز: أرقام (${res.pend.join("، ")})`);
    if (colors.length) lines.push(`• الألوان: ${colors.join("، ")}`);
    if (glasses.length) lines.push(`• الزجاج: ${glasses.join("، ")}`);
    if (res.adj) lines.push(`• تعديلات نشطة: ${res.adj}`);
    const pr = { ...DEFAULT_PRICING, ...(state.pricing || {}) };
    const wRate = Math.max(0, num(pr.windowRate) || 0);
    const gRate = Math.max(0, num(pr.glassRate) || 0);
    const inst = Math.max(0, num(pr.installCost) || 0);
    if (wRate > 0 || gRate > 0 || inst > 0) {
      const disc = Math.min(100, Math.max(0, num(pr.discountPct) || 0));
      const gross = winSqM * wRate + glassSqM * gRate + inst;
      const total = Math.max(0, gross - (gross * disc) / 100);
      lines.push(`• التكلفة التقديرية: ${total.toFixed(2)} ${pr.currency || "د.أ"}`);
    }
    return { text: lines.join("\n") };
  }

  // Pricing
  if (/سعر|تكلفه|حساب|مبلغ|دينار|ريال|دولار|عرض/.test(q)) {
    const pr = { ...DEFAULT_PRICING, ...(state.pricing || {}) };
    const wRate = Math.max(0, num(pr.windowRate) || 0);
    const gRate = Math.max(0, num(pr.glassRate) || 0);
    const inst = Math.max(0, num(pr.installCost) || 0);
    const disc = Math.min(100, Math.max(0, num(pr.discountPct) || 0));
    const cur = pr.currency || "د.أ";
    if (wRate === 0 && gRate === 0 && inst === 0) {
      return {
        text: `لم يتم إدخال أسعار بعد.\nإجمالي مساحة الشبابيك: ${winSqM.toFixed(2)} م²\nإجمالي مساحة الزجاج: ${glassSqM.toFixed(2)} م²\nيمكنك إدخال سعر المتر في التاب الرابعة (💰 التسعير).`,
      };
    }
    const winSub = r6(winSqM * wRate);
    const glassSub = r6(glassSqM * gRate);
    const gross = r6(winSub + glassSub + inst);
    const discAmt = r6((gross * disc) / 100);
    const total = r6(Math.max(0, gross - discAmt));
    const lines = ["💰 ملخص التسعير:"];
    if (wRate > 0) lines.push(`• الشبابيك (${winSqM.toFixed(2)} م² × ${wRate}): ${winSub.toFixed(2)} ${cur}`);
    if (gRate > 0) lines.push(`• الزجاج (${glassSqM.toFixed(2)} م² × ${gRate}): ${glassSub.toFixed(2)} ${cur}`);
    if (inst > 0) lines.push(`• تركيب وإضافات: ${inst.toFixed(2)} ${cur}`);
    if (discAmt > 0) lines.push(`• خصم (${disc}%): − ${discAmt.toFixed(2)} ${cur}`);
    lines.push(`• الإجمالي النهائي: ${total.toFixed(2)} ${cur}`);
    return { text: lines.join("\n") };
  }

  // Areas
  if (/مساح|متر مربع|امتار/.test(q)) {
    return {
      text: [
        "📐 إجمالي المساحات:",
        `• مساحة الشبابيك (${res.qtotal} شباك): ${winSqM.toFixed(2)} م²`,
        `• مساحة الزجاج: ${glassSqM.toFixed(2)} م²`,
      ].join("\n"),
    };
  }

  // Duplicates
  if (/مكرر|متشابه|نفس المقاس|نفس القياس/.test(q)) {
    if (!res.dups.length) return { text: "لا توجد شبابيك مكررة — جميع الشبابيك قياساتها مختلفة." };
    const lines = [`🔁 الشبابيك المتشابهة (${res.dups.length} مقاسات مكررة):`];
    res.dups.forEach((g) => {
      lines.push(`• ${fmt(g.L, state.unit)} × ${fmt(g.W, state.unit)} ${u} — العدد: ${g.cnt} (شبابيك: ${g.nums.join("، ")})`);
    });
    return { text: lines.join("\n") };
  }

  // Pending
  if (/غير جاهز|ناقص|معلق|لسا|فاضي/.test(q)) {
    if (!res.pend.length) return { text: "جميع الشبابيك قياساتها مكتملة ولا يوجد أي قياس غير جاهز ✓" };
    return { text: `⏳ الشبابيك التي قياسها غير جاهز (${res.pend.length}): أرقام ${res.pend.join("، ")}.` };
  }

  // Largest / Smallest
  if (/اكبر|اصغر|اطول|اعرض/.test(q)) {
    const valid = res.data.filter((d) => d.L !== null && d.W !== null);
    if (!valid.length) return { text: "لا توجد شبابيك مكتملة القياس للمقارنة." };
    const sorted = [...valid].sort((a, b) => b.L! * b.W! - a.L! * a.W!);
    const big = sorted[0];
    const small = sorted[sorted.length - 1];
    return {
      text: [
        `⬆️ أكبر شباك: #${big.n}${big.nm ? ` (${big.nm})` : ""} — ${fmt(big.L, state.unit)} × ${fmt(big.W, state.unit)} ${u}`,
        `⬇️ أصغر شباك: #${small.n}${small.nm ? ` (${small.nm})` : ""} — ${fmt(small.L, state.unit)} × ${fmt(small.W, state.unit)} ${u}`,
      ].join("\n"),
    };
  }

  // Glass list
  if (/زجاج|قزاز|الواح/.test(q)) {
    const s4 = buildStep4ExportData(state, res, cat);
    if (!s4.glassList.length) return { text: "لا توجد مقاسات زجاج محسوبة حالياً." };
    const lines = [`🪟 قائمة الزجاج (الإجمالي ${glassSqM.toFixed(2)} م²):`];
    s4.glassList.forEach((g) => {
      const gt = g.glassType !== "غير محدد" ? ` [${g.glassType}]` : "";
      lines.push(`• ${g.gStr} × ${g.hStr} ${u}${gt} — العدد: ${g.qty} (${g.areaSqM.toFixed(2)} م²) — شبابيك: ${g.winNums.join("، ")}`);
    });
    return { text: lines.join("\n") };
  }

  // Dynamic Profile / Custom Field Cut List
  if (matchedPart) {
    const matchingKeys = res.keys.filter(
      (k) => fdim(cat, k) === 1 && normAr(cat.LABEL[k] || "").includes(matchedPart)
    );
    if (matchingKeys.length) {
      const lines: string[] = [];
      matchingKeys.forEach((k) => {
        const m = new Map<string, { qty: number; nums: string[] }>();
        res.data.forEach((d) => {
          const val = shownV(state, k, d.res[k], false);
          if (typeof val !== "number" || val <= 0) return;
          const vs = fmt(val, state.unit);
          const cur = m.get(vs) || { qty: 0, nums: [] };
          cur.qty += d.q;
          cur.nums.push(d.n);
          m.set(vs, cur);
        });
        if (m.size) {
          lines.push(`📐 ${cat.LABEL[k]}:`);
          m.forEach((info, vs) => {
            lines.push(`  • ${vs} ${u} × ${info.qty} (شبابيك: ${info.nums.join("، ")})`);
          });
        }
      });
      if (lines.length) return { text: lines.join("\n") };
    }
  }

  // Filter by specs
  const specTerms = ["ابيض", "رمادي", "بني", "اسود", "شمبانيا", "خشبي", "سحاب", "مفصلي", "قلاب", "ثابت", "دبل", "عاكس", "مثلج", "مفرد"];
  const hitSpec = specTerms.find((t) => q.includes(t));
  if (hitSpec || /لون|الوان|اتجاه|فتح|ملاحظ/.test(q)) {
    if (hitSpec) {
      const matches = res.data.filter((d) => {
        const hay = normAr(`${d.row.dir || ""} ${d.row.color || ""} ${d.row.glass || ""} ${d.row.note || ""}`);
        return hay.includes(hitSpec);
      });
      if (!matches.length) return { text: `لا توجد شبابيك تحمل المواصفة «${hitSpec}» حالياً.` };
      const totalQ = matches.reduce((a, d) => a + d.q, 0);
      return {
        text: [
          `🔎 الشبابيك المطابقة لـ «${hitSpec}» (${totalQ} شباك):`,
          ...matches.map(
            (d) => `• شباك #${d.n}${d.nm ? ` (${d.nm})` : ""}: ${fmt(d.L, state.unit)} × ${fmt(d.W, state.unit)} ${u}${d.q > 1 ? ` × ${d.q}` : ""}`
          ),
        ].join("\n"),
      };
    }
    const withSpecs = res.data.filter((d) => d.row.dir || d.row.color || d.row.glass || d.row.note);
    if (!withSpecs.length) return { text: "لم تتم تعبئة ألوان أو اتجاهات فتح للشبابيك بعد." };
    return {
      text: [
        "📝 مواصفات الشبابيك المسجلة:",
        ...withSpecs.map((d) => {
          const p = [d.row.dir, d.row.color, d.row.glass, d.row.note].filter(Boolean).join(" · ");
          return `• شباك #${d.n}${d.nm ? ` (${d.nm})` : ""}: ${p}`;
        }),
      ].join("\n"),
    };
  }

  // Count
  if (/كم شباك|كم عدد|العدد|كم قطعه/.test(q)) {
    return { text: `عدد الشبابيك: ${res.data.length} صف بإجمالي ${res.qtotal} شباك.` };
  }

  return {
    text: [
      "يمكنك سؤالي أو الطلب مني مباشرة، مثل:",
      "• «احفظ PDF مدمج» أو «شارك إكسل» أو «احفظ نسخة احتياطية»",
      "• «المشاريع المحفوظة» أو «افتح مشروع [الاسم]» أو «لخّص مشروع [الاسم]»",
      "• «أعطني قياسات شباك 1» أو «معادلات الحساب» أو «قائمة الزجاج»",
      "• «اعرض الجدول» أو «افتح التقطيع» أو «ملخص السعر»",
    ].join("\n"),
  };
}

export default function SmartAssistant({
  open,
  onClose,
  state,
  res,
  cat,
  pjName,
  projects,
  actions,
  onCopyText,
  onToast,
}: SmartAssistantProps) {
  const [msgs, setMsgs] = useState<ChatMsg[]>([
    {
      id: 1,
      role: "bot",
      text: "مرحباً! أنا المساعد الذكي المحلي (يعمل بدون إنترنت بالكامل). اسألني عن أي شباك أو معادلة أو مشروع محفوظ، أو اطلب مني حفظ ومشاركة الملفات أو فتح مشروع معين — كتابةً أو بالصوت 🎤.",
    },
  ]);
  const [input, setInput] = useState("");
  const [listening, setListening] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(false);
  const listRef = useRef<HTMLDivElement | null>(null);
  const recRef = useRef<{ stop: () => void } | null>(null);

  useEffect(() => {
    if (open && listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [msgs, open]);

  useEffect(() => {
    if (!open) {
      recRef.current?.stop();
      setListening(false);
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    }
  }, [open]);

  if (!open) return null;

  const speakText = (txt: string) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      onToast("القراءة الصوتية غير مدعومة على هذا الجهاز");
      return;
    }
    window.speechSynthesis.cancel();
    const cleanTxt = txt.replace(/[📋📐🪟🔁⬆️⬇️💰🔎📝✂️📂📄📊📤💾🧮•─✓]/g, " ");
    const u = new SpeechSynthesisUtterance(cleanTxt);
    u.lang = "ar-SA";
    u.rate = 1.02;
    window.speechSynthesis.speak(u);
  };

  const submitQuery = (raw: string) => {
    const q = raw.trim();
    if (!q) return;
    const local = answerLocally(q, state, res, cat, pjName, projects, actions);
    const baseId = Date.now();
    setMsgs((prev) => [
      ...prev,
      { id: baseId, role: "user", text: q },
      { id: baseId + 1, role: "bot", text: local.text, actionNote: local.actionNote },
    ]);
    setInput("");
    if (autoSpeak) speakText(local.text);
  };

  const toggleVoiceInput = async () => {
    if (listening) {
      recRef.current?.stop();
      setListening(false);
      return;
    }

    // 1. Android APK: use native Capacitor plugin (requests RECORD_AUDIO permission + launches native Arabic speech recognizer)
    const nativeMedia = getNativeMediaPlugin();
    if (nativeMedia) {
      try {
        setListening(true);
        const resVoice = await nativeMedia.listen({
          lang: "ar-JO",
          prompt: "تكلّم الآن — اسأل المساعد الذكي…",
        });
        setListening(false);
        if (resVoice?.text && resVoice.text.trim()) {
          submitQuery(resVoice.text.trim());
        } else if (!resVoice?.cancelled) {
          onToast("لم يتم التقاط صوت واضح، حاول مرة أخرى", 2800);
        }
      } catch (err) {
        setListening(false);
        const msg = err instanceof Error ? err.message : String(err || "");
        if (msg.includes("MIC_PERMISSION_DENIED")) {
          onToast("يرجى السماح بصلاحية الميكروفون من إعدادات التطبيق لاستخدام الصوت", 3800);
        } else if (msg.includes("SPEECH_UNAVAILABLE")) {
          onToast("خدمة التعرّف على الصوت غير مفعّلة على الجهاز (تأكد من تفعيل خدمات Google)", 3800);
        } else {
          onToast("تعذّر تشغيل الميكروفون، حاول مرة أخرى", 3000);
        }
      }
      return;
    }

    // 2. Web browser: request mic permission explicitly if needed, then start Web Speech API
    const winAny = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        maxAlternatives: number;
        onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: ((e?: { error?: string }) => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        maxAlternatives: number;
        onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: ((e?: { error?: string }) => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
    };
    const SR = winAny.SpeechRecognition || winAny.webkitSpeechRecognition;
    if (!SR) {
      onToast("الإدخال الصوتي غير مدعوم في هذا المتصفح، يمكنك الكتابة مباشرة", 3500);
      return;
    }

    if (navigator.mediaDevices?.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((t) => t.stop());
      } catch {
        onToast("يرجى السماح بصلاحية الميكروفون في المتصفح للتحدث بالصوت", 3500);
        return;
      }
    }

    try {
      const rec = new SR();
      rec.lang = "ar-JO";
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (e) => {
        const transcript = e.results?.[0]?.[0]?.transcript || "";
        setListening(false);
        if (transcript.trim()) {
          submitQuery(transcript);
        }
      };
      rec.onerror = (e) => {
        setListening(false);
        if (e?.error === "not-allowed" || e?.error === "service-not-allowed") {
          onToast("تم رفض صلاحية الميكروفون — يرجى السماح بها من إعدادات المتصفح", 3500);
        } else {
          onToast("تعذّر سماع الصوت، حاول مرة أخرى أو اكتب سؤالك", 3000);
        }
      };
      rec.onend = () => {
        setListening(false);
      };
      recRef.current = rec;
      setListening(true);
      rec.start();
    } catch {
      setListening(false);
      onToast("تعذّر تشغيل الميكروفون", 3000);
    }
  };

  return (
    <div className="ai-ov" onClick={onClose}>
      <div className="ai-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="المساعد الذكي">
        <div className="ai-head">
          <div className="ai-handle" aria-hidden="true" />
          <div className="ai-head-row">
            <div className="ai-title">
              <div className="ai-avatar" aria-hidden="true">
                <RobotIcon3D size={32} />
              </div>
              <div>
                <b>المساعد الذكي</b>
                <small>محلي بالكامل · بدون إنترنت</small>
              </div>
            </div>
            <div className="ai-hacts">
              {msgs.length > 1 && (
                <button
                  type="button"
                  className="ai-icon-btn"
                  title="مسح المحادثة"
                  aria-label="مسح المحادثة"
                  onClick={() => setMsgs((prev) => prev.slice(0, 1))}
                >
                  🗑
                </button>
              )}
              <button
                type="button"
                className={`ai-icon-btn${autoSpeak ? " on" : ""}`}
                title="قراءة الردود صوتياً"
                aria-label="قراءة الردود صوتياً"
                onClick={() => {
                  setAutoSpeak((v) => !v);
                  if (autoSpeak && "speechSynthesis" in window) window.speechSynthesis.cancel();
                }}
              >
                {autoSpeak ? "🔊" : "🔇"}
              </button>
              <button type="button" className="ai-icon-btn" aria-label="إغلاق" onClick={onClose}>
                ✕
              </button>
            </div>
          </div>
        </div>

        {/* أسئلة وأوامر سريعة */}
        <div className="ai-chips">
          {QUICK_PROMPTS.map((qp) => (
            <button key={qp} type="button" className="ai-chip" onClick={() => submitQuery(qp)}>
              {qp}
            </button>
          ))}
        </div>

        {/* سجل المحادثة */}
        <div className="ai-msgs" ref={listRef}>
          {msgs.map((m) => (
            <div key={m.id} className={`ai-msg ${m.role}`}>
              <div className="ai-bubble">
                {m.text}
                {m.actionNote && <div className="ai-act-badge">⚡ {m.actionNote}</div>}
              </div>
              {m.role === "bot" && m.id > 1 && (
                <div className="ai-macts">
                  <button type="button" onClick={() => onCopyText(m.text, "تم نسخ الرد ✓")}>
                    📋 نسخ
                  </button>
                  <button type="button" onClick={() => speakText(m.text)}>
                    🔊 استماع
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>

        {/* شريط الكتابة والصوت */}
        <form
          className="ai-bar"
          onSubmit={(e) => {
            e.preventDefault();
            submitQuery(input);
          }}
        >
          <button
            type="button"
            className={`ai-mic${listening ? " rec" : ""}`}
            aria-label="تحدث بالصوت"
            title={listening ? "إيقاف التسجيل" : "اسأل بالصوت"}
            onClick={toggleVoiceInput}
          >
            {listening ? "⏹" : "🎤"}
          </button>
          <input
            type="text"
            placeholder={listening ? "جارٍ الاستماع… تكلّم الآن" : "اطلب حفظ ملف، فتح مشروع، أو اسأل عن أي تفصيل…"}
            value={input}
            onChange={(e) => setInput(e.target.value)}
          />
          <button type="submit" className="ai-send" aria-label="إرسال" disabled={!input.trim()}>
            ←
          </button>
        </form>
      </div>
    </div>
  );
}
