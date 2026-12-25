import React from "react";
import type { BuildResult, StepNum } from "../types";
import { dstr } from "../utils/storage";

interface SaveExportModalProps {
  saveOpen: boolean;
  onCloseSave: () => void;
  altOpen: boolean;
  onCloseAlt: () => void;
  onOpenAltFromSave: () => void;
  altTextOpen: boolean;
  onToggleAltText: () => void;
  step: StepNum;
  pjName: string;
  onChangePjName: (v: string) => void;
  res: BuildResult;
  s4IncSpecs: boolean;
  onChangeS4IncSpecs: (v: boolean) => void;
  s4IncCut: boolean;
  onChangeS4IncCut: (v: boolean) => void;
  s4IncPrice: boolean;
  onChangeS4IncPrice: (v: boolean) => void;
  onExportPdf: (mode: "save" | "share") => void;
  onExportXlsx: (mode: "save" | "share") => void;
  onExportStep4Pdf: (merged: boolean, mode: "save" | "share") => void;
  onExportStep4Xlsx: (merged: boolean, mode: "save" | "share") => void;
  onExportCsv: () => void;
  onCopyForExcel: (msg?: string) => void;
  onSharePlainText: () => void;
  onRetryLastSave: () => void;
  getPlainTextResults: () => string;
}

