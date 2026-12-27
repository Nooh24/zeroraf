// Controller-friendly focus navigation for dialogs and forms.
//
// Every element with a `data-nav` attribute inside the container becomes a
// focus stop. Up/Down walk the stops in DOM order, Left/Right adjust ranges and
// selects (or move between stops that share a `data-nav-row`), A activates
// (and opens the list of a select), B calls onBack. Text fields open the on-screen keyboard when a gamepad is used.

import { RefObject, useCallback, useEffect, useRef } from "react";
import type { Action } from "../types";
import { openSelect } from "../components/SelectList";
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

    // From a stop in a row (button rows, the PIN pad): up / down go to the
    // nearest stop above / below on screen, not the next one in order.
    const vertical = (d: 1 | -1) => {
      if (!cur || i < 0 || !cur.dataset.navRow) return move(d);
      const c = cur.getBoundingClientRect();
      const cy = c.top + c.height / 2, cx = c.left + c.width / 2;
      const cand = list
        .filter((el) => el !== cur)
        .map((el) => { const r = el.getBoundingClientRect(); return { el, dy: (r.top + r.height / 2 - cy) * d, dx: Math.abs(r.left + r.width / 2 - cx) }; })
        // The same row again only where it goes on to another line.
        .filter((o) => o.dy > (o.el.dataset.navRow === cur.dataset.navRow ? c.height * 0.6 : 4));
      if (!cand.length) return; // edge of the screen: stay put, never step sideways
      const nearest = Math.min(...cand.map((o) => o.dy));
      const band = cand.filter((o) => o.dy - nearest < 12).sort((p, q) => p.dx - q.dx);
      focusAt(band[0].el);
    };

    switch (a) {
      case "up": return vertical(-1);
      case "down": return vertical(1);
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
        // Stops on the same row: to the nearest one on that side of the
        // screen (whatever the reading direction of the row).
        const row = cur?.dataset.navRow;
        if (row && cur) {
          const r0 = cur.getBoundingClientRect(), y0 = r0.top + r0.height / 2;
          const sameLine = (el: HTMLElement) => { const r = el.getBoundingClientRect(); return Math.abs(r.top + r.height / 2 - y0) <= r0.height * 0.6; };
          const x = (el: HTMLElement) => { const r = el.getBoundingClientRect(); return r.left + r.width / 2; };
          const cx = x(cur);
          const next = list
            .filter((el) => el !== cur && el.dataset.navRow === row && sameLine(el) && (x(el) - cx) * dir > 2)
            .sort((p, q) => Math.abs(x(p) - cx) - Math.abs(x(q) - cx))[0];
          if (next) focusAt(next);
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
          openSelect(cur);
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
