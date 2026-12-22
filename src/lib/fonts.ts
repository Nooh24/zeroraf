// Interface fonts: three per language, bundled with the app (works offline).
// All are under the SIL Open Font License 1.1 (free to use and to ship with
// software); the licence texts are in node_modules/@fontsource/*/LICENSE and
// listed in THIRD_PARTY_FONTS.md.

import "@fontsource/cairo/arabic-400.css";
import "@fontsource/cairo/arabic-700.css";
import "@fontsource/cairo/arabic-800.css";
import "@fontsource/cairo/latin-400.css";
import "@fontsource/cairo/latin-700.css";
import "@fontsource/cairo/latin-800.css";
import "@fontsource/tajawal/arabic-400.css";
import "@fontsource/tajawal/arabic-700.css";
import "@fontsource/tajawal/arabic-800.css";
import "@fontsource/tajawal/latin-400.css";
import "@fontsource/tajawal/latin-700.css";
import "@fontsource/tajawal/latin-800.css";
import "@fontsource/ibm-plex-sans-arabic/arabic-400.css";
import "@fontsource/ibm-plex-sans-arabic/arabic-600.css";
import "@fontsource/ibm-plex-sans-arabic/arabic-700.css";
import "@fontsource/ibm-plex-sans-arabic/latin-400.css";
import "@fontsource/ibm-plex-sans-arabic/latin-600.css";
import "@fontsource/ibm-plex-sans-arabic/latin-700.css";
import "@fontsource/inter/latin-400.css";
import "@fontsource/inter/latin-600.css";
import "@fontsource/inter/latin-800.css";
import "@fontsource/poppins/latin-400.css";
import "@fontsource/poppins/latin-600.css";
import "@fontsource/poppins/latin-800.css";
import "@fontsource/rajdhani/latin-400.css";
import "@fontsource/rajdhani/latin-600.css";
import "@fontsource/rajdhani/latin-700.css";

export interface FontChoice { id: string; name: string; family: string }

const SYSTEM = '"Segoe UI Variable Display", "Segoe UI", Tahoma, system-ui, sans-serif';

export const FONTS_AR: FontChoice[] = [
  { id: "system", name: "خط النظام (Segoe UI)", family: SYSTEM },
  { id: "cairo", name: "Cairo · القاهرة", family: `"Cairo", ${SYSTEM}` },
  { id: "tajawal", name: "Tajawal · تجوّل", family: `"Tajawal", ${SYSTEM}` },
  { id: "plex", name: "IBM Plex Sans Arabic", family: `"IBM Plex Sans Arabic", ${SYSTEM}` },
];

export const FONTS_EN: FontChoice[] = [
  { id: "system", name: "خط النظام (Segoe UI)", family: SYSTEM },
  { id: "inter", name: "Inter", family: `"Inter", ${SYSTEM}` },
  { id: "poppins", name: "Poppins", family: `"Poppins", ${SYSTEM}` },
  { id: "rajdhani", name: "Rajdhani", family: `"Rajdhani", ${SYSTEM}` },
];

/** Use the chosen font of the active language for the whole interface. */
export function applyFont(lang: "ar" | "en", fontAr: string, fontEn: string) {
  const list = lang === "en" ? FONTS_EN : FONTS_AR;
  const id = lang === "en" ? fontEn : fontAr;
  const f = list.find((x) => x.id === id) ?? list[0];
  document.documentElement.style.setProperty("--font", f.family);
}
