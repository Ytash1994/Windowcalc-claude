import React, { useEffect, useRef, useState } from "react";
import {
  AR_DIGITS,
  UF,
  UN,
  fdim,
  fmt,
  num,
  r6,
  shownV,
} from "../engine/calc";
import type { RuntimeCatalog } from "../engine/calc";
import type { AppState, BuildResult, ComputedWindow } from "../types";
import { DEFAULT_PRICING } from "./Step4Workspace";
import RobotIcon3D from "./RobotIcon3D";

interface ChatMsg {
  id: number;
  role: "user" | "bot";
  text: string;
}

interface SmartAssistantProps {
  open: boolean;
  onClose: () => void;
  state: AppState;
  res: BuildResult;
  cat: RuntimeCatalog;
  pjName: string;
  onCopyText: (txt: string, msg?: string) => void;
  onToast: (msg: string, ms?: number) => void;
}

const QUICK_PROMPTS = [
  "لخّص المشروع",
  "إجمالي المساحات",
  "قائمة الزجاج",
  "الشبابيك المكررة",
  "أكبر وأصغر شباك",
  "ملخص السعر",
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

function answerQuestion(
  question: string,
  state: AppState,
  res: BuildResult,
  cat: RuntimeCatalog,
  pjName: string
): string {
  if (!res.data.length) {
    return "لا توجد شبابيك مدخلة حالياً. أدخل قياسات شباك واحد على الأقل في الخطوة 2 ثم اسألني أي سؤال عنها.";
  }

  const q = normAr(question);
  const u = UN[state.unit];
  const { winSqM, glassSqM } = computeAreas(state, res);

  // Detect optional part keyword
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
  const matchedPart = partKeywords.find(([re]) => re.test(q))?.[1];

  // 1. Specific window by number ("شباك 4" / "رقم 3" / "#2")
  const numMatch = q.match(/(?:شباك|رقم|#)\s*(\d+)/) || q.match(/^\s*(\d+)\s*$/);
  if (numMatch) {
    const targetNum = numMatch[1];
    const found = res.data.find((d) => d.n === targetNum);
    if (!found) {
      return `لم أجد شباكاً برقم ${targetNum}. الأرقام المتوفرة من 1 إلى ${res.data.length}.`;
    }
    return formatWindowDetails(found, state, res, cat, matchedPart);
  }

  // 2. Specific window by name (e.g. "شباك المطبخ")
  const byName = res.data.find(
    (d) => d.nm && d.nm.trim().length >= 2 && q.includes(normAr(d.nm))
  );
  if (byName) {
    return formatWindowDetails(byName, state, res, cat, matchedPart);
  }

  // 3. Project Summary
  if (/لخص|ملخص|تقرير|نظره عامه|معلومات المشروع|اعطني الكل/.test(q) && !/سعر|تكلفه/.test(q)) {
    const colors = [...new Set(res.data.map((d) => (d.row.color || "").trim()).filter(Boolean))];
    const glasses = [...new Set(res.data.map((d) => (d.row.glass || "").trim()).filter(Boolean))];
    const lines = [
      `📋 ملخص ${pjName ? `مشروع «${pjName}»` : "المشروع الحالي"}:`,
      `• نوع المنتج: ${state.type}`,
      `• عدد الشبابيك: ${res.data.length} صف (${res.qtotal} شباك إجمالاً)`,
      `• إجمالي مساحة الشبابيك: ${winSqM.toFixed(2)} م²`,
      `• إجمالي مساحة الزجاج: ${glassSqM.toFixed(2)} م²`,
    ];
    if (res.dups.length) {
      lines.push(`• قياسات مكررة: ${res.dups.length} مقاسات متكررة`);
    }
    if (res.pend.length) {
      lines.push(`• شبابيك بقياس غير جاهز: أرقام (${res.pend.join("، ")})`);
    }
    if (colors.length) lines.push(`• الألوان: ${colors.join("، ")}`);
    if (glasses.length) lines.push(`• الزجاج: ${glasses.join("، ")}`);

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
    return lines.join("\n");
  }

  // 4. Pricing / Cost
  if (/سعر|تكلفه|حساب|مبلغ|دينار|ريال|دولار|عرض/.test(q)) {
    const pr = { ...DEFAULT_PRICING, ...(state.pricing || {}) };
    const wRate = Math.max(0, num(pr.windowRate) || 0);
    const gRate = Math.max(0, num(pr.glassRate) || 0);
    const inst = Math.max(0, num(pr.installCost) || 0);
    const disc = Math.min(100, Math.max(0, num(pr.discountPct) || 0));
    const cur = pr.currency || "د.أ";
    if (wRate === 0 && gRate === 0 && inst === 0) {
      return `لم يتم إدخال أسعار بعد.\nإجمالي مساحة الشبابيك: ${winSqM.toFixed(2)} م²\nإجمالي مساحة الزجاج: ${glassSqM.toFixed(2)} م²\nيمكنك إدخال سعر المتر في التاب الرابعة (💰 التسعير).`;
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
    return lines.join("\n");
  }

  // 5. Areas
  if (/مساح|متر مربع|امتار/.test(q)) {
    return [
      "📐 إجمالي المساحات:",
      `• مساحة الشبابيك (${res.qtotal} شباك): ${winSqM.toFixed(2)} م²`,
      `• مساحة الزجاج: ${glassSqM.toFixed(2)} م²`,
    ].join("\n");
  }

  // 6. Duplicates
  if (/مكرر|متشابه|نفس المقاس|نفس القياس/.test(q)) {
    if (!res.dups.length) {
      return "لا توجد شبابيك مكررة — جميع الشبابيك قياساتها مختلفة.";
    }
    const lines = [`🔁 الشبابيك المتشابهة (${res.dups.length} مقاسات مكررة):`];
    res.dups.forEach((g) => {
      lines.push(`• ${fmt(g.L, state.unit)} × ${fmt(g.W, state.unit)} ${u} — العدد: ${g.cnt} (شبابيك: ${g.nums.join("، ")})`);
    });
    return lines.join("\n");
  }

  // 7. Pending windows
  if (/غير جاهز|ناقص|معلق|لسا|فاضي/.test(q)) {
    if (!res.pend.length) {
      return "جميع الشبابيك قياساتها مكتملة ولا يوجد أي قياس غير جاهز ✓";
    }
    return `⏳ الشبابيك التي قياسها غير جاهز (${res.pend.length}): أرقام ${res.pend.join("، ")}.`;
  }

  // 8. Largest / Smallest
  if (/اكبر|اصغر|اطول|اعرض/.test(q)) {
    const valid = res.data.filter((d) => d.L !== null && d.W !== null);
    if (!valid.length) return "لا توجد شبابيك مكتملة القياس للمقارنة.";
    const sorted = [...valid].sort((a, b) => (b.L! * b.W!) - (a.L! * a.W!));
    const big = sorted[0];
    const small = sorted[sorted.length - 1];
    return [
      `⬆️ أكبر شباك: #${big.n}${big.nm ? ` (${big.nm})` : ""} — ${fmt(big.L, state.unit)} × ${fmt(big.W, state.unit)} ${u}`,
      `⬇️ أصغر شباك: #${small.n}${small.nm ? ` (${small.nm})` : ""} — ${fmt(small.L, state.unit)} × ${fmt(small.W, state.unit)} ${u}`,
    ].join("\n");
  }

  // 9. Glass list
  if (/زجاج|قزاز|الواح/.test(q)) {
    const toM = UF[state.unit] / 100;
    const gMap = new Map<string, { label: string; qty: number; area: number; nums: string[] }>();
    res.data.forEach((d) => {
      const g = shownV(state, "G", d.res["G"] ?? "", false);
      const h = shownV(state, "H", d.res["H"] ?? "", false);
      if (typeof g !== "number" || typeof h !== "number" || g <= 0 || h <= 0) return;
      const gt = (d.row.glass || "").trim();
      const key = `${fmt(g, state.unit)}×${fmt(h, state.unit)}|${gt}`;
      const cur = gMap.get(key) || {
        label: `${fmt(g, state.unit)} × ${fmt(h, state.unit)} ${u}${gt ? ` [${gt}]` : ""}`,
        qty: 0,
        area: 0,
        nums: [],
      };
      cur.qty += d.q;
      cur.area = r6(cur.area + g * toM * (h * toM) * d.q);
      cur.nums.push(d.n);
      gMap.set(key, cur);
    });
    if (!gMap.size) return "لا توجد مقاسات زجاج محسوبة حالياً.";
    const lines = [`🪟 قائمة الزجاج (الإجمالي ${glassSqM.toFixed(2)} م²):`];
    [...gMap.values()].forEach((it) => {
      lines.push(`• ${it.label} — العدد: ${it.qty} (${it.area.toFixed(2)} م²) — شبابيك: ${it.nums.join("، ")}`);
    });
    return lines.join("\n");
  }

  // 10. Specific profile cut list (حلق، منخل، صندوق، كشفة، حصيرة...)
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
      if (lines.length) return lines.join("\n");
    }
  }

  // 11. Filter by specs (color, direction, note)
  const specTerms = ["ابيض", "رمادي", "بني", "اسود", "شمبانيا", "خشبي", "سحاب", "مفصلي", "قلاب", "ثابت", "دبل", "عاكس", "مثلج", "مفرد"];
  const hitSpec = specTerms.find((t) => q.includes(t));
  if (hitSpec || /لون|الوان|اتجاه|فتح|ملاحظ/.test(q)) {
    if (hitSpec) {
      const matches = res.data.filter((d) => {
        const hay = normAr(`${d.row.dir || ""} ${d.row.color || ""} ${d.row.glass || ""} ${d.row.note || ""}`);
        return hay.includes(hitSpec);
      });
      if (!matches.length) return `لا توجد شبابيك تحمل المواصفة «${hitSpec}» حالياً.`;
      const totalQ = matches.reduce((a, d) => a + d.q, 0);
      return [
        `🔎 الشبابيك المطابقة لـ «${hitSpec}» (${totalQ} شباك):`,
        ...matches.map(
          (d) => `• شباك #${d.n}${d.nm ? ` (${d.nm})` : ""}: ${fmt(d.L, state.unit)} × ${fmt(d.W, state.unit)} ${u}${d.q > 1 ? ` × ${d.q}` : ""}`
        ),
      ].join("\n");
    }
    const withSpecs = res.data.filter((d) => d.row.dir || d.row.color || d.row.glass || d.row.note);
    if (!withSpecs.length) return "لم تتم تعبئة ألوان أو اتجاهات فتح للشبابيك بعد (يمكنك تعبئتها اختيارياً في التاب الرابعة).";
    return [
      "📝 مواصفات الشبابيك المسجلة:",
      ...withSpecs.map((d) => {
        const p = [d.row.dir, d.row.color, d.row.glass, d.row.note].filter(Boolean).join(" · ");
        return `• شباك #${d.n}${d.nm ? ` (${d.nm})` : ""}: ${p}`;
      }),
    ].join("\n");
  }

  // 12. Count
  if (/كم شباك|كم عدد|العدد|كم قطعه/.test(q)) {
    return `عدد الشبابيك: ${res.data.length} صف بإجمالي ${res.qtotal} شباك.`;
  }

  return [
    "لم أفهم السؤال بدقة، لكن يمكنك سؤالي مثلاً:",
    "• «لخّص المشروع» أو «إجمالي المساحات»",
    "• «أعطني قياسات شباك 1» أو «زجاج شباك 2»",
    "• «قائمة الزجاج» أو «مقاسات الحلق» أو «المنخل»",
    "• «الشبابيك المكررة» أو «أكبر وأصغر شباك»",
    "• «كم شباك لونه رمادي؟» أو «ملخص السعر»",
  ].join("\n");
}

export default function SmartAssistant({
  open,
  onClose,
  state,
  res,
  cat,
  pjName,
  onCopyText,
  onToast,
}: SmartAssistantProps) {
  const [msgs, setMsgs] = useState<ChatMsg[]>([
    {
      id: 1,
      role: "bot",
      text: "مرحباً! أنا المساعد الذكي المحلي (للقراءة والتلخيص فقط، بدون تعديل أي بيانات). اسألني كتابةً أو بالصوت 🎤 عن أي شباك أو مقاس أو مساحة أو سعر.",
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
    const cleanTxt = txt.replace(/[📋📐🪟🔁⬆️⬇️💰🔎📝✂️•─✓]/g, " ");
    const u = new SpeechSynthesisUtterance(cleanTxt);
    u.lang = "ar-SA";
    u.rate = 1.02;
    window.speechSynthesis.speak(u);
  };

  const submitQuery = (raw: string) => {
    const q = raw.trim();
    if (!q) return;
    const reply = answerQuestion(q, state, res, cat, pjName);
    const baseId = Date.now();
    setMsgs((prev) => [
      ...prev,
      { id: baseId, role: "user", text: q },
      { id: baseId + 1, role: "bot", text: reply },
    ]);
    setInput("");
    if (autoSpeak) speakText(reply);
  };

  const toggleVoiceInput = () => {
    if (listening) {
      recRef.current?.stop();
      setListening(false);
      return;
    }
    const winAny = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        maxAlternatives: number;
        onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        maxAlternatives: number;
        onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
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
      rec.onerror = () => {
        setListening(false);
        onToast("تعذّر سماع الصوت، حاول مرة أخرى أو اكتب سؤالك", 3000);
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
                <small>قراءة وتلخيص فقط · بدون إنترنت</small>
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

        {/* أسئلة سريعة */}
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
              <div className="ai-bubble">{m.text}</div>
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
            placeholder={listening ? "جارٍ الاستماع… تكلّم الآن" : "اسألني عن أي شباك أو مقاس أو سعر…"}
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
