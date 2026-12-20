"use client";

import { InputHTMLAttributes, useEffect, useId, useRef, useState } from "react";

import { Input } from "@/components/ui";
import { useI18n } from "@/features/i18n/i18n-context";
import { localizedSystemText } from "@/lib/i18n";

interface PasswordInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "type"> {
  label: string;
  hint?: string;
}

interface Selection {
  start: number | null;
  end: number | null;
  focused: boolean;
}

/**
 * Password field with a persistent show/hide toggle. The toggle stays mounted
 * in both states, and switching the input type keeps the value, focus and caret
 * selection intact. The toggle is a sibling of the label, so the input keeps a
 * clean accessible name.
 */
export function PasswordInput({ label, hint, ...props }: PasswordInputProps) {
  const { locale, t } = useI18n();
  const inputId = useId();
  const hintId = `${inputId}-hint`;
  const wrapperRef = useRef<HTMLSpanElement>(null);
  const selectionRef = useRef<Selection | null>(null);
  const [visible, setVisible] = useState(false);
  const toggleLabel = visible ? t("Hide password") : t("Show password");

  function toggle() {
    const input = wrapperRef.current?.querySelector("input");
    selectionRef.current = input
      ? {
          start: input.selectionStart,
          end: input.selectionEnd,
          focused: document.activeElement === input,
        }
      : null;
    setVisible((current) => !current);
  }

  useEffect(() => {
    const input = wrapperRef.current?.querySelector("input");
    const selection = selectionRef.current;
    selectionRef.current = null;
    if (!input || !selection?.focused) return;
    input.focus();
    if (selection.start !== null && selection.end !== null) {
      input.setSelectionRange(selection.start, selection.end);
    }
  }, [visible]);

  return (
    <div className="field password-field">
      <label className="field-label" htmlFor={inputId}>
        {localizedSystemText(locale, label)}
      </label>
      <span className="password-input" ref={wrapperRef}>
        <Input
          {...props}
          id={inputId}
          aria-describedby={hint ? hintId : props["aria-describedby"]}
          type={visible ? "text" : "password"}
        />
        <button
          type="button"
          className="password-toggle"
          aria-label={toggleLabel}
          aria-pressed={visible}
          onClick={toggle}
          onMouseDown={(event) => event.preventDefault()}
        >
          {visible ? <EyeOffIcon /> : <EyeIcon />}
        </button>
      </span>
      {hint ? (
        <span className="field-hint" id={hintId}>
          {localizedSystemText(locale, hint)}
        </span>
      ) : null}
    </div>
  );
}

function EyeIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function EyeOffIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
      <line x1="1" y1="1" x2="23" y2="23" />
    </svg>
  );
}
