import { AR_DIGITS } from "../engine/calc";

export interface OcrParsedRow {
  id: string;
  name: string;
  L: string; // الطول / الارتفاع
  W: string; // العرض
  qty: number;
  p: "" | "L" | "W" | "B"; // غير جاهز: L=الطول، W=العرض، B=كلاهما
  selected: boolean;
  rawLine: string;
}

export function computePendingFlag(L: string, W: string): "" | "L" | "W" | "B" {
  const hasL = L.trim() !== "";
  const hasW = W.trim() !== "";
  if (hasL && hasW) return "";
  if (!hasL && !hasW) return "B";
  return hasL ? "W" : "L";
}

export type PairOrder = "LW" | "WL";

/**
 * Preprocess photo on an offscreen canvas (resize + grayscale + contrast stretch)
 * to improve OCR accuracy on paper & notebook measurement sheets.
 */
export async function preprocessImageForOcr(
  dataUrl: string,
  enhance: boolean
): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 1600;
      let w = img.naturalWidth || img.width;
      let h = img.naturalHeight || img.height;
      if (w > maxDim || h > maxDim) {
        const ratio = Math.min(maxDim / w, maxDim / h);
        w = Math.round(w * ratio);
        h = Math.round(h * ratio);
      }
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve(dataUrl);
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      if (enhance) {
        const imgData = ctx.getImageData(0, 0, w, h);
        const d = imgData.data;
        let minL = 255;
        let maxL = 0;
        const lum = new Uint8Array(w * h);
        for (let i = 0, p = 0; i < d.length; i += 4, p++) {
          const v = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
          lum[p] = v;
          if (v < minL) minL = v;
          if (v > maxL) maxL = v;
        }
        const span = Math.max(1, maxL - minL);
        for (let i = 0, p = 0; i < d.length; i += 4, p++) {
          // Contrast stretch + soft gamma boost for dark ink on paper
          let v = ((lum[p] - minL) * 255) / span;
          v = v < 155 ? Math.max(0, v * 0.72) : Math.min(255, v * 1.15);
          d[i] = v;
          d[i + 1] = v;
          d[i + 2] = v;
        }
        ctx.putImageData(imgData, 0, 0);
      }
      resolve(canvas.toDataURL("image/png"));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

/**
 * Run local Tesseract.js OCR on an image dataUrl.
 */
export async function runOcrOnImage(
  dataUrl: string,
  opts: {
    lang?: string;
    enhance?: boolean;
    onProgress?: (pct: number, statusText: string) => void;
  } = {}
): Promise<string> {
  const { lang = "ara+eng", enhance = true, onProgress } = opts;
  onProgress?.(5, "تجهيز الصورة وتحسين الوضوح…");
  const prepared = await preprocessImageForOcr(dataUrl, enhance);

  onProgress?.(12, "تحميل محرك القراءة (OCR)…");
  const { createWorker } = await import("tesseract.js");
  const worker = await createWorker(lang, 1, {
    logger: (m: { status?: string; progress?: number }) => {
      if (typeof m.progress === "number") {
        const pct = Math.min(99, Math.max(12, Math.round(15 + m.progress * 83)));
        const label =
          m.status === "recognizing text"
            ? "جاري قراءة الأرقام والقياسات…"
            : "جاري تحضير حزمة اللغة…";
        onProgress?.(pct, label);
      }
    },
  });

  try {
    const result = await worker.recognize(prepared);
    onProgress?.(100, "اكتملت القراءة ✓");
    return result?.data?.text || "";
  } finally {
    await worker.terminate().catch(() => {});
  }
}

function normalizeDigitsAndSymbols(raw: string): string {
  return raw
    .replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[،,](?=\d)/g, ".")
    .replace(/[×✕✖＊]/g, "x")
    .replace(/[–—]/g, "-")
    // Fix common OCR digit lookalikes when adjacent to digits or x
    .replace(/(?<=\d)[Oo](?=\d|\b)/g, "0")
    .replace(/(?<=\b)[Oo](?=\d)/g, "0")
    .replace(/(?<=\d)[lI|](?=\d)/g, "1");
}

function cleanRoomName(raw: string): string {
  return raw
    .replace(/[#№\-:|/\\.,_*xX]+/g, " ")
    .replace(/\b(عرض|العرض|طول|الطول|ارتفاع|الارتفاع|عدد|حبه|حبة|شباك|رقم|سم|متر|ملم|cm|mm|m|w|h|l|qty)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 40);
}

function formatNumStr(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 1000) / 1000);
}

/**
 * Smart parser that extracts window rows (L = الطول/الارتفاع, W = العرض, qty, name)
 * from raw OCR text. Understands Arabic & English labels, column headers, and X-pairs.
 */
