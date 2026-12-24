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
import { PinPad } from "./PinPad";
import { Toggle } from "./Dialog";

const COLORS = ["#5ab0ff", "#ff6b7a", "#4fd18b", "#f2b84b", "#b48cff", "#ff9e4a", "#3fd6d0", "#e86fd0"];

interface Props {
  onClose: () => void;
  /** Kids lock on: changing profiles' details needs a grown-up's PIN. */
  childLock: boolean;
  /** Called after the active profile changed (the library must reload). */
  onSwitched: (p: Profile) => void;
  toast: (msg: string, error?: boolean) => void;
  welcome?: boolean;
}

export function ProfilePicker({ onClose, onSwitched, toast, welcome, childLock }: Props) {
  const [data, setData] = useState<Profiles | null>(null);
  const [edit, setEdit] = useState<Profile | null>(null);
  // PIN typed to open the edit screen (sent again when saving).
  const [editPin, setEditPin] = useState("");
  const [pinAsk, setPinAsk] = useState<{ title: string; hint?: string; check: (pin: string) => Promise<boolean> } | null>(null);
  const askPin = (title: string, check: (pin: string) => Promise<boolean>, hint?: string) => setPinAsk({ title, hint, check });

  const load = () => api.listProfiles().then(setData).catch((e) => toast(String(e), true));
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const active = data?.profiles.find((p) => p.id === data.active);
  const parentHasPin = !!data?.profiles.some((p) => !p.kids && p.hasPin);
  // In a kids profile, adding, changing and deleting profiles needs a parent's PIN.
  const locked = (!!active?.kids || childLock) && parentHasPin;

  const choose = async (p: Profile) => {
    const go = async (pin?: string) => {
      await api.switchProfile(p.id, pin);
      onSwitched(p);
      onClose();
      return true;
    };
    if (data && p.id === data.active) { onSwitched(p); onClose(); return; }
    if (p.hasPin) {
      askPin(tr(`رمز PIN لـ ${p.name}`), async (pin) => { try { return await go(pin); } catch { return false; } });
      return;
    }
    try { await go(); } catch (e) { toast(String(e), true); }
  };

  /** Run `then` after the PIN this profile (or the kids lock) needs. */
  const withAccess = (p: Profile | null, then: (pin: string) => void) => {
    const needs = (p && p.hasPin) || locked;
    if (!needs) { then(""); return; }
    askPin(p && p.hasPin ? tr(`رمز PIN لـ ${p.name}`) : "رمز ولي الأمر", async (pin) => {
      // Under the kids lock only a grown-up's PIN opens anything.
      const ok = !locked && p && p.id > 0 ? await api.checkProfilePin(p.id, pin) : await api.checkParentPin(pin);
      if (ok) { setPinAsk(null); then(pin); }
      return ok;
    }, locked ? "التعديل يحتاج رمز ملف أحد الكبار." : undefined);
  };
  const openEdit = (p: Profile) => withAccess(p.id > 0 ? p : null, (pin) => { setEditPin(pin); setEdit({ ...p, pin: undefined }); });

  const save = async () => {
    if (!edit) return;
    try {
      const saved = await api.saveProfile(edit, editPin);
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

  const remove = (p: Profile) => withAccess(p, async (pin) => {
    if (!confirm(tr(`حذف الملف الشخصي "${p.name}" وكل وقت لعبه؟`))) return;
    try { await api.deleteProfile(p.id, pin); load(); } catch (e) { toast(String(e), true); }
  });
  // Setting a PIN: typed once, then again to confirm.
  const setNewPin = () => {
    if (!edit) return;
    askPin("رمز PIN جديد", async (first) => {
      setPinAsk(null);
      setTimeout(() => askPin("أعد كتابة الرمز للتأكيد", async (second) => {
        if (second !== first) return false;
        setPinAsk(null);
        setEdit((e) => (e ? { ...e, pin: first, hasPin: true } : e));
        return true;
      }), 0);
      return true;
    }, "من 4 إلى 8 أرقام. يُطلب عند الدخول على هذا الملف.");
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
          <Field label="رمز PIN">
            <div className="btn-row">
              <span className="muted">{edit.pin === "" ? "سيُزال الرمز" : edit.pin ? "رمز جديد ✓" : edit.hasPin ? "🔒 مقفل برمز" : "بدون رمز"}</span>
              <button data-nav data-nav-row="pin" className="btn" onClick={setNewPin}>{edit.hasPin || edit.pin ? "تغيير الرمز" : "🔒 إضافة رمز"}</button>
              {(edit.hasPin || edit.pin) && edit.pin !== "" && (
                <button data-nav data-nav-row="pin" className="btn" onClick={() => setEdit({ ...edit, pin: "", hasPin: false })}>إزالة الرمز</button>
              )}
            </div>
          </Field>
          <Toggle label="ملف أطفال: يخفي الألعاب المعلَّمة «للكبار فقط»، والإعدادات تحتاج رمز أحد الكبار" checked={!!edit.kids}
            onChange={(v) => setEdit({ ...edit, kids: v })} />
          {edit.kids && !parentHasPin && <p className="muted warn">ضع رمز PIN لملفك أنت، وإلا يقدر الطفل يدخل على ملفك أو يفتح الإعدادات.</p>}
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
                  <span className="profile-name" dir="auto">{p.hasPin && <span className="lock" aria-label="مقفل">🔒 </span>}{p.name}</span>
                  {p.kids && <small className="kids-tag">أطفال</small>}
                  {p.id === data.active && <small>الحالي</small>}
                </button>
                <div className="profile-tools">
                  <button data-nav data-nav-row={`pt${i}`} className="btn small" onClick={() => openEdit(p)}>تعديل</button>
                  {p.id !== data.active && <button data-nav data-nav-row={`pt${i}`} className="btn small danger" onClick={() => remove(p)}>حذف</button>}
                </div>
              </div>
            ))}
            <div className="profile">
              <button data-nav data-nav-row="p" className="avatar-btn"
                onClick={() => openEdit({ id: 0, name: "", color: COLORS[(data?.profiles.length ?? 0) % COLORS.length] })}>
                <span className="avatar add">＋</span>
                <span className="profile-name">ملف جديد</span>
              </button>
            </div>
          </div>
          <p className="muted">لكل ملف شخصي وقت لعبه ومفضلاته وحالة ألعابه وتقييماته. المكتبة والأغلفة مشتركة بين الجميع.</p>
        </>
      )}
    </Dialog>
    {pinAsk && <PinPad title={pinAsk.title} hint={pinAsk.hint} onSubmit={pinAsk.check} onCancel={() => setPinAsk(null)} />}
    {cropping && <AvatarCrop src={fileUrl(cropping, edit?.avatarV || 1) ?? cropping} onDone={applyCrop} onCancel={() => setCropping(null)} />}
    </>
  );
}
