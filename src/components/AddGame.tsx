// Manual add: any exe / lnk / url / bat file, a URI, or a custom command.

import { useState } from "react";
import type { Game } from "../types";
import { api, ManualGameInput } from "../api";
import { Dialog, Field } from "./Dialog";
import { PLATFORMS } from "../lib/platforms";
import { pickFile } from "../lib/files";

interface Props {
  onClose: () => void;
  onAdded: (g: Game) => void;
  toast: (msg: string, error?: boolean) => void;
  onAddFolder: () => void;
}

export function AddGame({ onClose, onAdded, toast, onAddFolder }: Props) {
  const [v, setV] = useState<ManualGameInput>({ title: "", platform: "pc", launchType: "exe", launchTarget: "", args: "", workDir: "" });
  const set = <K extends keyof ManualGameInput>(k: K, val: ManualGameInput[K]) => setV((x) => ({ ...x, [k]: val }));

  const browse = async () => {
    const r = await pickFile([{ name: "ألعاب واختصارات", extensions: ["exe", "lnk", "url", "bat", "cmd"] }]);
    if (typeof r !== "string") return;
    const name = r.split(/[\\/]/).pop()!.replace(/\.(exe|lnk|url|bat|cmd)$/i, "");
    const folder = r.split(/[\\/]/).slice(-2, -1)[0] ?? name;
    setV((x) => ({
      ...x,
      launchTarget: r,
      launchType: "exe",
      title: x.title || (/^(game|launcher|start|play)$/i.test(name) ? folder : name),
      workDir: x.workDir || r.replace(/[\\/][^\\/]+$/, ""),
    }));
  };

  const add = async () => {
    if (!v.title.trim() || !v.launchTarget.trim()) return toast("الاسم وملف التشغيل مطلوبان", true);
    try {
      const g = await api.addManualGame(v);
      onAdded(g);
      toast(`أُضيفت "${g.title}"`);
      onClose();
    } catch (e) { toast(`تعذّرت الإضافة: ${e}`, true); }
  };

  return (
    <Dialog title="إضافة لعبة" onClose={onClose}
      footer={<div className="btn-row">
        <button data-nav data-nav-row="f" className="btn primary" onClick={add}>إضافة</button>
        <button data-nav data-nav-row="f" className="btn" onClick={onClose}>إلغاء</button>
      </div>}>
      <button data-nav className="btn wide-btn" onClick={onAddFolder}>📁 عندك مجلد فيه ألعاب كثيرة؟ أضف المجلد كاملاً</button>
      <Field label="نوع التشغيل">
        <select data-nav data-autofocus value={v.launchType} onChange={(e) => set("launchType", e.target.value as ManualGameInput["launchType"])}>
          <option value="exe">ملف (exe / lnk / url / bat)</option>
          <option value="uri">رابط (مثل steam://…)</option>
          <option value="command">أمر مخصص</option>
        </select>
      </Field>
      <Field label={v.launchType === "command" ? "الأمر" : v.launchType === "uri" ? "الرابط" : "الملف"}>
        <div className="inline">
          <input data-nav dir="ltr" aria-label="ملف التشغيل" value={v.launchTarget} onChange={(e) => set("launchTarget", e.target.value)} />
          {v.launchType === "exe" && <button data-nav className="btn" onClick={browse}>استعراض…</button>}
        </div>
      </Field>
      <Field label="الاسم"><input data-nav aria-label="اسم اللعبة" value={v.title} onChange={(e) => set("title", e.target.value)} /></Field>
      <Field label="المنصة">
        <select data-nav value={v.platform} onChange={(e) => set("platform", e.target.value)}>
          {Object.entries(PLATFORMS).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}
        </select>
      </Field>
      <Field label="معاملات التشغيل"><input data-nav dir="ltr" aria-label="معاملات التشغيل" value={v.args} onChange={(e) => set("args", e.target.value)} /></Field>
      <Field label="مجلد العمل"><input data-nav dir="ltr" aria-label="مجلد العمل" value={v.workDir} onChange={(e) => set("workDir", e.target.value)} /></Field>
    </Dialog>
  );
}
