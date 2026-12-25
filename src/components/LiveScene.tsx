// The logo scene behind the home pages, alive: people walk by, the neon and
// the screens flicker, the figures float. A silent 24 s loop whose end is the
// same picture as its start. The still picture shows first, and stays if the
// video cannot play.
//
// Only the page in view plays, and nothing plays while the app is not the
// window in front (a game, another program), so it costs nothing then.

import { useEffect, useRef, useState } from "react";
import still from "../assets/home-bg.webp";
import loop from "../assets/home-live.mp4";

// Read whole into memory once: jumping back to the start is then instant.
let file: Promise<string> | null = null;
function loopUrl(): Promise<string> {
  file ??= fetch(loop)
    .then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.blob(); })
    .then((b) => URL.createObjectURL(b.type ? b : new Blob([b], { type: "video/mp4" })))
    .catch((e) => { file = null; throw e; });
  return file;
}

export function LiveScene({ shown, live }: { shown: boolean; live: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  // The second page's copy is only made once that page has been opened.
  useEffect(() => {
    if (!live) { setSrc(null); setReady(false); return; }
    if (!shown || src) return;
    let alive = true;
    loopUrl().then((u) => alive && setSrc(u)).catch(() => {});
    return () => { alive = false; };
  }, [live, shown, src]);

  useEffect(() => {
    if (!src) return;
    const sync = () => {
      const v = video.current;
      if (!v) return;
      if (shown && !document.hidden && document.hasFocus()) v.play().catch(() => {});
      else v.pause();
    };
    sync();
    document.addEventListener("visibilitychange", sync);
    window.addEventListener("blur", sync);
    window.addEventListener("focus", sync);
    return () => {
      document.removeEventListener("visibilitychange", sync);
      window.removeEventListener("blur", sync);
      window.removeEventListener("focus", sync);
    };
  }, [src, shown]);

  return (
    <i style={{ backgroundImage: `url("${still}")` }}>
      {src && (
        <video ref={video} className={ready ? "on" : ""} src={src} muted loop playsInline disablePictureInPicture
          onPlaying={() => setReady(true)} onError={() => setReady(false)} />
      )}
    </i>
  );
}
