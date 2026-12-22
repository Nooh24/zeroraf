// Adjust the borders of a profile picture by hand: drag the picture inside
// the circle, zoom with the wheel or the slider, or use the arrow buttons
// with the controller. The result is the square kept from the picture.

import { useEffect, useRef, useState } from "react";
import type { AvatarCrop as Crop } from "../api";
import { Dialog, Field } from "./Dialog";

interface Props {
  src: string; // displayable URL of the full picture
  onDone: (crop: Crop) => void;
  onCancel: () => void;
}

const VIEW = 280; // px, side of the frame
const MAX_ZOOM = 5;

export function AvatarCrop({ src, onDone, onCancel }: Props) {
  const [nat, setNat] = useState<{ w: number; h: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  // Centre of the kept square, as fractions of the picture.
  const [c, setC] = useState({ x: 0.5, y: 0.5 });
  const drag = useRef<{ px: number; py: number; x: number; y: number } | null>(null);

  useEffect(() => {
    const img = new Image();
    img.onload = () => setNat({ w: img.naturalWidth, h: img.naturalHeight });
    img.src = src;
  }, [src]);

  if (!nat) return <Dialog title="تعديل حدود الصورة" onClose={onCancel}><div className="spinner" /></Dialog>;

  const m = Math.min(nat.w, nat.h);
  const side = m / zoom; // kept square, in picture pixels
  const k = VIEW / side; // screen px per picture px
  // Keep the square inside the picture.
  const clampC = (x: number, y: number) => ({
    x: Math.min(1 - side / 2 / nat.w, Math.max(side / 2 / nat.w, x)),
    y: Math.min(1 - side / 2 / nat.h, Math.max(side / 2 / nat.h, y)),
  });
  const cc = clampC(c.x, c.y);
  const setZoomTo = (z: number) => setZoom(Math.max(1, Math.min(MAX_ZOOM, z)));
  // Arrow buttons move the picture by a tenth of the frame.
  const move = (dx: number, dy: number) => setC(clampC(cc.x - (dx * side * 0.1) / nat.w, cc.y - (dy * side * 0.1) / nat.h));

  const done = () => onDone({ x: (cc.x * nat.w - side / 2) / nat.w, y: (cc.y * nat.h - side / 2) / nat.h, size: 1 / zoom });

  return (
    <Dialog title="تعديل حدود الصورة" onClose={onCancel}
      footer={<>
        <button data-nav data-nav-row="ft" className="btn primary" onClick={done}>تم</button>
        <button data-nav data-nav-row="ft" className="btn" onClick={onCancel}>إلغاء</button>
      </>}>
      <p className="muted">اسحب الصورة داخل الدائرة، وكبّرها أو صغّرها بعجلة الماوس أو بالشريط.</p>
      <div className="crop-frame" style={{ width: VIEW, height: VIEW }}
        onWheel={(e) => setZoomTo(zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1))}
        onPointerDown={(e) => { drag.current = { px: e.clientX, py: e.clientY, x: cc.x, y: cc.y }; e.currentTarget.setPointerCapture(e.pointerId); }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          setC(clampC(d.x - (e.clientX - d.px) / k / nat.w, d.y - (e.clientY - d.py) / k / nat.h));
        }}
        onPointerUp={() => (drag.current = null)}>
        <img src={src} alt="" draggable={false}
          style={{ width: nat.w * k, height: nat.h * k, left: VIEW / 2 - cc.x * nat.w * k, top: VIEW / 2 - cc.y * nat.h * k }} />
        <div className="crop-mask" />
      </div>
      <Field label={`التكبير (${zoom.toFixed(1)}×)`}>
        <input data-nav data-autofocus type="range" min={1} max={MAX_ZOOM} step={0.1} value={zoom} onChange={(e) => setZoomTo(Number(e.target.value))} />
      </Field>
      <div className="bg-pos" dir="ltr">
        <span />
        <button data-nav data-nav-row="c1" className="btn small" aria-label="فوق" onClick={() => move(0, -1)}>↑</button>
        <span />
        <button data-nav data-nav-row="c2" className="btn small" aria-label="يسار" onClick={() => move(-1, 0)}>←</button>
        <button data-nav data-nav-row="c2" className="btn small" aria-label="توسيط" onClick={() => { setC({ x: 0.5, y: 0.5 }); setZoom(1); }}>●</button>
        <button data-nav data-nav-row="c2" className="btn small" aria-label="يمين" onClick={() => move(1, 0)}>→</button>
        <span />
        <button data-nav data-nav-row="c3" className="btn small" aria-label="تحت" onClick={() => move(0, 1)}>↓</button>
        <span />
      </div>
    </Dialog>
  );
}
