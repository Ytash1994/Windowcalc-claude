import React from "react";
import { WELCOME_KEY } from "../engine/calc";
import type { StepNum } from "../types";
import type { ConfirmConfig } from "../utils/storage";

interface AppDialogsProps {
  welOpen: boolean;
  onCloseWelcome: () => void;
  confirmDlg: ConfirmConfig | null;
  onCloseConfirm: () => void;
  exitPromptOpen: boolean;
  currentStep: StepNum;
  onCloseExitStay: () => void;
  onConfirmExit: () => void;
}

export default function AppDialogs({
  welOpen,
  onCloseWelcome,
  confirmDlg,
  onCloseConfirm,
  exitPromptOpen,
  currentStep,
  onCloseExitStay,
  onConfirmExit,
}: AppDialogsProps) {
  const dismissWelcome = () => {
    onCloseWelcome();
    try {
      localStorage.setItem(WELCOME_KEY, "1");
    } catch {
      // ignore
    }
  };

  return (
    <>
      {/* نافذة الترحيب والمساعدة */}
      {welOpen && (
        <div id="wel" onClick={dismissWelcome}>
          <div className="wbox" onClick={(e) => e.stopPropagation()}>
            <h2>👋 أهلاً بك</h2>
            <p className="wl">احسب كل مقاسات الشباك أو الواجهة من الطول والعرض فقط، في ثلاث خطوات:</p>
            <ol>
              <li>
                <b>اختر النوع</b> (مثل شباك 3 مجاري نظامي أو شباك 2.5 نظامي).
              </li>
              <li>
                <b>اكتب الطول والعرض</b> لكل شباك، واختر الوحدة (م / سم / مم). الطول = الارتفاع، والعرض = من جنب لجنب.
              </li>
              <li>
                <b>النتائج</b> تظهر جاهزة: انسخ أي رقم بالضغط عليه، أو احفظها PDF نصي خفيف أو Excel.
              </li>
            </ol>
            <p className="wn">
              💡 من «تخصيص» تقدر تخفي أو تُظهر خانات <b>المساحة</b> أو تضيف زيادة أو نقصاناً، ومن «متقدمة» تغيّر العلاقات وتضيف خانة جديدة.
            </p>
            <button type="button" className="btn p" onClick={dismissWelcome}>
              ابدأ ✓
            </button>
            <p className="wh">تجد هذا الشرح دائماً من زر «؟» أعلى الصفحة.</p>
          </div>
        </div>
      )}

      {/* نافذة تأكيد عام (بديل مخصص لـ confirm) */}
      {confirmDlg && (
        <div className="pop-modal" onClick={onCloseConfirm}>
          <div className="wbox" onClick={(e) => e.stopPropagation()}>
            <h2>{confirmDlg.title}</h2>
            <p className="wl" style={{ marginTop: 6 }}>
              {confirmDlg.message}
            </p>
            <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
              <button
                type="button"
                className="btn sm"
                style={{ flex: 1 }}
                onClick={onCloseConfirm}
              >
                {confirmDlg.cancelLabel || "تراجع"}
              </button>
              <button
                type="button"
                className={`btn sm ${confirmDlg.danger ? "r" : "p"}`}
                style={{ flex: 1 }}
                onClick={() => {
                  const fn = confirmDlg.onConfirm;
                  onCloseConfirm();
                  fn();
                }}
              >
                {confirmDlg.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* نافذة تحذير الخروج عند الضغط على زر الرجوع في الشاشة الأولى */}
      {exitPromptOpen && (
        <div
          className="pop-modal"
          onClick={() => {
            onCloseExitStay();
            window.history.pushState({ step: currentStep }, "");
          }}
        >
          <div className="wbox" onClick={(e) => e.stopPropagation()}>
            <h2>⚠️ هل تريد الخروج؟</h2>
            <p className="wl" style={{ marginTop: 6 }}>
              بياناتك وقياساتك محفوظة تلقائياً على جهازك. هل تريد الخروج من التطبيق؟
            </p>
            <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
              <button
                type="button"
                className="btn sm p"
                style={{ flex: 1 }}
                onClick={() => {
                  onCloseExitStay();
                  window.history.pushState({ step: currentStep }, "");
                }}
              >
                البقاء في التطبيق
              </button>
              <button
                type="button"
                className="btn sm r"
                style={{ flex: 1 }}
                onClick={onConfirmExit}
              >
                خروج
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