export function parseOcrMeasurements(
  rawText: string,
  defaultOrder: PairOrder = "LW"
): { rows: OcrParsedRow[]; detectedOrder: PairOrder } {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let order: PairOrder = defaultOrder;
  const rows: OcrParsedRow[] = [];

  for (let idx = 0; idx < lines.length; idx++) {
    const origLine = lines[idx];
    const line = normalizeDigitsAndSymbols(origLine);
    const norm = line
      .replace(/[أإآ]/g, "ا")
      .replace(/ة/g, "ه")
      .toLowerCase();

    // 1. Check if this line is a table header indicating column order (الطول vs العرض)
    const idxL = norm.search(/طول|ارتفاع|\b[lh]\b/);
    const idxW = norm.search(/عرض|\bw\b/);
    const numsInLine = line.match(/\d+(?:\.\d+)?/g) || [];
    if (idxL !== -1 && idxW !== -1 && numsInLine.length === 0) {
      // In RTL Arabic text stored in logical order, the earlier index comes first in the string
      order = idxW < idxL ? "WL" : "LW";
      continue;
    }

    // 2. Check explicit labeled Length & Width on the same line:
    //    e.g., "العرض 120 الطول 150" or "طول: 140 عرض: 110" or "W 120 H 150"
    //    Also supports only ONE labeled dimension (marks the other as غير جاهز!)
    const wMatch = norm.match(/(?:عرض|العرض|\bع\b|\bw\b)\s*[:=\-]?\s*(\d+(?:\.\d+)?)/);
    const lMatch = norm.match(/(?:طول|الطول|ارتفاع|الارتفاع|\bط\b|\b[lh]\b)\s*[:=\-]?\s*(\d+(?:\.\d+)?)/);

    if (wMatch || lMatch) {
      const W = wMatch ? parseFloat(wMatch[1]) : NaN;
      const L = lMatch ? parseFloat(lMatch[1]) : NaN;
      const hasL = !isNaN(L) && L > 0;
      const hasW = !isNaN(W) && W > 0;
      if (hasL || hasW) {
        const qtyMatch = norm.match(/(?:عدد|العدد|كميه|كمية|qty)\s*[:=\-]?\s*(\d+)/);
        const qty = qtyMatch ? Math.max(1, Math.min(99, parseInt(qtyMatch[1], 10))) : 1;
        const stripped = origLine
          .replace(/(?:عرض|العرض|طول|الطول|ارتفاع|الارتفاع|عدد|العدد|كميه|كمية|W|H|L|QTY)\s*[:=\-]?\s*[\d٠-٩.]+/gi, " ")
          .replace(/غير\s*جاهز|فاضي|ناقص/g, " ");
        const lStr = hasL ? formatNumStr(L) : "";
        const wStr = hasW ? formatNumStr(W) : "";
        rows.push({
          id: `ocr_${idx}_${rows.length}`,
          name: cleanRoomName(stripped),
          L: lStr,
          W: wStr,
          qty,
          p: computePendingFlag(lStr, wStr),
          selected: true,
          rawLine: origLine,
        });
        continue;
      }
    }

    // 3. Check pair with separator: "120 x 150" or "120 * 150" or "120 / 150" or "120 في 150"
    const pairRegex = /(\d+(?:\.\d+)?)\s*(?:[xX*\/]|في)\s*(\d+(?:\.\d+)?)(?:\s*(?:[xX*]|عدد|حبه|حبة)\s*(\d+))?/;
    const pairMatch = line.match(pairRegex);
    if (pairMatch) {
      const a = parseFloat(pairMatch[1]);
      const b = parseFloat(pairMatch[2]);
      if (a > 0 && b > 0) {
        let qty = pairMatch[3] ? Math.max(1, Math.min(99, parseInt(pairMatch[3], 10))) : 1;
        if (!pairMatch[3]) {
          const q2 = norm.match(/(?:عدد|كميه|كمية|حبه|حبة)\s*[:=\-]?\s*(\d+)/);
          if (q2) qty = Math.max(1, Math.min(99, parseInt(q2[1], 10)));
        }
        const L = order === "LW" ? a : b;
        const W = order === "LW" ? b : a;
        const stripped = line.replace(pairRegex, " ");
        rows.push({
          id: `ocr_${idx}_${rows.length}`,
          name: cleanRoomName(stripped),
          L: formatNumStr(L),
          W: formatNumStr(W),
          qty,
          p: "",
          selected: true,
          rawLine: origLine,
        });
        continue;
      }
    }

    // 3b. Partial pair where one side is missing / dash / "غير جاهز", e.g., "150 x -" or "- x 120"
    const leftOnlyMatch = line.match(/(\d+(?:\.\d+)?)\s*(?:[xX*\/]|في)\s*(?:[-?_]+|غير\s*جاهز|$)/);
    const rightOnlyMatch = line.match(/(?:[-?_]+|غير\s*جاهز)\s*(?:[xX*\/]|في)\s*(\d+(?:\.\d+)?)/);
    if (leftOnlyMatch || rightOnlyMatch) {
      const val = parseFloat((leftOnlyMatch?.[1] || rightOnlyMatch?.[1]) || "");
      if (!isNaN(val) && val > 0) {
        const isFirstSide = Boolean(leftOnlyMatch);
        const isL = (order === "LW" && isFirstSide) || (order === "WL" && !isFirstSide);
        const lStr = isL ? formatNumStr(val) : "";
        const wStr = isL ? "" : formatNumStr(val);
        const stripped = origLine
          .replace(/[\d٠-٩.]+/g, " ")
          .replace(/غير\s*جاهز|فاضي|ناقص/g, " ");
        rows.push({
          id: `ocr_${idx}_${rows.length}`,
          name: cleanRoomName(stripped),
          L: lStr,
          W: wStr,
          qty: 1,
          p: computePendingFlag(lStr, wStr),
          selected: true,
          rawLine: origLine,
        });
        continue;
      }
    }

    // 4. Tabular line with 2+ plain numbers (e.g., "1  150  120  مطبخ" or "140   110")
    if (numsInLine.length >= 2) {
      const vals = numsInLine.map((s) => parseFloat(s)).filter((n) => !isNaN(n) && n > 0);
      let a: number | null = null;
      let b: number | null = null;
      let qty = 1;

      if (vals.length === 2) {
        // Check if first number is clearly a row serial like "3)" or "3-" followed by only ONE dimension
        if (/^\s*\d{1,3}\s*[).\-:#]/.test(line) && Number.isInteger(vals[0]) && vals[0] <= 100 && /غير\s*جاهز|فاضي|ناقص|-|\?/.test(norm)) {
          const lStr = order === "LW" ? formatNumStr(vals[1]) : "";
          const wStr = order === "LW" ? "" : formatNumStr(vals[1]);
          const stripped = origLine.replace(/[\d٠-٩.]+/g, " ").replace(/غير\s*جاهز|فاضي|ناقص/g, " ");
          rows.push({
            id: `ocr_${idx}_${rows.length}`,
            name: cleanRoomName(stripped),
            L: lStr,
            W: wStr,
            qty: 1,
            p: computePendingFlag(lStr, wStr),
            selected: true,
            rawLine: origLine,
          });
          continue;
        }
        a = vals[0];
        b = vals[1];
      } else if (vals.length >= 3) {
        if (Number.isInteger(vals[0]) && vals[0] <= 50 && (vals[1] >= 15 || vals[1] < 10)) {
          a = vals[1];
          b = vals[2];
          if (vals[3] && Number.isInteger(vals[3]) && vals[3] >= 1 && vals[3] <= 50) {
            qty = vals[3];
          }
        } else {
          a = vals[0];
          b = vals[1];
          if (Number.isInteger(vals[2]) && vals[2] >= 1 && vals[2] <= 50) {
            qty = vals[2];
          }
        }
      }

      if (a && b && a > 0 && b > 0) {
        const L = order === "LW" ? a : b;
        const W = order === "LW" ? b : a;
        const stripped = line.replace(/\d+(?:\.\d+)?/g, " ");
        rows.push({
          id: `ocr_${idx}_${rows.length}`,
          name: cleanRoomName(stripped),
          L: formatNumStr(L),
          W: formatNumStr(W),
          qty,
          p: "",
          selected: true,
          rawLine: origLine,
        });
        continue;
      }
    }

    // 5. Line with a window number (and/or name or "غير جاهز") but NO length & NO width:
    //    e.g. "3", "3)", "3 - مطبخ", "4 غير جاهز", "شباك 5"
    if (numsInLine.length === 1) {
      const singleVal = parseFloat(numsInLine[0]);
      const looksLikeRowNumber =
        Number.isInteger(singleVal) &&
        singleVal >= 1 &&
        singleVal <= 300 &&
        (/^\s*(?:شباك\s*)?#?\d{1,3}(?:\s*[).\-:#]|$|\s+)/.test(line) || /غير\s*جاهز|فاضي|ناقص/.test(norm));

      if (looksLikeRowNumber) {
        const stripped = origLine
          .replace(/[\d٠-٩.]+/g, " ")
          .replace(/غير\s*جاهز|فاضي|ناقص/g, " ");
        rows.push({
          id: `ocr_${idx}_${rows.length}`,
          name: cleanRoomName(stripped),
          L: "",
          W: "",
          qty: 1,
          p: "B",
          selected: true,
          rawLine: origLine,
        });
        continue;
      }
    }
  }

  return { rows, detectedOrder: order };
}
