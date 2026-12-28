// Controller test: what the pad sends, live, and the drift of its sticks in
// percent. While it is open the pad's buttons only light up here; holding one
// for a moment starts the measurement, vibrates or goes back.

import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { detectStyle, IGNORED, useActions } from "../input/input";
import { deadZone, driftTest, ROUNDS, verdict, type DriftTest, type RawPad, type StickResult } from "../lib/padtest";
import { testRumble } from "../lib/rumble";
import { play } from "../lib/sound";
import { Dialog } from "./Dialog";

const HOLD = 900;
const NAMES: [string, string, string][] = [ // button, Xbox, PlayStation
  ["a", "A", "✕"], ["b", "B", "○"], ["x", "X", "□"], ["y", "Y", "△"], ["lb", "LB", "L1"], ["rb", "RB", "R1"], ["l3", "LS", "L3"], ["r3", "RS", "R3"],
  ["up", "↑", "↑"], ["down", "↓", "↓"], ["left", "←", "←"], ["right", "→", "→"], ["select", "⧉", "CREATE"], ["start", "☰", "OPTIONS"],
];
const WORD = { great: "سليمة", normal: "طبيعية", light: "فيها درفت خفيف", strong: "فيها درفت قوي" };
const ADVICE = {
  great: "ما تحتاج شي.", normal: "الألعاب عادةً تتجاهل هالقدر.", light: "ممكن تحس فيه في بعض الألعاب.", strong: "تتحرك لحالها في أغلب الألعاب. تحتاج تنظيف أو تغيير العصا.",
};

/** Pads only the browser part sees (not Xbox-like, not PlayStation). */
function others(): RawPad[] {
  return [...(navigator.getGamepads?.() ?? [])].filter((p): p is Gamepad => !!p && p.connected).map((p) => ({
    id: `g${p.index}`, kind: detectStyle(p.id) === "playstation" ? "playstation" : "xbox", rough: true,
    sticks: [0, 1, 2, 3].map((i) => p.axes[i] ?? 0) as RawPad["sticks"],
    triggers: [p.buttons[6]?.value ?? 0, p.buttons[7]?.value ?? 0],
    buttons: ["a", "b", "x", "y", "lb", "rb", "", "", "select", "start", "l3", "r3", "up", "down", "left", "right"].filter((n, i) => n && p.buttons[i]?.pressed),
  }));
}

function Stick({ name, x, y, reach, result }: { name: string; x: number; y: number; reach: number; result?: StickResult }) {
  return (
    <div className="pt-stick">
      <b>{name}</b>
      <svg viewBox="-110 -110 220 220" aria-hidden>
        <circle r="100" className="rim" /><circle r="20" className="zone" /><circle r="10" className="zone" />
        <path d="M-100 0H100M0 -100V100" className="axis" />
        {result && <circle cx={result.x * 100} cy={result.y * 100} r="5" className="rest" />}
        <circle cx={x * 100} cy={y * 100} r="7" className="dot" />
      </svg>
      <span className="pt-live" data-no-tr dir="ltr">{(Math.hypot(x, y) * 100).toFixed(1)}%</span>
      <span className="muted">أبعد نقطة وصلتها: <span data-no-tr dir="ltr">{Math.min(100, Math.round(reach * 100))}%</span></span>
      {result && (
        <div className={`pt-result ${verdict(result.drift)}`}>
          <strong data-no-tr dir="ltr">{result.drift.toFixed(1)}%</strong>
          <span>{WORD[verdict(result.drift)]}</span>
          <small>{ADVICE[verdict(result.drift)]}</small>
          {result.shake > 3 && <small>وهي ثابتة تهتز بمقدار <span data-no-tr dir="ltr">{result.shake.toFixed(1)}%</span></small>}
          {result.drift >= 10 && <small>لو اللعبة فيها Dead Zone حطها: <span data-no-tr dir="ltr">{deadZone(result)}%</span></small>}
        </div>
      )}
    </div>
  );
}

