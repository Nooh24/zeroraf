// Controller-friendly focus navigation for dialogs and forms.
//
// Every element with a `data-nav` attribute inside the container becomes a
// focus stop. Up/Down walk the stops in DOM order, Left/Right adjust ranges and
// selects (or move between stops that share a `data-nav-row`), A activates,
// B calls onBack. Text fields open the on-screen keyboard when a gamepad is used.

import { RefObject, useCallback, useEffect, useRef } from "react";
import type { Action } from "../types";
import { IGNORED, useActions } from "./input";

export interface FocusNavOptions {
  onBack?: () => void;
  /** Extra per-action handling; return true to consume the action. */
  onAction?: (a: Action) => boolean | void;
  /** Called when A is pressed on a text field (open on-screen keyboard). */
  onEditText?: (el: HTMLInputElement | HTMLTextAreaElement) => void;
}

function stops(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>("[data-nav]")).filter(
    (el) => !(el as HTMLButtonElement).disabled && el.offsetParent !== null,
  );
}

export function useFocusNav(ref: RefObject<HTMLElement>, active: boolean, opts: FocusNavOptions = {}) {
  const optsRef = useRef(opts);
  optsRef.current = opts;

  const focusAt = useCallback((el: HTMLElement | undefined) => {
    if (!el) return;
    el.focus({ preventScroll: true });
    el.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, []);

  // Focus the first stop when the dialog becomes active.
  useEffect(() => {
    if (!active || !ref.current) return;
    const t = setTimeout(() => {
      const root = ref.current;
      if (!root || root.contains(document.activeElement)) return;
      const first = root.querySelector<HTMLElement>("[data-autofocus]") ?? stops(root)[0];
      focusAt(first);
    }, 30);
    return () => clearTimeout(t);
  }, [active, ref, focusAt]);

  useActions((a) => {
    const root = ref.current;
    if (!root) return IGNORED;
    if (optsRef.current.onAction?.(a)) return;
    const list = stops(root);
    const cur = document.activeElement as HTMLElement | null;
    let i = cur ? list.indexOf(cur) : -1;

    const move = (d: number) => {
      if (i < 0) return focusAt(list[0]);
      i = Math.max(0, Math.min(list.length - 1, i + d));
      focusAt(list[i]);
    };

    switch (a) {
      case "up": return move(-1);
      case "down": return move(1);
      case "left":
      case "right": {
        const dir = a === "right" ? 1 : -1;
        if (cur instanceof HTMLInputElement && cur.type === "range") {
          const step = Number(cur.step || 1) * dir;
          const v = Math.min(Number(cur.max), Math.max(Number(cur.min), Number(cur.value) + step));
          setNativeValue(cur, String(v));
          return;
        }
        if (cur instanceof HTMLSelectElement) {
          const n = cur.options.length;
          if (n) {
            cur.selectedIndex = (cur.selectedIndex + dir + n) % n;
            cur.dispatchEvent(new Event("change", { bubbles: true }));
          }
          return;
        }
        // Stops on the same row move horizontally (RTL-aware: visual left/right).
        const row = cur?.dataset.navRow;
        if (row) {
          const same = list.filter((el) => el.dataset.navRow === row);
          const rtl = getComputedStyle(root).direction === "rtl";
          const j = same.indexOf(cur!) + (rtl ? -dir : dir);
          if (same[j]) focusAt(same[j]);
          return;
        }
        return move(dir);
      }
      case "a": {
        if (!cur || i < 0) return move(0);
        if (cur instanceof HTMLInputElement && cur.type === "checkbox") { cur.click(); return; }
        if ((cur instanceof HTMLInputElement && !["range", "color", "button"].includes(cur.type)) || cur instanceof HTMLTextAreaElement) {
          optsRef.current.onEditText?.(cur);
          return;
        }
        if (cur instanceof HTMLSelectElement) {
          const n = cur.options.length;
          if (n) { cur.selectedIndex = (cur.selectedIndex + 1) % n; cur.dispatchEvent(new Event("change", { bubbles: true })); }
          return;
        }
        cur.click();
        return;
      }
      case "b": optsRef.current.onBack?.(); return;
      default: return IGNORED;
    }
  }, active);
}

/** Set an input's value so React's onChange fires (works for controlled inputs). */
export function setNativeValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}
