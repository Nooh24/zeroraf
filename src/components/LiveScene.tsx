// The logo scene behind the home pages, alive: people walk by, the neon and
// the screens flicker, the figures float. A silent 24 s loop whose end is the
// same picture as its start. The still picture shows first, and stays if the
// video cannot play.
//
// Kept light: H.264 (every graphics card decodes it by itself) at 24 frames
// a second, without a sound track. Only the page in view holds a video, and it
// stops while a dialog covers it (its blur would be redrawn on every frame) or
// the app is not the window in front (a game, another program).

import { useEffect, useRef, useState } from "react";
import still from "../assets/home-bg.webp";
import loop from "../assets/home-live.mp4";

// Read whole into memory once: jumping back to the start is then instant.
// (Not response.blob(): the browser part writes that to disk, and refuses when
// the drive is nearly full.) If it cannot be read, the file plays directly.
let file: Promise<string> | null = null;
function loopUrl(): Promise<string> {
  file ??= fetch(loop)
    .then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.arrayBuffer(); })
    .then((b) => URL.createObjectURL(new Blob([b], { type: "video/mp4" })))
    .catch(() => loop);
  return file;
}

/** Both pages show the same moment, so changing page does not jump. */
let moment = 0;

export function LiveScene({ shown, live, paused }: { shown: boolean; live: boolean; paused: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!live) { setSrc(null); setReady(false); return; }
    if (!shown) {
      // Slid away: give the decoder and its memory back.
      const t = setTimeout(() => { setSrc(null); setReady(false); }, 600);
      return () => clearTimeout(t);
    }
    if (src) return;
    let alive = true;
    loopUrl().then((u) => { if (alive) setSrc(u); });
    return () => { alive = false; };
  }, [live, shown, src]);

  useEffect(() => {
    if (!src) return;
    const sync = () => {
      const v = video.current;
      if (!v) return;
      if (shown && !paused && !document.hidden && document.hasFocus()) v.play().catch(() => {});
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
  }, [src, shown, paused]);

  return (
    <i style={{ backgroundImage: `url("${still}")` }}>
      {src && (
        <video ref={video} className={ready ? "on" : ""} src={src} muted loop playsInline disablePictureInPicture
          onLoadedMetadata={(e) => { e.currentTarget.currentTime = moment; }}
          onTimeUpdate={(e) => { moment = e.currentTarget.currentTime; }}
          onPlaying={() => setReady(true)} onError={() => { setReady(false); if (src !== loop) setSrc(loop); }} />
      )}
    </i>
  );
}
