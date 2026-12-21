// Review screen for the unofficial / indie folder scan: the user confirms
// which detected games to add and which exe to use for each.

import { useEffect, useState } from "react";
import type { IndieCandidate } from "../types";
import { api } from "../api";
import { Dialog } from "./Dialog";
import { formatBytes } from "../lib/color";
import { gamesCount } from "../lib/library";

interface Props {
  hasFolders: boolean;
  onClose: () => void;
  onAdded: () => void;
  onOpenSettings: () => void;
  toast: (msg: string, error?: boolean) => void;
}

interface Row extends IndieCandidate { selected: boolean; exe: string; name: string }

export function IndieReview({ hasFolders, onClose, onAdded, onOpenSettings, toast }: Props) {
  const [rows, setRows] = useState<Row[] | null>(null);

  useEffect(() => {
    if (!hasFolders) return;
    api.scanIndieFolders()
      .then((c) => setRows(c.map((x) => ({ ...x, selected: !x.alreadyAdded, exe: x.suggested, name: x.title }))))
      .catch((e) => { toast(`فشل الفحص: ${e}`, true); setRows([]); });
  }, [hasFolders]); // eslint-disable-line react-hooks/exhaustive-deps

  const update = (i: number, patch: Partial<Row>) => setRows((r) => r!.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  const add = async () => {
    const items = (rows ?? []).filter((r) => r.selected && !r.alreadyAdded)
      .map((r) => ({ title: r.name, exe: r.exe, folder: r.folder, hasMods: r.hasMods }));
    if (!items.length) return onClose();
    const n = await api.addIndieGames(items);
    toast(`أُضيفت ${gamesCount(n)}`);
    onAdded();
    onClose();
  };

  if (!hasFolders) {
    return (
      <Dialog title="الألعاب المستقلة وغير الرسمية" onClose={onClose}>
        <p>لم تُضف أي مجلدات بعد. من القائمة اختر "إضافة مجلد ألعاب"، أو اسحب المجلد وأفلته على الرف.</p>
        <button data-nav data-autofocus className="btn primary" onClick={onOpenSettings}>فتح الإعدادات</button>
      </Dialog>
    );
  }

  return (
    <Dialog title="الألعاب المكتشفة في المجلدات" onClose={onClose} wide
      footer={<div className="btn-row">
        <button data-nav data-nav-row="f" className="btn primary" onClick={add} disabled={!rows}>إضافة المحدد</button>
        <button data-nav data-nav-row="f" className="btn" onClick={onClose}>إلغاء</button>
      </div>}>
      {!rows ? <div className="spinner" /> : rows.length === 0 ? <p>لم يُعثر على ألعاب جديدة.</p> : (
        <div className="indie-list">
          {rows.map((r, i) => (
            <div key={r.folder} className={`indie-row ${r.alreadyAdded ? "dim" : ""}`}>
              <input type="checkbox" data-nav checked={r.selected} disabled={r.alreadyAdded} onChange={(e) => update(i, { selected: e.target.checked })} />
              <input data-nav aria-label="اسم اللعبة" className="indie-name" value={r.name} onChange={(e) => update(i, { name: e.target.value })} />
              <select data-nav value={r.exe} onChange={(e) => update(i, { exe: e.target.value })} dir="ltr">
                {r.exes.map((x) => <option key={x.path} value={x.path}>{x.path.slice(r.folder.length + 1)} ({formatBytes(x.size)})</option>)}
              </select>
              {r.hasMods && <span className="badge">مودات</span>}
              {r.alreadyAdded && <span className="badge">مضافة</span>}
            </div>
          ))}
        </div>
      )}
    </Dialog>
  );
}
