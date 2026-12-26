// Suggestions and problem reports, written inside the app. Sending opens the
// developers' Telegram chat (or a GitHub issue) with the text already filled
// in: the app holds no account or secret key of its own, so nothing is sent
// behind the user's back and nobody can misuse a key taken from the app.

import { useState } from "react";
import { api } from "../api";
import { APP_VERSION } from "../lib/changelog";
import { Dialog } from "./Dialog";

const KINDS = [
  { id: "idea", label: "💡 اقتراح", en: "Suggestion" },
  { id: "bug", label: "🐞 مشكلة", en: "Problem" },
  { id: "thanks", label: "💙 شكر", en: "Thanks" },
] as const;

const TELEGRAM = "V3VNL";
const REPO = "Nooh24/zeroraf";
const MAX_LINK = 1900;

export function Feedback({ onClose, toast }: { onClose: () => void; toast: (m: string, e?: boolean) => void }) {
  const [kind, setKind] = useState<(typeof KINDS)[number]["id"]>("idea");
  const [text, setText] = useState("");
  const k = KINDS.find((x) => x.id === kind)!;
  const full = `${k.label} — ARCADE N&H ${APP_VERSION}\n\n${text.trim()}`;
  const empty = !text.trim();

  // The text is also copied: Windows refuses links over about 2000 characters
  // (some 300 Arabic letters), so a long message is pasted instead.
  const open = async (link: string, withText: string) => {
    const copied = await navigator.clipboard.writeText(full).then(() => true, () => false);
    const long = withText.length > MAX_LINK;
    if (long && !copied) return toast("الرسالة طويلة وتعذّر نسخها، اختصرها شوي", true);
    try {
      await api.openUrl(long ? link : withText);
      toast(long ? "الرسالة طويلة فنسخناها: الصقها هناك (Ctrl + V) واضغط إرسال" : "فُتحت الرسالة، اضغط إرسال هناك");
    } catch (e) { toast(String(e), true); }
  };
  const telegram = () => open(`https://t.me/${TELEGRAM}`, `https://t.me/${TELEGRAM}?text=${encodeURIComponent(full)}`);
  const issue = `https://github.com/${REPO}/issues/new?title=${encodeURIComponent(`${k.en}: ${[...text.trim().split("\n")[0]].slice(0, 70).join("")}`)}`;
  const github = () => open(issue, `${issue}&body=${encodeURIComponent(full)}`);
  const copy = () => navigator.clipboard.writeText(full).then(() => toast("نُسخ النص")).catch(() => toast("تعذّر النسخ", true));

  return (
    <Dialog title="اقتراحات وملاحظات" onClose={onClose} wide>
      <p className="muted">اكتب اقتراحك أو المشكلة اللي واجهتك، ثم اختر طريقة الإرسال. تنفتح المحادثة والنص جاهز فيها، وتضغط إرسال بنفسك.</p>
      <div className="feedback-kinds">
        {KINDS.map((x) => (
          <button key={x.id} data-nav className={`chip ${kind === x.id ? "on" : ""}`} onClick={() => setKind(x.id)}>{x.label}</button>
        ))}
      </div>
      <textarea data-nav className="feedback-text" rows={7} value={text} onChange={(e) => setText(e.target.value)}
        aria-label="الرسالة" placeholder={kind === "bug" ? "وش صار؟ وفي أي شاشة؟ وش كنت تتوقع يصير؟" : "اكتب هنا…"} />
      <div className="feedback-send">
        <button data-nav className="btn primary" disabled={empty} onClick={telegram}>✈ إرسال عبر تيليجرام <span dir="ltr">@{TELEGRAM}</span></button>
        <button data-nav className="btn" disabled={empty} onClick={github}>إرسال عبر GitHub</button>
        <button data-nav className="btn" disabled={empty} onClick={copy}>نسخ النص</button>
      </div>
      <p className="muted small">إرسال GitHub يحتاج حساب GitHub. الرسالة فيها رقم الإصدار فقط، بدون أي بيانات من جهازك.</p>
    </Dialog>
  );
}
