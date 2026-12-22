// Interface language. The interface is written in Arabic; in English every
// piece of text on screen (text, placeholders, tooltips, labels) is swapped
// for its translation as it is drawn: exact phrases from EN, and phrases with
// numbers or names from PATTERNS (the parts in brackets are translated too).
// Switching back to Arabic reloads the window.

export type Lang = "ar" | "en";

let lang: Lang = "ar";
let observer: MutationObserver | null = null;

export const getLang = () => lang;

const EN: Record<string, string> = {
  // --- general / shelf ---
  "اكتمل الفحص": "Scan complete",
  "جارٍ فحص المجلد…": "Scanning the folder…",
  "لم يُعثر على ألعاب في هذا المجلد": "No games found in this folder",
  "لا توجد نتائج": "No results",
  "الرف فارغ": "The shelf is empty",
  "جرّب كلمات أخرى.": "Try other words.",
  "جارٍ البحث عن الألعاب المثبتة…": "Looking for installed games…",
  "اضغط القائمة لإضافة لعبة أو إعادة الفحص.": "Open the menu to add a game or scan again.",
  "تحديث جديد متوفر:": "Update available:",
  "تحديث الآن": "Update now",
  "لاحقاً": "Later",
  "قيد التشغيل:": "Now playing:",
  "سيعود ZERORAF تلقائياً بعد إغلاق اللعبة، أو اضغط زر Guide / Home": "ZERORAF comes back when the game closes, or press Guide / Home",
  "جارٍ تنزيل التحديث…": "Downloading the update…",
  "كل ألعابك على رف واحد": "All your games on one shelf",
  "مودات": "Mods",
  "★ مفضلة": "★ Favorite",
  "تشغيل": "Play",
  "تصفح": "Browse",
  "حرف": "Letter",
  "الإعدادات": "Settings",
  "التفاصيل": "Details",
  "العلبة": "Box",
  "بحث": "Search",
  "القائمة": "Menu",
  "رجوع": "Back",
  "حفظ": "Save",
  "إلغاء": "Cancel",
  "حذف": "Delete",
  "تعديل": "Edit",
  "إزالة": "Remove",
  "إضافة": "Add",
  "تحميل": "Load",
  "تم": "Done",
  "مفعّل": "Enabled",
  "تثبيت": "Install",
  // --- add game ---
  "ألعاب واختصارات": "Games and shortcuts",
  "الاسم وملف التشغيل مطلوبان": "Name and launch file are required",
  "إضافة لعبة": "Add a game",
  "نوع التشغيل": "Launch type",
  "الأمر": "Command",
  "الرابط": "Link",
  "الملف": "File",
  "ملف التشغيل": "Launch file",
  "الاسم": "Name",
  "اسم اللعبة": "Game name",
  "المنصة": "Platform",
  "معاملات التشغيل": "Launch arguments",
  "مجلد العمل": "Working folder",
  "📁 عندك مجلد فيه ألعاب كثيرة؟ أضف المجلد كاملاً": "📁 Got a folder full of games? Add the whole folder",
  "ملف (exe / lnk / url / bat)": "File (exe / lnk / url / bat)",
  "رابط (مثل steam://…)": "Link (like steam://…)",
  "أمر مخصص": "Custom command",
  "استعراض…": "Browse…",
  // --- app settings ---
  "عام": "General",
  "الشكل والصوت": "Look & sound",
  "المنصات": "Platforms",
  "المجلدات": "Folders",
  "المحاكيات": "Emulators",
  "الأغلفة": "Covers",
  "التحديثات": "Updates",
  "مجلدات الألعاب التي أضفتها": "Game folders you added",
  "المحاكيات (ROMs)": "Emulators (ROMs)",
  "تم حفظ الإعدادات": "Settings saved",
  "الإعدادات العامة": "Settings",
  "لون الواجهة": "Accent colour",
  "إظهار مؤشرات الأداء (المعالج، كرت الشاشة، الرام)": "Show performance meters (CPU, GPU, RAM)",
  "التشغيل مع بدء ويندوز": "Start with Windows",
  "التشغيل بملء الشاشة": "Start in full screen",
  "فحص الألعاب عند تشغيل البرنامج": "Scan for games on start-up",
  "شاشة المنصات عند التشغيل (PC، Xbox، PS1…PS5…)": "Platform screen on start-up (PC, Xbox, PS1…PS5…)",
  "انترو التشغيل (صورة وصوت)": "Start-up intro (picture and sound)",
  "تصغير ZERORAF أثناء اللعب": "Minimise ZERORAF while playing",
  "اسأل «من يلعب؟» عند التشغيل (إذا كان هناك أكثر من ملف شخصي)": "Ask \"Who's playing?\" on start-up (with more than one profile)",
  "إظهار «يلعب الآن» في Discord": "Show \"Playing\" on Discord",
  "أنشئ تطبيقاً باسم ZERORAF في discord.com/developers ← Applications، وانسخ الـ Application ID هنا. يظهر لأصحابك: يلعب ZERORAF، مع اسم اللعبة والمنصة ووقت اللعب.":
    "Create an application named ZERORAF at discord.com/developers → Applications and paste its Application ID here. Your friends see: Playing ZERORAF, with the game, platform and time.",
  "شكل العلب": "Case style",
  "شكل الرف": "Shelf layout",
  "إظهار شريط اسم المنصة أعلى الغلاف": "Show the platform band on top of the cover",
  "أصوات التنقل": "Navigation sounds",
  "مجموعة الأصوات": "Sound pack",
  "اختر مجموعة وستسمعها مباشرة.": "Pick a pack to hear it.",
  "موسيقى خلفية هادئة (لكل منصة لحنها)": "Soft background music (a tune for each platform)",
  "اهتزاز يد التحكم": "Controller rumble",
  "مفتاح SteamGridDB API": "SteamGridDB API key",
  "من steamgriddb.com ← Preferences ← API. يُستخدم فقط عندما تطلب ذلك.": "From steamgriddb.com → Preferences → API. Used only when you ask.",
  "مفتاح SteamGridDB": "SteamGridDB key",
  "جلب الأغلفة والخلفيات تلقائياً من الإنترنت (Steam، libretro، SteamGridDB)": "Fetch covers and backgrounds automatically (Steam, LaunchBox, libretro, SteamGridDB)",
  "جارٍ البحث عن أغلفة وخلفيات لكل الألعاب…": "Looking for covers and backgrounds for every game…",
  "محاكي جديد": "New emulator",
  "حدد ملف exe للمحاكي": "Choose the emulator's exe file",
  "تم حفظ المحاكي. أعد الفحص لإضافة الألعاب.": "Emulator saved. Scan again to add its games.",
  "اسم المحاكي": "Emulator name",
  "ملف المحاكي (exe)": "Emulator file (exe)",
  "ملف المحاكي": "Emulator file",
  "قالب أمر التشغيل": "Launch command template",
  "المتغيرات: {emu} {rom} {core} {core_path} {emu_dir} {rom_dir} {rom_name}": "Variables: {emu} {rom} {core} {core_path} {emu_dir} {rom_dir} {rom_name}",
  "امتدادات الملفات": "File extensions",
  "مفصولة بفواصل: iso, chd, cso": "Comma separated: iso, chd, cso",
  "الامتدادات": "Extensions",
  "الـ Core الافتراضي": "Default core",
  "اتركه فارغاً لاختيار الـ Core حسب امتداد الملف": "Leave empty to pick the core by file extension",
  "جارٍ التحقق…": "Checking…",
  "التحقق من التحديثات": "Check for updates",
  "رابط ملف التحديثات (latest.json)": "Update file link (latest.json)",
  "اتركه فارغاً لاستخدام الرابط المدمج في البرنامج.": "Leave empty to use the built-in link.",
  "رابط التحديثات": "Update link",
  "github.com/Nooh24/zeroraf (الافتراضي)": "github.com/Nooh24/zeroraf (default)",
  "فتح مجلد البيانات": "Open the data folder",
  "علب حقيقية (مقاس علبة كل منصة: DVD، Blu-ray، CD…)": "Real cases (each platform's box size: DVD, Blu-ray, CD…)",
  "أغلفة رقمية (2:3 مثل Steam)": "Digital covers (2:3 like Steam)",
  "قوس ثلاثي الأبعاد (الألعاب تلتف للخلف)": "3D arc (games curve back)",
  "علب كبيرة (لعبة واحدة بحجم كبير)": "Big cases (one large game)",
  "كلاسيكي (Cover Flow)": "Classic (Cover Flow)",
  "اختر المنصات التي يفحصها ZERORAF تلقائياً.": "Choose the stores ZERORAF scans automatically.",
  "حفظ وإعادة الفحص الآن": "Save and scan now",
  "＋ إضافة مجلد وكل ألعابه": "＋ Add a folder and all its games",
  "أو ضع صوراً في مجلد covers باسم اللعبة (مثل covers/Hollow Knight.png) وسيلتقطها ZERORAF تلقائياً.": "Or put pictures named after the game in the covers folder (like covers/Hollow Knight.png) and ZERORAF picks them up.",
  "البحث عن الأغلفة الناقصة الآن": "Find missing covers now",
  "إعادة فحص مجلد الأغلفة": "Rescan the covers folder",
  "(حسب الامتداد)": "(by extension)",
  "مجلدات الـ ROMs": "ROM folders",
  "＋ إضافة مجلد ROMs": "＋ Add a ROM folder",
  "حفظ المحاكي": "Save emulator",
  "ملف تعريف المحاكي = ملف exe + قالب أمر التشغيل + مجلدات الـ ROMs.": "An emulator profile = exe file + launch command template + ROM folders.",
  "إضافة من إعداد جاهز": "Add from a preset",
  "مخصص…": "Custom…",
  "الإصدار الحالي:": "Current version:",
  "أنت على أحدث إصدار.": "You're on the latest version.",
  "جارٍ التنزيل والتثبيت… سيُعاد تشغيل البرنامج.": "Downloading and installing… ZERORAF will restart.",
  "© 2026 Nooh24. All rights reserved. · جميع الحقوق محفوظة": "© 2026 Nooh24. All rights reserved.",
  "اللغة": "Language",
  "الخط": "Font",
  "خط العربية": "Arabic font",
  "خط الإنجليزية": "English font",
  "خط النظام (Segoe UI)": "System font (Segoe UI)",
  "تغيير اللغة يعيد تحميل الواجهة.": "Changing the language reloads the interface.",
  // --- customise ---
  "🎨 التخصيص": "🎨 Customise",
  "التخصيص": "Customise",
  "تخصيص": "Customise",
  "الرف": "Shelf",
  "شاشة المنصات": "Platform screen",
  "اللعبة المختارة": "Selected game",
  "بارزة للأمام": "Brought forward",
  "في صف واحد مع الباقي": "In line with the others",
  "خلفية شاشة المنصات": "Platform screen background",
  "صورة آخر لعبة لعبتها": "Last played game's picture",
  "لون فقط": "Colour only",
  "صورة من اختيارك": "A picture of your choice",
  "📂 اختيار صورة": "📂 Choose a picture",
  "موضع الصورة": "Picture position",
  "يمين / يسار": "Left / right",
  "فوق / تحت": "Up / down",
  "توسيط": "Centre",
  "فوق": "Up", "تحت": "Down", "يمين": "Right", "يسار": "Left",
  "✕ إزالة": "✕ Remove",
  "تُطبَّق التغييرات مباشرة، وتُحفظ عند الإغلاق.": "Changes show right away and are saved when you close.",
  "إعادة الافتراضي": "Reset to default",
  "الارتفاع من أعلى الشاشة": "Distance from the top",
  "حجم العلب": "Case size",
  "حجم المنصات": "Platform size",
  "تعتيم": "Dim",
  "تخصيص شاشة المنصات": "Customise the platform screen",
  "تخصيص رف الألعاب": "Customise the games shelf",
  "صورة المجلد": "Folder picture",
  "خلفية المجلد": "Folder background",
  "أغلفة الألعاب": "Game covers",
  "إزالة الخلفية": "Remove background",
  "اللون الأصلي": "Original colour",
  "إخفاء هذا المجلد": "Hide this folder",
  "المجلدات المخفية": "Hidden folders",
  "تظهر خلفية المجلد عندما تكون «خلفية شاشة المنصات» على «صورة آخر لعبة لعبتها».": "The folder background shows when \"Platform screen background\" is set to \"Last played game's picture\".",
  "موسيقى الخلفية": "Background music",
  "نوع الموسيقى": "Music style",
  "اختر نوعاً وستسمعه مباشرة.": "Pick a style to hear it.",
  "لحن لكل منصة": "A tune per platform",
  "هادئ": "Calm",
  "بيانو": "Piano",
  "لو-فاي": "Lo-fi",
  "سينث ويف": "Synthwave",
  "فضاء": "Space",
  "مطر": "Rain",
  "ألعاب قديمة 8-بت": "8-bit chiptune",
  "تعديل حدود الصورة": "Adjust picture borders",
  "✂ تعديل الحدود": "✂ Adjust borders",
  "اسحب الصورة داخل الدائرة، وكبّرها أو صغّرها بعجلة الماوس أو بالشريط.": "Drag the picture inside the circle; zoom with the mouse wheel or the slider.",
  "موضع الخلفية": "Background position",
  "حرّك الخلفية بالأسهم أو اسحبها بالماوس.": "Move the background with the arrows or drag it with the mouse.",
  // --- case viewer ---
  "الوجه الأمامي": "Front",
  "الوجه الخلفي": "Back",
  "· مولّد تلقائياً": "· generated",
  "تدوير": "Rotate",
  "اقلب": "Flip",
  "الأمام": "Front",
  "تكبير": "Zoom",
  "تغيير الخلفي": "Change back",
  "العصا اليمنى أو السحب بالماوس للتدوير الحر": "Right stick or mouse drag to rotate freely",
  // --- cover picker ---
  "الغلاف": "cover",
  "الغلاف الخلفي": "back cover",
  "الخلفية": "background",
  "لا توجد صورة أو رابط في الحافظة": "No picture or link on the clipboard",
  "اضغط Ctrl+V للصق الصورة": "Press Ctrl+V to paste the picture",
  "اسم اللعبة للبحث": "Game name to search",
  "رابط صورة": "Picture link",
  "لا توجد خلفية": "No background",
  "اختيارات من الإنترنت": "From the internet",
  "لم يُعثر على صور لهذا الاسم. جرّب الاسم الإنجليزي الكامل للعبة، أو أضف صورتك بالطرق في الأسفل.": "No pictures found for this name. Try the game's full English name, or add your own picture below.",
  "🔍 بحث في Google": "🔍 Search Google",
  "بحث عن سكان العلبة": "Search for box scans",
  "أو اسحب صورة وأفلتها هنا، أو الصق صورة / رابطاً بـ Ctrl+V": "Or drag and drop a picture here, or paste a picture / link with Ctrl+V",
  "📂 اختيار ملف": "📂 Choose a file",
  "📋 لصق من الحافظة": "📋 Paste from clipboard",
  // --- details ---
  "المصدر": "Source",
  "وقت اللعب": "Play time",
  "الحالة": "Status",
  "تقييمي": "My rating",
  "آخر تشغيل": "Last played",
  "تاريخ الإضافة": "Added",
  "حجم التثبيت": "Install size",
  "غير معروف": "Unknown",
  "المنطقة": "Region",
  "رقم اللعبة": "Serial",
  "مجلد التثبيت": "Install folder",
  "الوسوم": "Tags",
  "تفاصيل اللعبة": "Game details",
  "عرض العلبة من كل الجهات": "View the box from every side",
  "★ إزالة من المفضلة": "★ Remove from favorites",
  "☆ إضافة للمفضلة": "☆ Add to favorites",
  "▶ تشغيل": "▶ Play",
  "⚙ إعدادات اللعبة": "⚙ Game settings",
  "🔄 عرض العلبة": "🔄 View the box",
  "لم تُلعب بعد": "Not played yet",
  "أبداً": "Never",
  // --- game settings ---
  "تم الحفظ": "Saved",
  "ملفات": "Files",
  "تم الدمج": "Merged",
  "إعدادات اللعبة": "Game settings",
  "مفصولة بفواصل، مثل: 4K, Mods, HDR": "Comma separated, like: 4K, Mods, HDR",
  "في المفضلة": "Favorite",
  "إخفاء من الرف": "Hide from the shelf",
  "المحاكي": "Emulator",
  "الـ Core": "Core",
  "اتركه فارغاً لاستخدام الافتراضي": "Leave empty for the default",
  "حسب الامتداد": "By extension",
  "ملف اللعبة (ROM)": "Game file (ROM)",
  "رابط التشغيل": "Launch link",
  "ملف التشغيل / الأمر": "Launch file / command",
  "تُضاف بعد قالب المحاكي": "Added after the emulator template",
  "التشغيل كمسؤول": "Run as administrator",
  "سكربت قبل التشغيل": "Script before launch",
  "أمر أو ملف bat/ps1 ينتظر ZERORAF انتهاءه": "A command or bat/ps1 file ZERORAF waits for",
  "سكربت بعد الإغلاق": "Script after closing",
  "حذف من المكتبة": "Remove from library",
  "🖼 تغيير الغلاف": "🖼 Change cover",
  "🔁 تغيير الغلاف الخلفي": "🔁 Change back cover",
  "🌄 تغيير الخلفية": "🌄 Change background",
  "بدون حالة": "No status",
  "التشغيل": "Launch",
  "تصفير": "Reset",
  "دمج مع لعبة أخرى": "Merge with another game",
  "إذا ظهرت نفس اللعبة من أكثر من منصة، ادمج هذه النسخة في الأخرى. تبقى النسخة الأخرى ظاهرة ويُضاف وقت اللعب إليها.":
    "If the same game shows up from more than one store, merge this copy into the other. The other stays visible and gets this play time.",
  "— اختر اللعبة —": "— choose the game —",
  "دمج": "Merge",
  "فصل": "Unmerge",
  "(افتراضي:": "(default:",
  // --- home ---
  "كل الألعاب": "All games",
  "دخول": "Open",
  "الملف الشخصي": "Profile",
  "إحصائيات": "Stats",
  "وش ألعب؟": "What to play?",
  "▶ تابع اللعب": "▶ Continue",
  "تابع اللعب": "Continue playing",
  // --- indie review ---
  "الألعاب المستقلة وغير الرسمية": "Indie and unofficial games",
  "إضافة مجلد ألعاب": "Add a games folder",
  "الألعاب المكتشفة في المجلدات": "Games found in folders",
  "لم تُضف أي مجلدات بعد. من القائمة اختر \"إضافة مجلد ألعاب\"، أو اسحب المجلد وأفلته على الرف.": "No folders added yet. Choose \"Add a games folder\" in the menu, or drop the folder on the shelf.",
  "فتح الإعدادات": "Open settings",
  "إضافة المحدد": "Add selected",
  "لم يُعثر على ألعاب جديدة.": "No new games found.",
  "مضافة": "Added",
  // --- main menu ---
  "أبجدي": "A–Z",
  "التقييم": "Rating",
  "المفضلة": "Favorites",
  "آخر ما تم لعبه": "Recently played",
  "عرض": "Show",
  "الترتيب": "Sort",
  "إظهار الألعاب المخفية": "Show hidden games",
  "⟳ جارٍ الفحص…": "⟳ Scanning…",
  "⟳ إعادة فحص الألعاب المثبتة": "⟳ Scan for installed games",
  "🏠 شاشة المنصات": "🏠 Platform screen",
  "🎲 وش ألعب؟ (اختيار عشوائي)": "🎲 What to play? (random pick)",
  "📊 إحصائيات اللعب": "📊 Play stats",
  "🔍 بحث": "🔍 Search",
  "📁 إضافة مجلد ألعاب (كل ما بداخله)": "📁 Add a games folder (everything inside)",
  "＋ إضافة لعبة واحدة يدوياً": "＋ Add one game by hand",
  "📋 مراجعة ألعاب المجلدات (اختيار ملف التشغيل)": "📋 Review folder games (choose the launch file)",
  "⚙ الإعدادات العامة": "⚙ Settings",
  "👤 الملف الشخصي:": "👤 Profile:",
  // --- keyboard / search ---
  "مسافة": "Space",
  "كتابة": "Type",
  "ابحث عن لعبة": "Search for a game",
  "ابحث عن لعبة…": "Search for a game…",
  "مسح": "Clear",
  "نتيجة": "results",
  // --- profiles ---
  "من يلعب؟": "Who's playing?",
  "الملفات الشخصية": "Profiles",
  "اسم الملف الشخصي": "Profile name",
  "الصورة الشخصية": "Picture",
  "اللون": "Colour",
  "📷 اختيار صورة": "📷 Choose a picture",
  "إزالة الصورة": "Remove picture",
  "الحالي": "Current",
  "ملف جديد": "New profile",
  "لكل ملف شخصي وقت لعبه ومفضلاته وحالة ألعابه وتقييماته. المكتبة والأغلفة مشتركة بين الجميع.":
    "Each profile has its own play time, favorites, status and ratings. The library and covers are shared.",
  "اكتب اسماً للملف الشخصي": "Type a name for the profile",
  // --- stats ---
  "أحد": "Sun", "إثنين": "Mon", "ثلاثاء": "Tue", "أربعاء": "Wed", "خميس": "Thu", "جمعة": "Fri", "سبت": "Sat",
  "هذا الأسبوع": "This week",
  "آخر 30 يوماً": "Last 30 days",
  "المجموع": "Total",
  "ألعاب لعبتها": "Games played",
  "جلسات لعب": "Sessions",
  "آخر 14 يوماً": "Last 14 days",
  "تُسجَّل الجلسات من هذا الإصدار فصاعداً، فيمتلئ الرسم مع اللعب.": "Sessions are recorded from 0.4.0 on; the chart fills up as you play.",
  "أكثر الألعاب لعباً": "Most played",
  "لا يوجد وقت لعب بعد.": "No play time yet.",
  // --- libs ---
  "صور": "Pictures",
  "مسار المجلد:": "Folder path:",
  "لعبة واحدة": "1 game",
  "لعبتان": "2 games",
  "ألعاب الكمبيوتر": "PC games",
  "ألعاب كلاسيكية": "Classic games",
  "محاكي": "Emulator",
  "مستقلة": "Indie",
  "يدوية": "Manual",
  "كلاسيك": "Classic", "ناعم": "Soft", "ريترو 8-بت": "Retro 8-bit", "كريستال": "Crystal", "خشبي (ماريمبا)": "Wood (marimba)", "فضائي": "Space",
  "ألعبها الآن": "Playing", "خلّصتها": "Completed", "مؤجلة": "Backlog", "تركتها": "Dropped",
  // --- backend messages ---
  "هذا ليس مجلداً": "This is not a folder",
  "رابط غير مسموح": "Link not allowed",
  "أغلق اللعبة المفتوحة أولاً": "Close the running game first",
  "اللعبة قيد التشغيل بالفعل": "The game is already running",
  "لم يتم تحديد محاكي لهذه اللعبة": "No emulator is set for this game",
  "لا يوجد ملف تشغيل لهذه اللعبة": "This game has no launch file",
  "أُلغي التشغيل: لم تتم الموافقة على صلاحيات المسؤول": "Launch cancelled: administrator rights were not granted",
  "انتهت مهلة السكربت": "The script timed out",
  "مفتاح SteamGridDB غير صالح": "Invalid SteamGridDB key",
  "أضف مفتاح SteamGridDB في الإعدادات": "Add a SteamGridDB key in settings",
  "لا يمكن حذف الملف الشخصي المستخدم الآن": "The profile in use can't be deleted",
  "يجب أن يبقى ملف شخصي واحد على الأقل": "At least one profile must stay",
};