export default function SaveExportModal({
  saveOpen,
  onCloseSave,
  altOpen,
  onCloseAlt,
  onOpenAltFromSave,
  altTextOpen,
  onToggleAltText,
  step,
  pjName,
  onChangePjName,
  res,
  s4IncSpecs,
  onChangeS4IncSpecs,
  s4IncCut,
  onChangeS4IncCut,
  s4IncPrice,
  onChangeS4IncPrice,
  onExportPdf,
  onExportXlsx,
  onExportStep4Pdf,
  onExportStep4Xlsx,
  onExportCsv,
  onCopyForExcel,
  onSharePlainText,
  onRetryLastSave,
  getPlainTextResults,
}: SaveExportModalProps) {
  return (
    <>
      {/* نافذة الحفظ والمشاركة */}
      {saveOpen && (
        <div className="dlg">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
            <b style={{ fontSize: 19 }}>💾 حفظ ومشاركة النتائج</b>
            <button
              type="button"
              className="btn sm"
              style={{ width: "auto", margin: 0 }}
              onClick={onCloseSave}
            >
              ✕
            </button>
          </div>

          <label className="svl">
            <span>
              اسم المشروع <small>(يُكتب في الترويسة ويُسمّى به الملف)</small>
            </span>
            <input
              id="pjName"
              maxLength={60}
              placeholder="مثال: فيلا أبو أحمد"
              autoComplete="off"
              value={pjName}
              onChange={(e) => onChangePjName(e.target.value)}
            />
          </label>

          <div className="svinfo">
            تلقائياً في الترويسة: {res.type} · <bdi dir="ltr">{dstr()}</bdi> · {res.data.length} شباك
            {res.hasQ ? ` (${res.qtotal} قطعة)` : ""}
          </div>

          {step === 5 ? (
            <>
              <div className="s4w-sel-box">
                <label className="s4w-sel-opt">
                  <input
                    type="checkbox"
                    className="s4w-chk"
                    checked={s4IncSpecs}
                    onChange={(e) => onChangeS4IncSpecs(e.target.checked)}
                  />
                  <span>🪟 التفاصيل</span>
                </label>
                <label className="s4w-sel-opt">
                  <input
                    type="checkbox"
                    className="s4w-chk"
                    checked={s4IncCut}
                    onChange={(e) => onChangeS4IncCut(e.target.checked)}
                  />
                  <span>✂️ التقطيع المحدد</span>
                </label>
                <label className="s4w-sel-opt">
                  <input
                    type="checkbox"
                    className="s4w-chk"
                    checked={s4IncPrice}
                    onChange={(e) => onChangeS4IncPrice(e.target.checked)}
                  />
                  <span>💰 التسعير</span>
                </label>
              </div>

              <div className="s4w-exp-sec">
                <div className="s4w-exp-lbl">🔗 تنزيل مدمج (جدول النتائج + التفاصيل والتقطيع والتسعير)</div>
                <div className="svgrid">
                  <button
                    type="button"
                    className="btn p"
                    onClick={() => {
                      onCloseSave();
                      onExportStep4Pdf(true, "save");
                    }}
                  >
                    📄 PDF مدمج
                  </button>
                  <button
                    type="button"
                    className="btn p"
                    onClick={() => {
                      onCloseSave();
                      onExportStep4Xlsx(true, "save");
                    }}
                  >
                    📊 إكسل مدمج
                  </button>
                  <button
                    type="button"
                    className="btn g"
                    onClick={() => {
                      onCloseSave();
                      onExportStep4Pdf(true, "share");
                    }}
                  >
                    📤 مشاركة PDF مدمج
                  </button>
                  <button
                    type="button"
                    className="btn g"
                    onClick={() => {
                      onCloseSave();
                      onExportStep4Xlsx(true, "share");
                    }}
                  >
                    📤 مشاركة إكسل مدمج
                  </button>
                </div>
              </div>

              <div className="s4w-exp-sec" style={{ marginTop: 12 }}>
                <div className="s4w-exp-lbl">📑 تنزيل منفصل (التفاصيل والتقطيع والتسعير فقط)</div>
                <div className="svgrid">
                  <button
                    type="button"
                    className="btn w"
                    onClick={() => {
                      onCloseSave();
                      onExportStep4Pdf(false, "save");
                    }}
                  >
                    📄 PDF منفصل
                  </button>
                  <button
                    type="button"
                    className="btn w"
                    onClick={() => {
                      onCloseSave();
                      onExportStep4Xlsx(false, "save");
                    }}
                  >
                    📊 إكسل منفصل
                  </button>
                  <button
                    type="button"
                    className="btn g"
                    onClick={() => {
                      onCloseSave();
                      onExportStep4Pdf(false, "share");
                    }}
                  >
                    📤 مشاركة PDF منفصل
                  </button>
                  <button
                    type="button"
                    className="btn g"
                    onClick={() => {
                      onCloseSave();
                      onExportStep4Xlsx(false, "share");
                    }}
                  >
                    📤 مشاركة إكسل منفصل
                  </button>
                </div>
              </div>
            </>
          ) : (
            <div className="svgrid">
              <button
                type="button"
                className="btn p"
                onClick={() => {
                  onCloseSave();
                  onExportPdf("save");
                }}
              >
                📄 حفظ PDF
              </button>
              <button
                type="button"
                className="btn p"
                onClick={() => {
                  onCloseSave();
                  onExportXlsx("save");
                }}
              >
                📊 حفظ إكسل
              </button>
              <button
                type="button"
                className="btn g"
                onClick={() => {
                  onCloseSave();
                  onExportPdf("share");
                }}
              >
                📤 مشاركة PDF
              </button>
              <button
                type="button"
                className="btn g"
                onClick={() => {
                  onCloseSave();
                  onExportXlsx("share");
                }}
              >
                📤 مشاركة إكسل
              </button>
            </div>
          )}

          <details className="svmore">
            <summary>خيارات أخرى</summary>
            <button
              type="button"
              className="btn g"
              onClick={() => onCopyForExcel("تم النسخ. الصقها في إكسل")}
            >
              📋 نسخ للإكسل
            </button>
            <button type="button" className="btn g" onClick={onSharePlainText}>
              💬 إرسال النتائج كنص
            </button>
            <button
              type="button"
              className="btn w"
              onClick={() => {
                onCloseSave();
                onExportCsv();
              }}
            >
              📄 ملف نصي CSV
            </button>
            <button type="button" className="btn w" onClick={onOpenAltFromSave}>
              🆘 لم يُحفظ الملف؟ جرّب طرقاً بديلة
            </button>
          </details>
        </div>
      )}

      {/* نافذة الطرق البديلة */}
      {altOpen && (
        <div className="dlg">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
            <b style={{ fontSize: 19 }}>🆘 طرق بديلة للحصول على النتائج</b>
            <button
              type="button"
              className="btn sm"
              style={{ width: "auto", margin: 0 }}
              onClick={onCloseAlt}
            >
              ✕
            </button>
          </div>
          <p className="lead">بعض المتصفحات تمنع حفظ الملفات تلقائياً. جرّب إحدى هذه الطرق:</p>
          <button type="button" className="btn p" onClick={onRetryLastSave}>
            📂 إعادة تنزيل الملف
          </button>
          <button
            type="button"
            className="btn g"
            onClick={() => onCopyForExcel("تم النسخ. الصقها في إكسل أو Google Sheets")}
          >
            📋 نسخ الجدول ثم لصقه في إكسل
          </button>
          <button
            type="button"
            className="btn g"
            onClick={() => {
              const t = getPlainTextResults();
              if (t) {
                const a = document.createElement("a");
                a.href = `https://wa.me/?text=${encodeURIComponent(t)}`;
                a.target = "_blank";
                a.rel = "noopener";
                document.body.appendChild(a);
                a.click();
                a.remove();
              }
            }}
          >
            💬 إرسال النتائج بالواتساب
          </button>
          <button type="button" className="btn" onClick={onToggleAltText}>
            👁 عرض النتائج كنص لنسخه يدوياً
          </button>
          {altTextOpen && <textarea readOnly value={getPlainTextResults()} />}
        </div>
      )}
    </>
  );
}
