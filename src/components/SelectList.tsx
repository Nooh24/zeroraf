// The list of a <select>, drawn by the app: the browser's own list can't be
// driven with a controller. A opens it on the field, up / down walk through
// it, A picks and B leaves everything as it was. The mouse gets the same list.

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { IGNORED, useActions } from "../input/input";
import { ButtonGlyph } from "./ButtonGlyph";

let current: HTMLSelectElement | null = null;
const subs = new Set<() => void>();
function show(el: HTMLSelectElement | null) { current = el; subs.forEach((s) => s()); }

export function openSelect(el: HTMLSelectElement) {
  if (!el.disabled && el.options.length) show(el);
}

export function SelectList() {
  const el = useSyncExternalStore((l) => { subs.add(l); return () => subs.delete(l); }, () => current);
  useEffect(() => {
    const down = (e: MouseEvent) => {
      const s = e.target instanceof Element ? e.target.closest("select") : null;
      if (!s || e.button !== 0) return;
      e.preventDefault();
      s.focus({ preventScroll: true });
      openSelect(s);
    };
    document.addEventListener("mousedown", down, true);
    return () => document.removeEventListener("mousedown", down, true);
  }, []);
  return el ? <List el={el} /> : null;
}

const GAP = 6, EDGE = 14;

function List({ el }: { el: HTMLSelectElement }) {
  const [options] = useState(() => Array.from(el.options).map((o) => ({ text: o.text, off: o.disabled })));
  const [at, setAt] = useState(Math.max(0, el.selectedIndex));
  const [box] = useState(() => {
    const r = el.getBoundingClientRect();
    const width = Math.min(innerWidth - EDGE * 2, Math.max(r.width, 280));
    const left = Math.max(EDGE, Math.min(innerWidth - EDGE - width, r.left + (r.width - width) / 2));
    const below = innerHeight - r.bottom - GAP - EDGE, above = r.top - GAP - EDGE;
    // Under the field; over it when there is more room there.
    const up = below < Math.min(options.length * 48 + 60, 340) && above > below;
    return { width, left, maxHeight: Math.min(up ? above : below, innerHeight * 0.62), ...(up ? { bottom: innerHeight - r.top + GAP } : { top: r.bottom + GAP }) };
  });
  const list = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  useLayoutEffect(() => {
    list.current?.children[at]?.scrollIntoView({ block: first.current ? "center" : "nearest" });
    first.current = false;
  }, [at]);

  const close = () => { show(null); if (el.isConnected) el.focus({ preventScroll: true }); };
  const pick = (i: number) => {
    if (options[i]?.off) return;
    close();
    if (i === el.selectedIndex || !el.isConnected) return;
    el.selectedIndex = i;
    el.dispatchEvent(new Event("change", { bubbles: true }));
  };
  // The next one that can be picked, `d` away; stays put at the ends.
  const step = (d: number) => {
    const dir = Math.sign(d);
    let i = Math.max(0, Math.min(options.length - 1, at + d));
    while (options[i]?.off) i += dir;
    if (!options[i] || i === at) return IGNORED;
    setAt(i);
  };
  useActions((a) => {
    switch (a) {
      case "up": return step(-1);
      case "down": return step(1);
      case "lb": case "lt": return step(-8);
      case "rb": case "rt": return step(8);
      case "a": return pick(at);
      case "b": return close();
      default: return IGNORED;
    }
  });

  return (
    <div className="select-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) { e.preventDefault(); close(); } }}>
      <div className="select-pop" style={box} dir={getComputedStyle(el).direction}>
        <div className="select-list" role="listbox" ref={list} {...(el.closest("[data-no-tr]") ? { "data-no-tr": true } : {})}>
          {options.map((o, i) => (
            <div key={i} role="option" aria-selected={i === el.selectedIndex} className={`select-item ${i === at ? "focus" : ""} ${o.off ? "off" : ""}`}
              onMouseDown={(e) => e.preventDefault()} onMouseMove={() => !o.off && setAt(i)} onClick={() => pick(i)}>
              <span>{o.text}</span>{i === el.selectedIndex && <b>✓</b>}
            </div>
          ))}
        </div>
        <div className="select-hints"><span><ButtonGlyph b="a" /> <span>اختيار</span></span><span><ButtonGlyph b="b" /> <span>رجوع</span></span></div>
      </div>
    </div>
  );
}
