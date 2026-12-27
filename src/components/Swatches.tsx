// Colours to press, with a controller too, and one of your own.

const COLORS = ["#e63946", "#f3722c", "#f9c74f", "#52b788", "#2a9d8f", "#4cc9f0", "#3a6ff7", "#7b2cbf", "#f15bb5", "#f1f3f6", "#8d99ae", "#17181c"];

export function Swatches({ value, row, onChange }: { value?: string; row: string; onChange: (c: string | undefined) => void }) {
  const own = !!value && !COLORS.includes(value);
  return (
    <div className="swatches">
      <button data-nav data-nav-row={row} className={`chip ${value ? "" : "on"}`} onClick={() => onChange(undefined)}>الأصلي</button>
      {COLORS.map((c) => (
        <button key={c} data-nav data-nav-row={row} aria-label={c} className={`swatch ${value === c ? "on" : ""}`} style={{ background: c }} onClick={() => onChange(c)} />
      ))}
      <input data-nav data-nav-row={row} type="color" aria-label="لون من اختيارك" className={own ? "on" : ""} value={own ? value : "#5ab0ff"} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}
