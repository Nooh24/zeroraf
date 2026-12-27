// The programs performance mode closes before a game (Settings -> General).

import { useState } from "react";
import { api, type OpenApp } from "../api";
import type { BoostApp } from "../types";

export function BoostApps({ value, onChange, toast }: { value: BoostApp[]; onChange: (v: BoostApp[]) => void; toast: (msg: string, error?: boolean) => void }) {
  const [open, setOpen] = useState<OpenApp[] | null>(null);
  const list = open?.filter((a) => !value.some((v) => v.path.toLowerCase() === a.path.toLowerCase()));
  return (
    <div className="boost-apps">
      <p className="muted">البرنامج اللي يسألك عن حفظ شي ما ينقفل، وما تحتاجه اللعبة نفسها (مثل Steam لألعابه) يبقى شغال. ومن المتصفحات يدعم Chrome فقط.</p>
      {value.map((a) => (
        <div key={a.path} className="toggle-row">
          <span dir="auto" data-no-tr title={a.path}>{a.name}</span>
          <button data-nav className="btn" onClick={() => onChange(value.filter((x) => x.path !== a.path))}>إزالة</button>
        </div>
      ))}
      <button data-nav className="btn" aria-expanded={!!open} onClick={async () => {
        if (open) { setOpen(null); return; }
        try { setOpen(await api.openApps()); } catch (e) { toast(String(e), true); }
      }}>{open ? "إخفاء البرامج المفتوحة" : "＋ اختر من البرامج المفتوحة الآن"}</button>
      {list?.length === 0 && <p className="muted">افتح البرنامج اللي تبيه أول، ثم ارجع هنا.</p>}
      {list?.map((a) => (
        <div key={a.path} className="toggle-row">
          <span><span dir="auto" data-no-tr title={a.path}>{a.name}</span> <small className="muted" dir="ltr">{a.mb} MB</small></span>
          <button data-nav className="btn" aria-label={`إضافة ${a.name}`} onClick={() => onChange([...value, { name: a.name, path: a.path }])}>إضافة</button>
        </div>
      ))}
    </div>
  );
}