/** Phrases with parts that change. `$1`… are the captured parts, translated too. */
const PATTERNS: [RegExp, string][] = [
  [/^اكتمل الفحص — (.+)$/, "Scan complete — $1"],
  [/^فشل الفحص: (.+)$/s, "Scan failed: $1"],
  [/^أُضيفت (.+) من المجلد$/, "Added $1 from the folder"],
  [/^كل ألعاب المجلد \((\d+)\) موجودة على الرف مسبقاً$/, "All $1 games in the folder are already on the shelf"],
  [/^تعذّرت إضافة المجلد: (.+)$/s, "Couldn't add the folder: $1"],
  [/^جلسة لعب: (\d+) دقيقة$/, "Session: $1 min"],
  [/^مرحباً (.+)$/, "Welcome, $1"],
  [/^تعذّر التحديث: (.+)$/s, "Update failed: $1"],
  [/^جارٍ تشغيل (.+)…$/, "Starting $1…"],
  [/^تعذّر التشغيل: (.+)$/s, "Couldn't start: $1"],
  [/^🎲 جرّب: (.+)$/, "🎲 Try: $1"],
  [/^(.+) · (.+) · جارٍ الفحص…$/, "$1 · $2 · Scanning…"],
  [/^بحث: (.*)$/, "Search: $1"],
  [/^أُضيفت "(.+)"$/, "Added \"$1\""],
  [/^أُضيفت (.+)$/, "Added $1"],
  [/^تعذّرت الإضافة: (.+)$/s, "Couldn't add: $1"],
  [/^تعذّر الحفظ: (.+)$/s, "Couldn't save: $1"],
  [/^سرعة الحركة \((.+)×\)$/, "Animation speed ($1×)"],
  [/^وضوح صورة الخلفية \((\d+)%\)$/, "Background visibility ($1%)"],
  [/^مستوى الصوت \((\d+)%\)$/, "Sound volume ($1%)"],
  [/^مستوى الموسيقى \((\d+)%\)$/, "Music volume ($1%)"],
  [/^وُجدت (.+)، والجديد منها (\d+)$/, "Found $1, $2 new"],
  [/^تم التقاط (\d+) غلاف$/, "Picked up $1 covers"],
  [/^تعذّر التحقق من التحديثات: (.+)$/s, "Couldn't check for updates: $1"],
  [/^تم تحديث (.+)$/, "Updated the $1"],
  [/^تعذّر تحديث (.+?): (.+)$/s, "Couldn't update the $1: $2"],
  [/^تمت إزالة (.+)$/, "Removed the $1"],
  [/^تعذّر البحث: (.+)$/s, "Search failed: $1"],
  [/^تغيير (.+)$/, "Change $1"],
  [/^✕ إزالة (.+)$/, "✕ Remove $1"],
  [/^(\d+) ساعة لعب$/, "$1 h played"],
  [/^(\d+) دقيقة لعب$/, "$1 min played"],
  [/^حذف "(.+)" من المكتبة؟ \(لن تُحذف ملفات اللعبة\)$/, "Remove \"$1\" from the library? (The game's files stay.)"],
  [/^(\d) نجوم$/, "$1 stars"],
  [/^تابع اللعب · (.+)$/, "Continue playing · $1"],
  [/^حذف الملف الشخصي "(.+)" وكل وقت لعبه؟$/, "Delete the profile \"$1\" and all its play time?"],
  [/^اللاعب (\d+)$/, "Player $1"],
  [/^([\d.]+) د$/, "$1 m"],
  [/^([\d.]+) س$/, "$1 h"],
  [/^إحصائيات اللعب · (.*)$/, "Play stats · $1"],
  [/^(\d+) دقيقة$/, "$1 min"],
  [/^(\d+) ساعة و (\d+) دقيقة$/, "$1 h $2 min"],
  [/^(\d+) ساعة$/, "$1 h"],
  [/^(\d+) (ألعاب|لعبة)$/, "$1 games"],
  [/^الصورة غير صالحة: (.+)$/s, "Invalid picture: $1"],
  [/^رابط التحديثات غير صالح: (.+)$/s, "Invalid update link: $1"],
  [/^الملف غير موجود: (.+)$/s, "File not found: $1"],
  [/^تعذّر تشغيل (.+?): (.+)$/s, "Couldn't run $1: $2"],
  [/^تعذّر فتح (.+?): (.+)$/s, "Couldn't open $1: $2"],
  [/^(.+) \(افتراضي: (.+)\)$/, "$1 (default: $2)"],
  [/^المجلد: (.+)$/, "Folder: $1"],
  [/^إظهار (.+)$/, "Show $1"],
  [/^التكبير \((.+)\)$/, "Zoom ($1)"],
  [/^(.+) \((\d+%)\)$/, "$1 ($2)"],
];

