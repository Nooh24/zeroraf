// "Who's playing?": pick, add, rename or delete profiles. Each profile keeps
// its own play time, favourites, play status and ratings.

import { useEffect, useState } from "react";
import type { Profile, Profiles } from "../types";
import { api } from "../api";
import { Dialog, Field } from "./Dialog";

const COLORS = ["#5ab0ff", "#ff6b7a", "#4fd18b", "#f2b84b", "#b48cff", "#ff9e4a", "#3fd6d0", "#e86fd0"];

interface Props {
  onClose: () => void;
  /** Called after the active profile changed (the library must reload). */
  onSwitched: (p: Profile) => void;
  toast: (msg: string, error?: boolean) => void;
  welcome?: boolean;
}

export function ProfilePicker({ onClose, onSwitched, toast, welcome }: Props) {
  const [data, setData] = useState<Profiles | null>(null);
  const [edit, setEdit] = useState<Profile | null>(null);

  const load = () => api.listProfiles().then(setData).catch((e) => toast(String(e), true));
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const choose = async (p: Profile) => {
    try {
      if (data && p.id !== data.active) await api.switchProfile(p.id);
      onSwitched(p);
      onClose();
    } catch (e) { toast(String(e), true); }
  };

  const save = async () => {
    if (!edit) return;
    try {
      await api.saveProfile(edit);
      setEdit(null);
      load();
    } catch (e) { toast(String(e), true); }
  };

  const remove = async (p: Profile) => {
    if (!confirm(`حذف الملف الشخصي "${p.name}" وكل وقت لعبه؟`)) return;
    try { await api.deleteProfile(p.id); load(); } catch (e) { toast(String(e), true); }
  };

  return (
    <Dialog title={welcome ? "من يلعب؟" : "الملفات الشخصية"} onClose={onClose} wide>
      {edit ? (
        <div className="profile-edit">
          <Field label="الاسم">
            <input data-nav data-autofocus aria-label="اسم الملف الشخصي" value={edit.name} maxLength={20}
              onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
          </Field>
          <Field label="اللون">
            <div className="color-row" dir="ltr">
              {COLORS.map((c) => (
                <button key={c} data-nav data-nav-row="pc" className={`color-dot ${edit.color === c ? "on" : ""}`}
                  style={{ background: c }} aria-label={c} onClick={() => setEdit({ ...edit, color: c })} />
              ))}
            </div>
          </Field>
          <div className="btn-row">
            <button data-nav data-nav-row="pe" className="btn primary" onClick={save}>حفظ</button>
            <button data-nav data-nav-row="pe" className="btn" onClick={() => setEdit(null)}>إلغاء</button>
          </div>
        </div>
      ) : (
        <>
          <div className="profiles" dir="ltr">
            {data?.profiles.map((p, i) => (
              <div key={p.id} className={`profile ${p.id === data.active ? "active" : ""}`}>
                <button data-nav data-nav-row="p" data-autofocus={(p.id === data.active) || undefined} className="avatar-btn"
                  onClick={() => choose(p)} aria-label={p.name}>
                  <span className="avatar" style={{ background: p.color }}>{p.name.trim().charAt(0) || i + 1}</span>
                  <span className="profile-name" dir="auto">{p.name}</span>
                  {p.id === data.active && <small>الحالي</small>}
                </button>
                <div className="profile-tools">
                  <button data-nav data-nav-row={`pt${i}`} className="btn small" onClick={() => setEdit({ ...p })}>تعديل</button>
                  {p.id !== data.active && <button data-nav data-nav-row={`pt${i}`} className="btn small danger" onClick={() => remove(p)}>حذف</button>}
                </div>
              </div>
            ))}
            <div className="profile">
              <button data-nav data-nav-row="p" className="avatar-btn"
                onClick={() => setEdit({ id: 0, name: "", color: COLORS[(data?.profiles.length ?? 0) % COLORS.length] })}>
                <span className="avatar add">＋</span>
                <span className="profile-name">ملف جديد</span>
              </button>
            </div>
          </div>
          <p className="muted">لكل ملف شخصي وقت لعبه ومفضلاته وحالة ألعابه وتقييماته. المكتبة والأغلفة مشتركة بين الجميع.</p>
        </>
      )}
    </Dialog>
  );
}
