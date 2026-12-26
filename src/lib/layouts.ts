// The ways of showing the games, in the order the pickers list them.

import type { ShelfLayout } from "../types";

export const LAYOUTS: [ShelfLayout, string][] = [
  ["arc", "قوس ثلاثي الأبعاد (الألعاب تلتف للخلف)"],
  ["library", "رف المكتبة (العلب واقفة جنب بعض)"],
  ["grid", "شبكة (صفوف من الأغلفة)"],
  ["big", "علب كبيرة (لعبة واحدة بحجم كبير)"],
  ["coverflow", "كلاسيكي (Cover Flow)"],
];
