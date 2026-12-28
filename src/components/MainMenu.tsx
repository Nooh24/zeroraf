// Start/Menu overlay: filtering, sorting and app-level actions.

import type { Collection, PlayStatus, SortMode } from "../types";
import { STATUSES, statusInfo } from "../lib/status";
import { Dialog, Field, Toggle } from "./Dialog";
import { groupInfo, platformInfo } from "../lib/platforms";

export type FilterKind = "all" | "favorites" | "recent" | "arabic" | `platform:${string}` | `group:${string}` | `status:${string}`;

interface Props {
  filter: FilterKind;
  sort: SortMode;
  showHidden: boolean;
  platforms: string[];
  collections: Collection[];
  onCollections: () => void;
  onPadTest: () => void;
  onDevice: () => void;
  onArabic: () => void;
  onPrograms: () => void;
  onFilter: (f: FilterKind) => void;
  onSort: (s: SortMode) => void;
  onShowHidden: (v: boolean) => void;
  onClose: () => void;
  onOpen: (screen: "search" | "add" | "settings" | "indie") => void;
  onRescan: () => void;
  onAddFolder: () => void;
  onHome: () => void;
  onRandom: () => void;
  onStats: () => void;
  onProfiles: () => void;
  onCustomize: () => void;
  onLayout: () => void;
  profileName: string;
  scanning: boolean;
}

export const SORT_LABELS: Record<SortMode, string> = {
  alpha: "أبجدي",
  recent: "آخر تشغيل",
  playtime: "وقت اللعب",
  added: "تاريخ الإضافة",
  rating: "التقييم",
};

export function filterLabel(f: FilterKind): string {
  if (f === "all") return "كل الألعاب";
  if (f === "favorites") return "المفضلة";
  if (f === "arabic") return "الألعاب المعرّبة";
  if (f === "recent") return "آخر ما تم لعبه";
  if (f.startsWith("group:")) return groupInfo(f.slice(6)).name;
  if (f.startsWith("status:")) return statusInfo(f.slice(7) as PlayStatus)?.label ?? "";
  return platformInfo(f.slice(9)).label;
}

export function MainMenu(p: Props) {
  const filters: FilterKind[] = ["all", "favorites", "recent", "arabic", ...STATUSES.map((s) => `status:${s.key}` as FilterKind), ...p.collections.map((c) => `group:my-${c.id}` as FilterKind), ...p.platforms.map((x) => `platform:${x}` as FilterKind)];
  if (!filters.includes(p.filter)) filters.push(p.filter);
  return (
    <Dialog title="القائمة" onClose={p.onClose}>
      <div className="menu-section">
        <Field label="عرض">
          <select data-nav data-autofocus value={p.filter} onChange={(e) => p.onFilter(e.target.value as FilterKind)}>
            {filters.map((f) => <option key={f} value={f}>{filterLabel(f)}</option>)}
          </select>
        </Field>
        <Field label="الترتيب">
          <select data-nav value={p.sort} onChange={(e) => p.onSort(e.target.value as SortMode)}>
            {(Object.keys(SORT_LABELS) as SortMode[]).map((s) => <option key={s} value={s}>{SORT_LABELS[s]}</option>)}
          </select>
        </Field>
        <Toggle label="إظهار الألعاب المخفية" checked={p.showHidden} onChange={p.onShowHidden} />
      </div>
      <div className="menu-list">
        <button data-nav className="menu-btn" onClick={p.onHome}>🏠 شاشة المنصات</button>
        <button data-nav className="menu-btn" onClick={p.onRandom}>🎲 وش ألعب؟ (اختيار عشوائي)</button>
        <button data-nav className="menu-btn" onClick={p.onCustomize}>🎨 التخصيص</button>
        <button data-nav className="menu-btn" onClick={p.onCollections}>📚 مجموعاتي</button>
        <button data-nav className="menu-btn" onClick={p.onArabic}>🌐 تحديد الألعاب المعرّبة</button>
        <button data-nav className="menu-btn" onClick={p.onDevice}>🎮 جهازي (اللون والملصقات)</button>
        <button data-nav className="menu-btn" onClick={p.onPadTest}>🕹 فحص يد التحكم</button>
        <button data-nav className="menu-btn" onClick={p.onStats}>📊 إحصائيات اللعب</button>
        <button data-nav className="menu-btn" onClick={p.onProfiles}>👤 الملف الشخصي: {p.profileName}</button>
        <button data-nav className="menu-btn" onClick={p.onLayout}>▦ طريقة العرض</button>
        <button data-nav className="menu-btn" onClick={() => p.onOpen("search")}>🔍 بحث</button>
        <button data-nav className="menu-btn" onClick={p.onAddFolder}>📁 إضافة مجلد ألعاب (كل ما بداخله)</button>
        <button data-nav className="menu-btn" onClick={() => p.onOpen("add")}>＋ إضافة لعبة واحدة يدوياً</button>
        <button data-nav className="menu-btn" onClick={p.onRescan} disabled={p.scanning}>
          {p.scanning ? "⟳ جارٍ الفحص…" : "⟳ إعادة فحص الألعاب المثبتة"}
        </button>
        <button data-nav className="menu-btn" onClick={p.onPrograms}>🧹 إخفاء البرامج اللي مو ألعاب</button>
        <button data-nav className="menu-btn" onClick={() => p.onOpen("indie")}>📋 مراجعة ألعاب المجلدات (اختيار ملف التشغيل)</button>
        <button data-nav className="menu-btn" onClick={() => p.onOpen("settings")}>⚙ الإعدادات العامة</button>
      </div>
    </Dialog>
  );
}