export function PadTest({ onClose }: { onClose: () => void }) {
  const [pads, setPads] = useState<RawPad[] | null>(null);
  const [id, setId] = useState<string | null>(null);
  const [test, setTest] = useState<DriftTest | null>(null);
  const [tried, setTried] = useState<string[]>([]);
  const [reach, setReach] = useState([0, 0]);
  const run = useRef<ReturnType<typeof driftTest> | null>(null);
  const cur = useRef<string | null>(null);
  const live = useRef({ onClose });
  live.current = { onClose };

  const pick = (next: string | null) => { if (next === cur.current) return; cur.current = next; setId(next); setTried([]); setReach([0, 0]); run.current = null; setTest(null); };
  const measure = () => { if (!cur.current || (run.current && run.current.state.phase !== "done")) return; play("open"); run.current = driftTest(); setTest(run.current.state); };
  const act = useRef({ measure });
  act.current = { measure };
  const shake = (list: RawPad[] | null) => testRumble(list?.find((p) => p.id === cur.current)?.kind === "playstation" && !list?.find((p) => p.id === cur.current)?.rough);

  useEffect(() => {
    let alive = true, timer = 0;
    let held = "", since = 0, done = false;
    const tick = async () => {
      let list: RawPad[] = [];
      try { list = await api.padRaw(); } catch { /* shown as no pad */ }
      if (!alive) return;
      if (!list.length) list = others();
      // The pad whose button is pressed is the one tested, unless one is being measured.
      const busy = run.current && run.current.state.phase !== "done";
      if (!list.some((p) => p.id === cur.current)) pick(list[0]?.id ?? null);
      else if (!busy) { const p = list.find((p) => p.buttons.length); if (p && !list.find((q) => q.id === cur.current)!.buttons.length) pick(p.id); }
      const pad = list.find((p) => p.id === cur.current);
      setPads(list);
      if (pad && document.hasFocus()) {
        const now = performance.now();
        const was = run.current?.state.phase;
        if (run.current) { const s = run.current.step(now, pad); setTest(s); if (s.phase !== was) play(s.phase === "done" ? "select" : "move"); }
        setTried((t) => { const add = pad.buttons.filter((b) => !t.includes(b)); if (pad.triggers[0] > 0.95 && !t.includes("lt")) add.push("lt"); if (pad.triggers[1] > 0.95 && !t.includes("rt")) add.push("rt"); return add.length ? [...t, ...add] : t; });
        setReach((r) => { const n = [0, 1].map((i) => Math.max(r[i], Math.hypot(pad.sticks[i * 2], pad.sticks[i * 2 + 1]))); return n[0] > r[0] || n[1] > r[1] ? n : r; });
        const one = pad.buttons.length === 1 ? pad.buttons[0] : "";
        if (one !== held) { held = one; since = now; done = false; }
        else if (one && !done && now - since > HOLD) {
          done = true;
          if (one === "b") return live.current.onClose();
          if (one === "a") act.current.measure();
          if (one === "x") shake(list);
        }
      } else held = "";
      timer = window.setTimeout(tick, 16);
    };
    tick();
    // The keyboard still works as usual here.
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation(); e.preventDefault(); live.current.onClose();
    };
    window.addEventListener("keydown", key, true);
    return () => { alive = false; clearTimeout(timer); window.removeEventListener("keydown", key, true); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // The buttons are being tested: none of them does its usual job.
  useActions(() => IGNORED);

  const pad = pads?.find((p) => p.id === id);
  const ps = pad?.kind === "playstation";
  const busy = test && test.phase !== "done";
  return (
    <Dialog title="فحص يد التحكم" onClose={onClose} wide className="pad-test">
      {!pad ? <p>{pads ? "ما لقينا يد تحكم. وصّلها أو اضغط أي زر فيها." : "لحظة…"}</p> : <>
        {pads!.length > 1 && (
          <div className="chip-row">
            {pads!.map((p, i) => <button key={p.id} className={`chip ${p.id === id ? "on" : ""}`} onClick={() => pick(p.id)} data-no-tr>{p.kind === "playstation" ? "PlayStation" : "Xbox"} {i + 1}</button>)}
          </div>
        )}
        <div className={`pt-guide ${busy ? "on" : ""}`} aria-live="polite">
          {!test ? <span>نقيس بُعد كل عصا عن النص وهي متروكة، 3 مرات، ونعتمد أبعد نتيجة.</span>
            : test.phase === "move" ? <span>لف العصاتين لفة كاملة، وبعدها فكهم ولا تلمسهم.</span>
            : test.phase === "still" ? <span>لا تلمس اليد…</span>
            : <span>خلص القياس.</span>}
          {busy && <b data-no-tr dir="ltr">{test.round + 1} / {ROUNDS}</b>}
          {busy && <i style={{ width: `${((test.round + test.part) / ROUNDS) * 100}%` }} />}
        </div>
        <div className="pt-sticks" dir="ltr">
          <Stick name="العصا اليسار" x={pad.sticks[0]} y={pad.sticks[1]} reach={reach[0]} result={test?.results?.[0]} />
          <Stick name="العصا اليمين" x={pad.sticks[2]} y={pad.sticks[3]} reach={reach[1]} result={test?.results?.[1]} />
        </div>
        <div className="pt-buttons" dir="ltr" data-no-tr>
          {NAMES.map(([b, x, p]) => <span key={b} className={`${pad.buttons.includes(b) ? "down" : ""} ${tried.includes(b) ? "ok" : ""}`}>{ps ? p : x}</span>)}
          {(["lt", "rt"] as const).map((b, i) => <span key={b} className={`pull ${tried.includes(b) ? "ok" : ""}`}><i style={{ width: `${pad.triggers[i] * 100}%` }} /><em>{ps ? ["L2", "R2"][i] : ["LT", "RT"][i]} {Math.round(pad.triggers[i] * 100)}%</em></span>)}
        </div>
        {pad.rough && <p className="muted">هذي اليد تنقرأ عن طريق المتصفح، فالنسبة تقريبية.</p>}
        <div className="btn-row">
          <button className="btn primary" disabled={!!busy} onClick={measure}><b data-no-tr>{ps ? "✕" : "A"}</b> <span>{test?.phase === "done" ? "قياس من جديد" : "قياس الدرفت"}</span></button>
          <button className="btn" onClick={() => shake(pads)}><b data-no-tr>{ps ? "□" : "X"}</b> <span>تجربة الاهتزاز</span></button>
          <button className="btn" onClick={onClose}><b data-no-tr>{ps ? "○" : "B"}</b> <span>رجوع</span></button>
        </div>
        <p className="muted">من اليد: اضغط الزر مطوّلاً. وجرّب الأزرار واحداً واحداً، واللي يشتغل يصير أخضر.</p>
      </>}
    </Dialog>
  );
}
