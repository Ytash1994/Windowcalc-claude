import { UF, r6, shownV } from "../engine/calc";
import type { AppState, BuildResult } from "../types";

export interface StockCutPiece {
  lenCm: number;
  winNum: string;
}

export interface PackedBar {
  cuts: StockCutPiece[];
  usedCm: number;
  wasteCm: number;
  pctUsed: number;
}

export interface StockBarPlan {
  barLengthCm: number;
  kerfCm: number;
  bars: PackedBar[];
  oversized: StockCutPiece[];
  totalBars: number;
  totalUsedCm: number;
  totalWasteCm: number;
  wastePct: number;
}

/**
 * 1D Cutting-Stock Optimizer (First Fit Decreasing) with saw blade kerf.
 * Minimizes the number of stock aluminum bars (e.g. 600 cm) and total waste.
 */
export function optimizeStockBars(
  pieces: StockCutPiece[],
  barLengthCm = 600,
  kerfCm = 0.3
): StockBarPlan {
  const safeBar = Math.max(50, barLengthCm || 600);
  const safeKerf = Math.max(0, Math.min(5, kerfCm || 0));

  const sorted = [...pieces]
    .filter((p) => Number.isFinite(p.lenCm) && p.lenCm > 0)
    .sort((a, b) => b.lenCm - a.lenCm);

  const oversized: StockCutPiece[] = [];
  const rawBars: { cuts: StockCutPiece[]; usedCm: number }[] = [];

  for (const p of sorted) {
    if (p.lenCm > safeBar + 1e-6) {
      oversized.push(p);
      continue;
    }
    let placed = false;
    for (const bar of rawBars) {
      const needed = bar.cuts.length > 0 ? p.lenCm + safeKerf : p.lenCm;
      if (bar.usedCm + needed <= safeBar + 1e-6) {
        bar.cuts.push(p);
        bar.usedCm = r6(bar.usedCm + needed);
        placed = true;
        break;
      }
    }
    if (!placed) {
      rawBars.push({ cuts: [p], usedCm: r6(p.lenCm) });
    }
  }

  const bars: PackedBar[] = rawBars.map((b) => {
    const wasteCm = r6(Math.max(0, safeBar - b.usedCm));
    const pctUsed = Math.min(100, Math.round((b.usedCm / safeBar) * 1000) / 10);
    return { cuts: b.cuts, usedCm: b.usedCm, wasteCm, pctUsed };
  });

  const totalBars = bars.length;
  const totalUsedCm = r6(bars.reduce((a, b) => a + b.usedCm, 0));
  const totalStockCm = totalBars * safeBar;
  const totalWasteCm = r6(Math.max(0, totalStockCm - totalUsedCm));
  const wastePct =
    totalStockCm > 0 ? Math.round((totalWasteCm / totalStockCm) * 1000) / 10 : 0;

  return {
    barLengthCm: safeBar,
    kerfCm: safeKerf,
    bars,
    oversized,
    totalBars,
    totalUsedCm,
    totalWasteCm,
    wastePct,
  };
}

export interface AccessoryRates {
  rollersPerWin: number;
  locksPerWin: number;
  cornersPerWin: number;
  screwsPerWin: number;
  rubberSides: number;
  brushFactor: number;
}

export const DEFAULT_ACCESSORY_RATES: AccessoryRates = {
  rollersPerWin: 4,
  locksPerWin: 2,
  cornersPerWin: 8,
  screwsPerWin: 12,
  rubberSides: 2,
  brushFactor: 2,
};

export interface AccessoryLine {
  id: string;
  icon: string;
  name: string;
  qty: number;
  unit: string;
  detail: string;
}

export function calculateAccessories(
  state: AppState,
  res: BuildResult,
  rates: AccessoryRates = DEFAULT_ACCESSORY_RATES
): AccessoryLine[] {
  const totalWins = res.qtotal;
  const toMeters = UF[state.unit] / 100;

  let glassPerimeterM = 0;
  let framePerimeterM = 0;

  res.data.forEach((d) => {
    if (d.L !== null && d.W !== null) {
      framePerimeterM += 2 * (d.L + d.W) * toMeters * d.q;
    }
    const g = shownV(state, "G", d.res["G"] ?? "", false);
    const h = shownV(state, "H", d.res["H"] ?? "", false);
    if (typeof g === "number" && typeof h === "number" && g > 0 && h > 0) {
      glassPerimeterM += 2 * (g + h) * toMeters * d.q;
    } else if (d.L !== null && d.W !== null) {
      glassPerimeterM += 2 * (d.L + d.W) * toMeters * d.q;
    }
  });

  // Add 5% safety margin for rubber and brush rolls
  const rubberMeters = Math.ceil(glassPerimeterM * rates.rubberSides * 1.05);
  const brushMeters = Math.ceil(framePerimeterM * rates.brushFactor * 1.05);

  return [
    {
      id: "rollers",
      icon: "⚙️",
      name: "عجلات الدرف",
      qty: totalWins * rates.rollersPerWin,
      unit: "حبة",
      detail: `${rates.rollersPerWin} لكل شباك × ${totalWins}`,
    },
    {
      id: "locks",
      icon: "🔒",
      name: "أقفال ومقابض",
      qty: totalWins * rates.locksPerWin,
      unit: "حبة",
      detail: `${rates.locksPerWin} لكل شباك × ${totalWins}`,
    },
    {
      id: "corners",
      icon: "📐",
      name: "زوايا تجميع",
      qty: totalWins * rates.cornersPerWin,
      unit: "حبة",
      detail: `${rates.cornersPerWin} لكل شباك × ${totalWins}`,
    },
    {
      id: "rubber",
      icon: "〰️",
      name: "ربر زجاج (كوشوك)",
      qty: rubberMeters,
      unit: "متر طولي",
      detail: `محيط الزجاج × ${rates.rubberSides} (+5% احتياط)`,
    },
    {
      id: "brush",
      icon: "🧹",
      name: "فرشاة عزل (فراشي)",
      qty: brushMeters,
      unit: "متر طولي",
      detail: `محيط الشبابيك × ${rates.brushFactor} (+5% احتياط)`,
    },
    {
      id: "screws",
      icon: "🔩",
      name: "براغي وتثبيت",
      qty: totalWins * rates.screwsPerWin,
      unit: "برغي",
      detail: `${rates.screwsPerWin} لكل شباك × ${totalWins}`,
    },
  ];
}