const ARABIC = /[\u0600-\u06ff]/;

/** English for an Arabic phrase (unchanged when there is none). */
export function tr(s: string, depth = 0): string {
  if (lang !== "en" || !ARABIC.test(s) || depth > 3) return s;
  const lead = s.match(/^\s*/)![0], trail = s.match(/\s*$/)![0];
  const core = s.trim();
  if (EN[core]) return lead + EN[core] + trail;
  for (const [re, out] of PATTERNS) {
    const m = core.match(re);
    if (m) return lead + out.replace(/\$(\d)/g, (_, i) => tr(m[+i] ?? "", depth + 1)) + trail;
  }
  // "A · B" headings.
  if (core.includes(" · ")) return lead + core.split(" · ").map((x) => tr(x, depth + 1)).join(" · ") + trail;
  // "A، B" lists (store names, tags).
  if (core.includes("، ")) return lead + core.split("، ").map((x) => tr(x, depth + 1)).join(", ") + trail;
  return s;
}

const ATTRS = ["placeholder", "title", "aria-label"];

function translateNode(n: Node) {
  if (n.nodeType === Node.TEXT_NODE) {
    const p = n.parentElement;
    if (p && (p.closest("[data-no-tr]") || p.tagName === "TEXTAREA")) return;
    const v = n.nodeValue ?? "";
    const t = tr(v);
    if (t !== v) n.nodeValue = t;
    return;
  }
  if (n.nodeType !== Node.ELEMENT_NODE) return;
  const el = n as Element;
  if (el.closest("[data-no-tr]")) return;
  for (const a of ATTRS) {
    const v = el.getAttribute(a);
    if (v && ARABIC.test(v)) { const t = tr(v); if (t !== v) el.setAttribute(a, t); }
  }
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let cur = walker.nextNode();
  while (cur) {
    if (cur.nodeType === Node.TEXT_NODE) translateNode(cur);
    else for (const a of ATTRS) {
      const e2 = cur as Element;
      const v = e2.getAttribute(a);
      if (v && ARABIC.test(v)) { const t = tr(v); if (t !== v) e2.setAttribute(a, t); }
    }
    cur = walker.nextNode();
  }
}

/** Apply the language: direction, `lang`, and live translation in English. */
export function setLanguage(l: Lang) {
  if (l === lang) return;
  const wasEn = lang === "en";
  lang = l;
  document.documentElement.lang = l;
  if (l === "en") {
    translateNode(document.body);
    document.title = "ZERORAF";
    observer = new MutationObserver((list) => {
      for (const m of list) {
        if (m.type === "characterData") translateNode(m.target);
        else if (m.type === "attributes") translateNode(m.target);
        else m.addedNodes.forEach(translateNode);
      }
    });
    observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  } else if (wasEn) {
    observer?.disconnect();
    location.reload();
  }
}

/** Dates in the interface language. */
export function dateLocale(): string {
  return lang === "en" ? "en-GB" : "ar";
}
