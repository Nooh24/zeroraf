// Search overlay. The shelf filters live while typing; controller users get
// the on-screen keyboard immediately.

import { useEffect, useRef } from "react";
import { useActions, usePadStyle } from "../input/input";
import { openKeyboard } from "./OnScreenKeyboard";
import { ButtonGlyph } from "./ButtonGlyph";

interface Props {
  query: string;
  results: number;
  onChange: (q: string) => void;
  onClose: (keep: boolean) => void;
}

export function SearchBar({ query, results, onChange, onClose }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const style = usePadStyle();

  useEffect(() => {
    if (style === "keyboard") input.current?.focus();
    else openKeyboard(query, "ابحث عن لعبة", onChange, () => {});
    // only on open
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useActions((a) => {
    if (a === "a") onClose(true);
    else if (a === "b") onClose(false);
    else if (a === "x" || a === "select") openKeyboard(query, "ابحث عن لعبة", onChange);
    else return false; // let arrows reach the shelf so results can be browsed
  });

  return (
    <div className="searchbar" dir="rtl">
      <span className="search-icon">🔍</span>
      <input
        ref={input}
        value={query}
        placeholder="ابحث عن لعبة…"
        aria-label="ابحث عن لعبة"
        onChange={(e) => onChange(e.target.value)}
      />
      <span className="search-count">{results} نتيجة</span>
      <span className="search-hints"><ButtonGlyph b="a" /> تم <ButtonGlyph b="b" /> مسح</span>
    </div>
  );
}
