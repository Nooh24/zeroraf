// "What's new": the changes since the version last shown, after an update.

import { Dialog } from "./Dialog";
import { getLang } from "../lib/i18n";
import type { Release } from "../lib/changelog";

export function WhatsNew({ releases, onClose }: { releases: Release[]; onClose: () => void }) {
  const lang = getLang();
  return (
    <Dialog title="ما الجديد في ARCADE N&H" onClose={onClose} wide className="whats-new">
      <div data-no-tr dir={lang === "en" ? "ltr" : "rtl"}>
        {releases.map((r) => (
          <section key={r.version} className="whats-new-version">
            <h3 dir="ltr">{r.version}</h3>
            <ul>{r[lang].map((t, i) => <li key={i}>{t}</li>)}</ul>
          </section>
        ))}
      </div>
      <div className="btn-row">
        <button data-nav data-autofocus className="btn primary" onClick={onClose}>تمام</button>
      </div>
    </Dialog>
  );
}
