// "Who's playing?": pick, add, rename or delete profiles. Each profile keeps
// its own play time, favourites, play status and ratings.

import { tr } from "../lib/i18n";
import { useEffect, useState } from "react";
import type { Profile, Profiles } from "../types";
import { api, fileUrl, type AvatarCrop as AvatarCropRect } from "../api";
import { AvatarCrop } from "./AvatarCrop";
import { Dialog, Field } from "./Dialog";
import { Avatar } from "./Avatar";
import { IMAGE_FILTER, pickFile } from "../lib/files";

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
      const saved = await api.saveProfile(edit);
      if (pendingPic) await api.setProfileAvatar(saved.id, pendingPic.path, pendingPic.crop);
      setPendingPic(undefined);
      setEdit(null);
      load();
    } catch (e) { toast(String(e), true); }
  };

  // Picture: chosen from a file, then its borders adjusted in the crop
  // screen. Saved right away for an existing profile, after "save" for a new one.
  const [pendingPic, setPendingPic] = useState<{ path: string; crop?: AvatarCropRect } | undefined>(undefined);
  const [cropping, setCropping] = useState<string | null>(null); // picture path being cropped
  const choosePicture = async () => {
    if (!edit) return;
    const r = await pickFile([IMAGE_FILTER]);
    let path: string | null = null;
    if (typeof r === "string") path = r;
    else if (r) path = URL.createObjectURL(r); // browser preview only
    if (!path) return;
    try {
      // A copy inside ZERORAF's folder, so the crop screen can show it.
      setCropping((await api.savePicture("avatar-pick", path)) ?? path);
    } catch (e) { toast(String(e), true); }
  };
  const adjustPicture = async () => {
    if (!edit) return;
    const src = edit.id > 0 ? await api.avatarSource(edit.id).catch(() => null) : pendingPic?.path;
    if (src) setCropping(src);
  };
  const applyCrop = async (crop: AvatarCropRect) => {
    if (!edit || !cropping) return;
    const path = cropping;
    setCropping(null);
    if (edit.id > 0) {
      try { await api.setProfileAvatar(edit.id, path, crop); load(); setEdit({ ...edit, avatar: edit.avatar ?? path, avatarV: Date.now() }); }
      catch (e) { toast(String(e), true); }
    } else { setPendingPic({ path, crop }); setEdit({ ...edit, avatar: path, avatarV: Date.now() }); }
  };
  const removePicture = async () => {
    if (!edit) return;
    if (edit.id > 0) { try { await api.setProfileAvatar(edit.id, null); load(); } catch (e) { toast(String(e), true); } }
    setPendingPic(undefined);
    setEdit({ ...edit, avatar: null });
  };

  const remove = async (p: Profile) => {
    if (!confirm(tr(`حذف الملف الشخصي "${p.name}" وكل وقت لعبه؟`))) return;
    try { await api.deleteProfile(p.id); load(); } catch (e) { toast(String(e), true); }
  };

  return (
    <>
    <Dialog title={welcome ? "من يلعب؟" : "الملفات الشخصية"} onClose={onClose} wide>
      {edit ? (
        <div className="profile-edit">
          <Field label="الاسم">
            <input data-nav data-autofocus aria-label="اسم الملف الشخصي" value={edit.name} maxLength={20}
              onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
          </Field>
          <Field label="الصورة الشخصية">
            <div className="avatar-edit">
              <Avatar profile={edit} />
              <button data-nav data-nav-row="pic" className="btn" onClick={choosePicture}>📷 اختيار صورة</button>
              {edit.avatar && <button data-nav data-nav-row="pic" className="btn" onClick={adjustPicture}>✂ تعديل الحدود</button>}
              {edit.avatar && <button data-nav data-nav-row="pic" className="btn" onClick={removePicture}>إزالة الصورة</button>}
            </div>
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
                  <Avatar profile={p} fallback={i + 1} />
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
    {cropping && <AvatarCrop src={fileUrl(cropping, edit?.avatarV || 1) ?? cropping} onDone={applyCrop} onCancel={() => setCropping(null)} />}
    </>
  );
}
