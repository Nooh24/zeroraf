// Settings -> Phone: turn the phone page on, the code to scan, the question
// "let this phone in?", and the phones that may come in. Everything here
// applies at once (it is not part of the settings the save button writes).

import { useCallback, useEffect, useRef, useState } from "react";
import { api, type PhoneInfo } from "../api";
import { dateLocale } from "../lib/i18n";
import { phoneOn } from "../lib/phone";
import { Field, Toggle } from "./Dialog";

export function PhonePage({ toast }: { toast: (msg: string, error?: boolean) => void }) {
  const [info, setInfo] = useState<PhoneInfo | null>(null);
  const [ip, setIp] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const allow = useRef<HTMLButtonElement>(null);

  const load = useCallback(() => api.phoneState(true, ip).then(setInfo).catch(() => {}), [ip]);
  // Asking keeps the code alive: it stops working once this page is closed.
  useEffect(() => {
    load();
    const t = setInterval(load, 1000);
    return () => clearInterval(t);
  }, [load]);

  const asking = info?.ask?.id;
  useEffect(() => { if (asking) { allow.current?.focus(); allow.current?.scrollIntoView({ block: "center" }); } }, [asking]);

  const turn = async (v: boolean) => {
    setBusy(true);
    try { await api.phoneSet(v); phoneOn(v); await load(); }
    catch (e) { toast(String(e), true); }
    setBusy(false);
  };
  const answer = async (yes: boolean) => {
    if (!info?.ask) return;
    await api.phoneAnswer(info.ask.id, yes);
    toast(yes ? "انضاف الجوال" : "انرفض الجوال");
    load();
  };

  if (!info) return null;
  return (
    <section className="phone-page">
      <Toggle label="التحكم من الجوال" checked={info.on} onChange={(v) => { if (!busy) turn(v); }} />
      <p className="muted">تختار اللعبة وتشغّلها من جوالك، وتتنقل وتكتب منه، وتتحكم بالصوت والإطفاء. يشتغل في شبكة البيت فقط، ولا يدخل إلا جوال وافقت عليه من هنا.</p>

      {info.ask && (
        <div className="phone-ask" role="alert">
          <p>جوال يبي يدخل: <b dir="auto" data-no-tr>{info.ask.name}</b></p>
          <div className="btn-row">
            <button ref={allow} data-nav data-nav-row="pa" className="btn primary" onClick={() => answer(true)}>سماح</button>
            <button data-nav data-nav-row="pa" className="btn" onClick={() => answer(false)}>رفض</button>
          </div>
        </div>
      )}

      {info.on && info.error === "port" && <p className="pin-wrong">تعذّر فتح منفذ للجوال. طفّه وشغّله من جديد.</p>}
      {info.on && info.error === "network" && <p className="pin-wrong">الجهاز غير متصل بشبكة البيت.</p>}
      {info.on && info.qr && !info.ask && (
        <div className="phone-code">
          <Qr size={info.qr.size} bits={info.qr.bits} />
          <div>
            <h3>اربط جوالك</h3>
            <ol>
              <li>خلّ الجوال على نفس شبكة الجهاز.</li>
              <li>صوّر الرمز بكاميرا الجوال وافتح الرابط.</li>
              <li>وافق عليه من هذي الصفحة. بعدها يدخل مباشرة.</li>
            </ol>
            <p className="muted" dir="ltr">{info.address}</p>
          </div>
        </div>
      )}
      {info.on && info.networks.length > 1 && (
        <Field label="الشبكة" hint="اختر الشبكة اللي عليها جوالك.">
          <select data-nav data-no-tr value={ip ?? info.networks[0].ip} onChange={(e) => setIp(e.target.value)}>
            {info.networks.map((n) => <option key={n.ip} value={n.ip}>{n.name} · {n.ip}</option>)}
          </select>
        </Field>
      )}
      {info.on && <p className="muted">إذا ما فتحت الصفحة في الجوال: لما يسألك ويندوز عن الشبكة اضغط «السماح». وإذا رفضت قبل، اسمح لـ ARCADE N&H من «السماح لتطبيق عبر جدار الحماية» في ويندوز. شبكة الضيوف غالباً ما تشتغل.</p>}

      {info.phones.length > 0 && <h3>الجوالات المسموحة</h3>}
      {info.phones.map((p) => (
        <div key={p.id} className="toggle-row">
          <span><b dir="auto" data-no-tr>{p.name}</b> <small className="muted">آخر دخول: <span data-no-tr>{new Date(p.seen * 1000).toLocaleDateString(dateLocale())}</span></small></span>
          <button data-nav className="btn" onClick={async () => { await api.phoneForget(p.id).catch((e) => toast(String(e), true)); load(); }}>إزالة</button>
        </div>
      ))}
    </section>
  );
}

function Qr({ size, bits }: { size: number; bits: string }) {
  let d = "";
  for (let i = 0; i < bits.length; i++) if (bits[i] === "1") d += `M${(i % size) + 4} ${Math.floor(i / size) + 4}h1v1h-1z`;
  const all = size + 8; // the white edge readers need
  return (
    <svg className="phone-qr" viewBox={`0 0 ${all} ${all}`} role="img" aria-label="رمز الربط" shapeRendering="crispEdges">
      <path fill="#fff" d={`M0 0h${all}v${all}H0z`} /><path fill="#000" d={d} />
    </svg>
  );
}
