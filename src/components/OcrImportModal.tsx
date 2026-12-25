import React, { useRef, useState } from "react";
import { UN } from "../engine/calc";
import type { UnitCode, WindowRow } from "../types";
import { capturePhotoWithNativeCamera, getNativeMediaPlugin } from "../utils/nativeMedia";
import {
  computePendingFlag,
  parseOcrMeasurements,
  runOcrOnImage,
  type OcrParsedRow,
  type PairOrder,
} from "../utils/ocrMeasurements";

interface OcrImportModalProps {
  open: boolean;
  unit: UnitCode;
  onClose: () => void;
  onApplyRows: (rows: WindowRow[], replace: boolean) => void;
  onToast: (msg: string, ms?: number) => void;
}

export default function OcrImportModal({
  open,
  unit,
  onClose,
  onApplyRows,
  onToast,
}: OcrImportModalProps) {
  const [imageUrl, setImageUrl] = useState<string>("");
  const [enhance, setEnhance] = useState(true);
  const [pairOrder, setPairOrder] = useState<PairOrder>("LW");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [statusText, setStatusText] = useState("");
  const [rawText, setRawText] = useState("");
  const [rows, setRows] = useState<OcrParsedRow[]>([]);
  const [errorMsg, setErrorMsg] = useState("");

  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  const processDataUrl = async (dataUrl: string, orderOverride?: PairOrder) => {
    setImageUrl(dataUrl);
    setErrorMsg("");
    setBusy(true);
    setProgress(5);
    setStatusText("جاري قراءة القياسات من الصورة…");
    try {
      const text = await runOcrOnImage(dataUrl, {
        lang: "ara+eng",
        enhance,
        onProgress: (pct, st) => {
          setProgress(pct);
          setStatusText(st);
        },
      });
      setRawText(text);
      const parsed = parseOcrMeasurements(text, orderOverride || pairOrder);
      setPairOrder(parsed.detectedOrder);
      setRows(parsed.rows);
      if (parsed.rows.length === 0) {
        setErrorMsg(
          "لم أتمكن من استخراج قياسات واضحة تلقائياً. يمكنك تعديل النص المقروء أدناه أو التقاط صورة أوضح بإضاءة جيدة."
        );
      } else {
        onToast(`تم استخراج ${parsed.rows.length} شباك من الصورة ✓`);
      }
    } catch {
      setErrorMsg("تعذّرت قراءة الصورة. تأكد من وضوح الصورة أو الاتصال بالإنترنت في أول مرة فقط لتحميل ملف اللغة.");
    } finally {
      setBusy(false);
    }
  };

  const handleFilePicked = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        void processDataUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleTakePhotoClick = async () => {
    setErrorMsg("");
    const native = getNativeMediaPlugin();
    if (native) {
      try {
        const dataUrl = await capturePhotoWithNativeCamera();
        if (dataUrl) {
          await processDataUrl(dataUrl);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err || "");
        if (msg.includes("CAMERA_PERMISSION_DENIED")) {
          onToast("يرجى السماح بصلاحية الكاميرا من إعدادات التطبيق للتصوير", 3800);
          setErrorMsg("تم رفض صلاحية الكاميرا. فعّل صلاحية الكاميرا لتطبيق «حاسبة القياسات» ثم حاول مجدداً.");
        } else {
          onToast("تعذّر فتح الكاميرا — يمكنك اختيار صورة من المعرض", 3200);
        }
      }
      return;
    }

    // Web browser: request camera permission explicitly if supported, then open camera capture input
    if (navigator.mediaDevices?.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "environment" },
        });
        stream.getTracks().forEach((t) => t.stop());
      } catch {
        // Still allow native mobile file capture input if getUserMedia is restricted
      }
    }
    cameraInputRef.current?.click();
  };

  const handleSwapAllLW = () => {
    setPairOrder((prev) => (prev === "LW" ? "WL" : "LW"));
    setRows((prev) =>
      prev.map((r) => ({
        ...r,
        L: r.W,
        W: r.L,
        p: computePendingFlag(r.W, r.L),
      }))
    );
    onToast("تم عكس الطول والعرض لجميع النتائج ⇄");
  };

  const handleReparseRaw = () => {
    const parsed = parseOcrMeasurements(rawText, pairOrder);
    setRows(parsed.rows);
    if (parsed.rows.length) {
      setErrorMsg("");
      onToast(`تم تحديث ${parsed.rows.length} شباك من النص ✓`);
    } else {
      setErrorMsg("لم يتم العثور على قياسات في النص. اكتب كل سطر مثل: 150 × 120 أو الطول 150 العرض 120");
    }
  };

  const updateRow = (id: string, patch: Partial<OcrParsedRow>) => {
    setRows((prev) =>
      prev.map((r) => {
        if (r.id !== id) return r;
        const next = { ...r, ...patch };
        return { ...next, p: computePendingFlag(next.L, next.W) };
      })
    );
  };

  const removeRow = (id: string) => {
    setRows((prev) => prev.filter((r) => r.id !== id));
  };

  const addManualRow = () => {
    setRows((prev) => [
      ...prev,
      {
        id: `ocr_m_${Date.now()}`,
        name: "",
        L: "",
        W: "",
        qty: 1,
        p: "B",
        selected: true,
        rawLine: "",
      },
    ]);
  };

  const selectedRows = rows.filter((r) => r.selected);

  const handleConfirm = (replace: boolean) => {
    if (!selectedRows.length) {
      onToast("اختر شباكاً واحداً على الأقل للإضافة");
      return;
    }
    const out: WindowRow[] = selectedRows.map((r) => {
      const lTrim = r.L.trim();
      const wTrim = r.W.trim();
      const pending = computePendingFlag(lTrim, wTrim);
      return {
        n: r.name.trim(),
        L: lTrim,
        W: wTrim,
        q: r.qty > 1 ? String(r.qty) : undefined,
        ...(pending ? { p: pending } : {}),
      };
    });
    onApplyRows(out, replace);
    onClose();
  };

  return (
    <div className="ov on" onClick={onClose}>
      <div
        className="dlg ocr-dlg"
        role="dialog"
        aria-label="قراءة القياسات من الكاميرا OCR"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="ocr-head">
          <div>
            <h3>📷 مسح القياسات بالكاميرا (OCR)</h3>
            <p className="ocr-sub">
              صوّر ورقة القياسات — يقرأ الطول والعرض والعدد تلقائياً (الوحدة الحالية: <b>{UN[unit]}</b>)
            </p>
          </div>
          <button type="button" className="btn sm" onClick={onClose} aria-label="إغلاق">
            ✕
          </button>
        </div>

        {/* أزرار التصوير واختيار الصورة */}
        <div className="ocr-capture-row">
          <button
            type="button"
            className="btn p"
            disabled={busy}
            onClick={() => void handleTakePhotoClick()}
          >
            📷 تصوير بالكاميرا
          </button>
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => galleryInputRef.current?.click()}
          >
            🖼️ صورة من المعرض
          </button>
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            style={{ display: "none" }}
            onChange={(e) => {
              handleFilePicked(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <input
            ref={galleryInputRef}
            type="file"
            accept="image/*"
            style={{ display: "none" }}
            onChange={(e) => {
              handleFilePicked(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </div>

        {/* خيارات سريعة */}
        <div className="ocr-opts">
          <label className="ocr-chk">
            <input
              type="checkbox"
              checked={enhance}
              onChange={(e) => setEnhance(e.target.checked)}
              disabled={busy}
            />
            <span>✨ تحسين وضوح الورق والخط</span>
          </label>
          <div className="ocr-order">
            <span>الترتيب الافتراضي:</span>
            <button
              type="button"
              className={`s4w-chip${pairOrder === "LW" ? " on" : ""}`}
              onClick={() => setPairOrder("LW")}
              disabled={busy}
            >
              طول × عرض
            </button>
            <button
              type="button"
              className={`s4w-chip${pairOrder === "WL" ? " on" : ""}`}
              onClick={() => setPairOrder("WL")}
              disabled={busy}
            >
              عرض × طول
            </button>
          </div>
        </div>

        {/* معاينة الصورة + شريط التقدم */}
        {imageUrl && (
          <div className="ocr-img-wrap">
            <img src={imageUrl} alt="معاينة ورقة القياسات" />
            {!busy && (
              <button
                type="button"
                className="btn sm"
                onClick={() => void processDataUrl(imageUrl)}
              >
                🔄 إعادة القراءة
              </button>
            )}
          </div>
        )}

        {busy && (
          <div className="ocr-prog">
            <div className="s4w-prog-txt">
              <span>{statusText || "جاري القراءة…"}</span>
              <b>{progress}%</b>
            </div>
            <div className="s4w-prog-track">
              <div className="s4w-prog-fill" style={{ width: `${progress}%` }} />
            </div>
          </div>
        )}

        {errorMsg && <div className="s4w-warn">{errorMsg}</div>}

        {/* جدول القياسات المستخرجة للتعديل والمراجعة قبل التعبئة */}
        {rows.length > 0 && (
          <div className="ocr-results">
            <div className="ocr-res-bar">
              <b>القياسات المقروءة ({selectedRows.length} من {rows.length})</b>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                <button type="button" className="s4w-mini-btn" onClick={handleSwapAllLW}>
                  ⇄ عكس الطول والعرض
                </button>
                <button type="button" className="s4w-mini-btn" onClick={addManualRow}>
                  ＋ سطر
                </button>
              </div>
            </div>

            <div className="ocr-table-wrap">
              <table className="ocr-tbl">
                <thead>
                  <tr>
                    <th>✓</th>
                    <th>الاسم</th>
                    <th>الطول</th>
                    <th>العرض</th>
                    <th>العدد</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} className={r.selected ? "" : "ocr-off"}>
                      <td>
                        <input
                          type="checkbox"
                          className="s4w-chk"
                          checked={r.selected}
                          onChange={(e) => updateRow(r.id, { selected: e.target.checked })}
                        />
                      </td>
                      <td>
                        <input
                          type="text"
                          className="ocr-in"
                          placeholder="اسم الشباك"
                          value={r.name}
                          onChange={(e) => updateRow(r.id, { name: e.target.value })}
                        />
                      </td>
                      <td>
                        <input
                          type="text"
                          inputMode="decimal"
                          className="ocr-in ocr-num"
                          placeholder="غير جاهز"
                          value={r.L}
                          onChange={(e) => updateRow(r.id, { L: e.target.value })}
                        />
                      </td>
                      <td>
                        <input
                          type="text"
                          inputMode="decimal"
                          className="ocr-in ocr-num"
                          placeholder="غير جاهز"
                          value={r.W}
                          onChange={(e) => updateRow(r.id, { W: e.target.value })}
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          min={1}
                          max={99}
                          className="ocr-in ocr-qty"
                          value={r.qty}
                          onChange={(e) =>
                            updateRow(r.id, {
                              qty: Math.max(1, parseInt(e.target.value || "1", 10) || 1),
                            })
                          }
                        />
                      </td>
                      <td>
                        <button
                          type="button"
                          className="ocr-del"
                          aria-label="حذف"
                          onClick={() => removeRow(r.id)}
                        >
                          ✕
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* النص الخام المقروء من الصورة للتعديل اليدوي إن لزم */}
        {rawText && (
          <details className="ocr-raw">
            <summary>📝 النص المقروء من الصورة (يمكنك تعديله وإعادة الاستخراج)</summary>
            <textarea
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              rows={4}
            />
            <button type="button" className="btn sm" onClick={handleReparseRaw}>
              🔄 إعادة استخراج القياسات من النص
            </button>
          </details>
        )}

        {/* أزرار التعبئة النهائية */}
        <div className="ocr-foot">
          <button
            type="button"
            className="btn p"
            disabled={busy || selectedRows.length === 0}
            onClick={() => handleConfirm(false)}
          >
            ➕ إضافة للقياسات ({selectedRows.length})
          </button>
          <button
            type="button"
            className="btn w"
            disabled={busy || selectedRows.length === 0}
            onClick={() => handleConfirm(true)}
          >
            🔄 استبدال القياسات
          </button>
        </div>
      </div>
    </div>
  );
}
