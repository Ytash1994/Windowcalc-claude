import React from "react";
import { UFULL } from "../engine/calc";
import type { ParsedWorkbook } from "../export/xlsxImport";
import type { UnitCode } from "../types";

export interface XlImportState {
  fileName: string;
  parsed: ParsedWorkbook;
  useRows: boolean;
  useSettings: boolean;
  unit: UnitCode;
  mode: "add" | "rep";
  err: string;
}

interface ExcelImportModalProps {
  xlImportState: XlImportState | null;
  setXlImportState: React.Dispatch<React.SetStateAction<XlImportState | null>>;
  onExecute: () => void;
}

export default function ExcelImportModal({
  xlImportState,
  setXlImportState,
  onExecute,
}: ExcelImportModalProps) {
  if (!xlImportState) return null;

  return (
    <div className="pop-modal" onClick={() => setXlImportState(null)}>
      <div className="wbox" onClick={(e) => e.stopPropagation()}>
        <h2 style={{ marginBottom: 6 }}>📊 استيراد من Excel</h2>
        <p className="wl" style={{ marginTop: 0 }}>
          الملف: <b>{xlImportState.fileName}</b>
          {xlImportState.parsed.projectName ? ` · المشروع: ${xlImportState.parsed.projectName}` : ""}
          . اختر ما تريد أخذه منه:
        </p>

        {xlImportState.parsed.rows && (
          <>
            <label className="xlc">
              <input
                type="checkbox"
                checked={xlImportState.useRows}
                onChange={(ev) =>
                  setXlImportState((prev) =>
                    prev ? { ...prev, useRows: ev.target.checked, err: "" } : null
                  )
                }
              />
              <span>
                📏 القياسات: <b>{xlImportState.parsed.rows.length}</b> شباك
                {(() => {
                  const ready = xlImportState.parsed.rows!.filter(
                    (r) => r.l !== null && r.w !== null
                  ).length;
                  const pendCnt = xlImportState.parsed.rows!.length - ready;
                  const parts: string[] = [];
                  if (pendCnt > 0) parts.push(`منها ${pendCnt} غير جاهز`);
                  if (xlImportState.parsed.hasNames) parts.push("شاملة الأسماء");
                  return parts.length ? ` (${parts.join(" · ")})` : "";
                })()}
              </span>
            </label>

            {xlImportState.useRows && (
              <div className="xlsub">
                <label className="xlu-lbl">
                  وحدة القياسات في الملف
                  <select
                    value={xlImportState.unit}
                    onChange={(ev) =>
                      setXlImportState((prev) =>
                        prev ? { ...prev, unit: ev.target.value as UnitCode } : null
                      )
                    }
                  >
                    {(["m", "cm", "mm"] as UnitCode[]).map((u) => (
                      <option key={u} value={u}>
                        {UFULL[u]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="xlr">
                  <input
                    type="radio"
                    name="xlmode"
                    checked={xlImportState.mode === "add"}
                    onChange={() =>
                      setXlImportState((prev) => (prev ? { ...prev, mode: "add" } : null))
                    }
                  />
                  <span>إضافتها بعد شبابيكي الحالية</span>
                </label>
                <label className="xlr">
                  <input
                    type="radio"
                    name="xlmode"
                    checked={xlImportState.mode === "rep"}
                    onChange={() =>
                      setXlImportState((prev) => (prev ? { ...prev, mode: "rep" } : null))
                    }
                  />
                  <span>استبدال شبابيكي الحالية بها</span>
                </label>
              </div>
            )}
          </>
        )}

        {xlImportState.parsed.settings && (
          <label className="xlc">
            <input
              type="checkbox"
              checked={xlImportState.useSettings}
              onChange={(ev) =>
                setXlImportState((prev) =>
                  prev ? { ...prev, useSettings: ev.target.checked, err: "" } : null
                )
              }
            />
            <span>
              ⚙ الإعدادات: النوع «{String(xlImportState.parsed.settings.type || "")}» والعلاقات
              والتخصيص <small>(تستبدل علاقاتك الحالية)</small>
            </span>
          </label>
        )}

        {xlImportState.err && <div className="xl-err">{xlImportState.err}</div>}

        <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
          <button
            type="button"
            className="btn sm"
            style={{ flex: 1 }}
            onClick={() => setXlImportState(null)}
          >
            إلغاء
          </button>
          <button
            type="button"
            className="btn sm p"
            style={{ flex: 1 }}
            onClick={onExecute}
          >
            استيراد ✓
          </button>
        </div>
      </div>
    </div>
  );
}
