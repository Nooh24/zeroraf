// PIN entry that works with a controller (number grid), the keyboard
// (digits, Backspace, Enter) or the mouse.

import { useEffect, useRef, useState } from "react";
import { Dialog } from "./Dialog";

interface Props {
  title: string;
  hint?: string;
  /** Resolve true when the PIN is accepted; false shows "wrong PIN". */
  onSubmit: (pin: string) => Promise<boolean>;
  onCancel: () => void;
  minLength?: number;
}

export function PinPad({ title, hint, onSubmit, onCancel, minLength = 4 }: Props) {
  const [pin, setPin] = useState("");
  const [wrong, setWrong] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (p = pin) => {
    if (p.length < minLength || busy) return;
    setBusy(true);
    const ok = await onSubmit(p).catch(() => false);
    setBusy(false);
    if (!ok) { setWrong(true); setPin(""); }
  };
  const latest = useRef({ pin, submit });
  latest.current = { pin, submit };
  const press = (d: string) => { setWrong(false); setPin((p) => (p.length < 8 ? p + d : p)); };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/^[0-9]$/.test(e.key)) { e.preventDefault(); e.stopPropagation(); press(e.key); }
      // Enter on the keyboard only confirms (the controller's A still presses
      // the focused key, as it does not come through here).
      else if (e.key === "Enter") {
        e.preventDefault(); e.stopPropagation();
        if (latest.current.pin.length >= minLength) latest.current.submit();
      }
      else if (e.key === "Backspace") { e.preventDefault(); e.stopPropagation(); setPin((p) => p.slice(0, -1)); }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Dialog title={title} onClose={onCancel} className="pin-dialog">
      {hint && <p className="muted">{hint}</p>}
      <div className={`pin-dots ${wrong ? "wrong" : ""}`} dir="ltr" aria-live="polite">
        {Array.from({ length: Math.max(minLength, pin.length) }, (_, i) => <i key={i} className={i < pin.length ? "on" : ""} />)}
      </div>
      {wrong && <p className="pin-wrong">رمز PIN غير صحيح</p>}
      <div className="pin-grid" dir="ltr">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d, i) => (
          <button key={d} data-nav data-nav-row={`pin${Math.floor(i / 3)}`} data-autofocus={d === "5" || undefined} className="btn pin-key" onClick={() => press(d)}>{d}</button>
        ))}
        <button data-nav data-nav-row="pin3" className="btn pin-key" aria-label="مسح" onClick={() => setPin((p) => p.slice(0, -1))}>⌫</button>
        <button data-nav data-nav-row="pin3" className="btn pin-key" onClick={() => press("0")}>0</button>
        <button data-nav data-nav-row="pin3" className="btn primary pin-key" aria-label="تأكيد" disabled={pin.length < minLength || busy} onClick={() => submit()}>✓</button>
      </div>
    </Dialog>
  );
}
