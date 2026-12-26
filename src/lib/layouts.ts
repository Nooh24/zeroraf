// The ways of showing the games, in the order the pickers list them.

import type { FolderStyle, HomeLayout, Settings, ShelfLayout } from "../types";

export const LAYOUTS: [ShelfLayout, string][] = [
  ["arc", "قوس ثلاثي الأبعاد (الألعاب تلتف للخلف)"],
  ["library", "رف المكتبة (العلب واقفة جنب بعض)"],
  ["grid", "شبكة (صفوف من الأغلفة)"],
  ["big", "علب كبيرة (لعبة واحدة بحجم كبير)"],
  ["coverflow", "كلاسيكي (Cover Flow)"],
];

/** The ways of showing the platform folders themselves. */
export const HOME_LAYOUTS: [HomeLayout, string][] = [
  ["arc", "العادي (أغلفة على قوس)"],
  ["arcade", "صالة أركيد (كل مجلد جهاز أركيد)"],
  ["simple", "بسيط (صف أيقونات نظيف)"],
];

/** How a folder shows its games: its own way if it has one, otherwise the general one. */
export function layoutOf(s: Settings, folder: string | null): ShelfLayout {
  return (folder && s.folders?.[folder]?.layout) || s.shelfLayout || "arc";
}

/** Sets the layout of one folder, or (null) of all of them. */
export function withLayout(s: Settings, layout: ShelfLayout, folder: string | null): Settings {
  const folders: Record<string, FolderStyle> = { ...(s.folders ?? {}) };
  if (folder) return { ...s, folders: { ...folders, [folder]: { ...folders[folder], layout } } };
  for (const [k, f] of Object.entries(folders)) {
    if (!f.layout) continue;
    const { layout: _own, ...rest } = f;
    if (Object.keys(rest).length) folders[k] = rest; else delete folders[k];
  }
  return { ...s, shelfLayout: layout, folders };
}
