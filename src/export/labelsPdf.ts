import { PDFDocument, PDFPage, PDFFont, rgb, RGB } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import arRegSrc from "../assets/fonts/NotoSansArabic-Regular.ttf?inline";
import arBoldSrc from "../assets/fonts/NotoSansArabic-Bold.ttf?inline";
import symRegSrc from "../assets/fonts/DejaVuSans.ttf?inline";
import symBoldSrc from "../assets/fonts/DejaVuSans-Bold.ttf?inline";
import { SIG_NAME } from "../engine/calc";
import type { Step4SpecRow } from "../types";

export interface LabelsPdfInfo {
  project: string;
  type: string;
  unitLabel: string;
  date: string;
  specs: Step4SpecRow[];
}

interface DualFont {
  ar: PDFFont;
  sym: PDFFont;
}

function decodeBase64(dataUri: string): Uint8Array {
  const b64 = dataUri.includes(",") ? dataUri.split(",")[1] : dataUri;
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

async function resolveFont(src: string): Promise<Uint8Array> {
  if (src.startsWith("data:")) return decodeBase64(src);
  const res = await fetch(src);
  if (!res.ok) throw new Error("font fetch failed");
  return new Uint8Array(await res.arrayBuffer());
}

const AR_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
const LTR_RE = /[A-Za-z0-9٠-٩]/;

function cleanPdf(s: string): string {
  return String(s || "")
    .replace(/[\u2066-\u2069\u200E\u200F]/g, "")
    .replace(/[^\u0020-\u007E\u00A0-\u00FF\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF\u2013\u2014\u2026\u2212\u00D7\u00F7\u00B2]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function swapB(ch: string) {
  return ch === "(" ? ")" : ch === ")" ? "(" : ch;
}

function toVisual(raw: string): { text: string; ar: boolean }[] {
  const s = cleanPdf(raw);
  if (!s) return [];
  if (!AR_RE.test(s)) return [{ text: s, ar: false }];
  const segs: { dir: "rtl" | "ltr" | "n"; raw: string }[] = [];
  let i = 0;
  while (i < s.length) {
    if (AR_RE.test(s[i])) {
      let j = i + 1;
      while (j < s.length) {
        if (AR_RE.test(s[j]) || s[j] === "ـ" || s[j] === "،") j++;
        else if (s[j] === " ") {
          let k = j + 1;
          while (k < s.length && s[k] === " ") k++;
          if (k < s.length && AR_RE.test(s[k])) j = k;
          else break;
        } else break;
      }
      segs.push({ dir: "rtl", raw: s.slice(i, j) });
      i = j;
    } else if (LTR_RE.test(s[i])) {
      let j = i + 1;
      while (j < s.length && (LTR_RE.test(s[j]) || s[j] === "." || s[j] === "-" || s[j] === "/")) j++;
      segs.push({ dir: "ltr", raw: s.slice(i, j) });
      i = j;
    } else {
      let j = i + 1;
      while (j < s.length && !AR_RE.test(s[j]) && !LTR_RE.test(s[j])) j++;
      segs.push({ dir: "n", raw: s.slice(i, j) });
      i = j;
    }
  }
  return segs.reverse().map((seg) =>
    seg.dir === "rtl"
      ? { text: seg.raw, ar: true }
      : seg.dir === "ltr"
        ? { text: seg.raw, ar: false }
        : { text: [...seg.raw].reverse().map(swapB).join(""), ar: false }
  );
}

function drawRtl(
  page: PDFPage,
  text: string,
  x: number,
  yTop: number,
  align: "left" | "center" | "right",
  fonts: DualFont,
  size: number,
  color: RGB,
  pageH: number,
  maxW?: number
) {
  let s = cleanPdf(text);
  if (!s) return;
  const measure = (txt: string) =>
    toVisual(txt).reduce((a, t) => a + (t.ar ? fonts.ar : fonts.sym).widthOfTextAtSize(t.text, size), 0);
  if (maxW && measure(s) > maxW) {
    while (s.length > 2 && measure(`${s}…`) > maxW) s = s.slice(0, -1);
    s = `${s}…`;
  }
  const toks = toVisual(s);
  const totalW = toks.reduce((a, t) => a + (t.ar ? fonts.ar : fonts.sym).widthOfTextAtSize(t.text, size), 0);
  let cx = align === "center" ? x - totalW / 2 : align === "right" ? x - totalW : x;
  const baseY = pageH - (yTop + size * 0.32);
  for (const t of toks) {
    const f = t.ar ? fonts.ar : fonts.sym;
    page.drawText(t.text, { x: cx, y: baseY, size, font: f, color });
    cx += f.widthOfTextAtSize(t.text, size);
  }
}

/**
 * Generates a printable A4 Portrait PDF with 8 cut-ready window sticker labels per page (2 cols x 4 rows).
 */
export async function buildLabelsPdf(info: LabelsPdfInfo): Promise<Blob> {
  const W = 595.28;
  const H = 841.89;
  const M = 24;
  const GAP = 14;
  const COLS = 2;
  const ROWS = 4;
  const PER_PAGE = COLS * ROWS;
  const CARD_W = (W - 2 * M - GAP) / COLS;
  const CARD_H = (H - 2 * M - (ROWS - 1) * GAP) / ROWS;

  const pdfDoc = await PDFDocument.create();
  pdfDoc.registerFontkit(fontkit);
  pdfDoc.setTitle(cleanPdf(info.project ? `ملصقات - ${info.project}` : "ملصقات الشبابيك"));
  pdfDoc.setProducer("حاسبة القياسات");

  const [arRegB, arBoldB, symRegB, symBoldB] = await Promise.all([
    resolveFont(arRegSrc),
    resolveFont(arBoldSrc),
    resolveFont(symRegSrc),
    resolveFont(symBoldSrc),
  ]);
  const fReg: DualFont = {
    ar: await pdfDoc.embedFont(arRegB, { subset: true }),
    sym: await pdfDoc.embedFont(symRegB, { subset: true }),
  };
  const fBold: DualFont = {
    ar: await pdfDoc.embedFont(arBoldB, { subset: true }),
    sym: await pdfDoc.embedFont(symBoldB, { subset: true }),
  };

  const DARK = rgb(0.12, 0.16, 0.22);
  const INK = rgb(0.07, 0.1, 0.15);
  const MUTED = rgb(0.42, 0.45, 0.5);
  const BORDER = rgb(0.72, 0.76, 0.82);
  const BG_LIGHT = rgb(0.96, 0.97, 0.99);
  const WHITE = rgb(1, 1, 1);
  const ACCENT = rgb(0.06, 0.44, 0.84);

  const items = info.specs;
  const totalPages = Math.max(1, Math.ceil(items.length / PER_PAGE));

  for (let pIdx = 0; pIdx < totalPages; pIdx++) {
    const page = pdfDoc.addPage([W, H]);
    const slice = items.slice(pIdx * PER_PAGE, (pIdx + 1) * PER_PAGE);

    slice.forEach((sp, i) => {
      const row = Math.floor(i / COLS);
      // RTL order: first card on the right column, second on the left
      const col = i % COLS === 0 ? 1 : 0;
      const x = M + col * (CARD_W + GAP);
      const yTop = M + row * (CARD_H + GAP);

      // Card outer box
      page.drawRectangle({
        x,
        y: H - (yTop + CARD_H),
        width: CARD_W,
        height: CARD_H,
        color: WHITE,
        borderColor: BORDER,
        borderWidth: 1.2,
      });

      // Top dark banner
      const BAN_H = 34;
      page.drawRectangle({
        x,
        y: H - (yTop + BAN_H),
        width: CARD_W,
        height: BAN_H,
        color: DARK,
      });

      const titleTxt = sp.name ? `شباك #${sp.num} — ${sp.name}` : `شباك رقم #${sp.num}`;
      drawRtl(page, titleTxt, x + CARD_W - 10, yTop + 17, "right", fBold, 13, WHITE, H, CARD_W - 68);
      if (sp.qty > 1) {
        drawRtl(page, `× ${sp.qty}`, x + 10, yTop + 17, "left", fBold, 13, rgb(0.58, 0.78, 1), H);
      }

      // Dimensions highlight strip
      const DIM_Y = yTop + BAN_H + 10;
      page.drawRectangle({
        x: x + 10,
        y: H - (DIM_Y + 34),
        width: CARD_W - 20,
        height: 34,
        color: BG_LIGHT,
        borderColor: BORDER,
        borderWidth: 0.7,
      });
      drawRtl(
        page,
        `${sp.dim} ${info.unitLabel}`,
        x + CARD_W / 2,
        DIM_Y + 17,
        "center",
        fBold,
        16,
        ACCENT,
        H,
        CARD_W - 28
      );

      // Project & type
      const projLine = info.project ? `${info.project} | ${info.type}` : info.type;
      drawRtl(page, projLine, x + CARD_W - 12, DIM_Y + 50, "right", fBold, 9.5, INK, H, CARD_W - 24);

      // Optional specs (direction, color, glass)
      const specParts = [
        sp.dir && `الفتح: ${sp.dir}`,
        sp.color && `اللون: ${sp.color}`,
        sp.glass && `الزجاج: ${sp.glass}`,
      ].filter(Boolean);
      if (specParts.length) {
        drawRtl(
          page,
          specParts.join("  |  "),
          x + CARD_W - 12,
          DIM_Y + 70,
          "right",
          fReg,
          9.5,
          INK,
          H,
          CARD_W - 24
        );
      }
      if (sp.note) {
        drawRtl(
          page,
          `ملاحظة: ${sp.note}`,
          x + CARD_W - 12,
          DIM_Y + 89,
          "right",
          fReg,
          9,
          MUTED,
          H,
          CARD_W - 24
        );
      }

      // Footer line inside label
      const fY = yTop + CARD_H - 18;
      page.drawLine({
        start: { x: x + 10, y: H - (fY - 9) },
        end: { x: x + CARD_W - 10, y: H - (fY - 9) },
        thickness: 0.6,
        color: BORDER,
      });
      drawRtl(page, SIG_NAME, x + CARD_W - 10, fY, "right", fReg, 8, MUTED, H, CARD_W - 85);
      drawRtl(page, info.date, x + 10, fY, "left", fReg, 8, MUTED, H);
    });
  }

  const bytes = await pdfDoc.save();
  return new Blob([new Uint8Array(bytes)], { type: "application/pdf" });
}
