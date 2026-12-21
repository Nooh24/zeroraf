// Shared modal shell with controller focus navigation.

import { ReactNode, useRef } from "react";
import { useFocusNav, FocusNavOptions } from "../input/focusNav";
import { usePadStyle } from "../input/input";
import { editWithKeyboard } from "./OnScreenKeyboard";
import { ButtonGlyph } from "./ButtonGlyph";

interface Props extends FocusNavOptions {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
  footer?: ReactNode;
  className?: string;
}

export function Dialog({ title, onClose, children, wide, footer, className, onAction, onEditText }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const style = usePadStyle();
  useFocusNav(ref, true, {
    onBack: onClose,
    onAction,
    // Keyboard users type directly; controller users get the on-screen keyboard.
    onEditText: onEditText ?? ((el) => { if (style !== "keyboard") editWithKeyboard(el); else el.focus(); }),
  });
  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`dialog ${wide ? "wide" : ""} ${className ?? ""}`} ref={ref} dir="rtl" role="dialog" aria-label={title}>
        <div className="dialog-head">
          <h2>{title}</h2>
          <button className="dialog-close" onClick={onClose} tabIndex={-1}><ButtonGlyph b="b" /> رجوع</button>
        </div>
        <div className="dialog-body">{children}</div>
        {footer && <div className="dialog-foot">{footer}</div>}
      </div>
    </div>
  );
}

/** Labelled form row. */
export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <span className="field-control">{children}</span>
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

/** Toggle switch implemented on a checkbox so it works with focus navigation. */
export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="toggle-row">
      <span>{label}</span>
      <input type="checkbox" className="toggle" data-nav checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}
