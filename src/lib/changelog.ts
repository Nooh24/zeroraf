// What changed in each version, shown once after an update (and from
// Settings -> Updates). Newest first. Written in both languages.

export interface Release { version: string; ar: string[]; en: string[] }

export const APP_VERSION: string = __APP_VERSION__;

export const CHANGELOG: Release[] = [
  {
    version: "1.11.0",
    ar: ["منصة Switch 2: علبتها الحمراء بأطرافها، وأغلفة ألعابها.", "تختار أغلفة أي جهاز تبيه من «تغيير الغلاف»."],
    en: ["Nintendo Switch 2: its red box and edges, and covers for its games.", "Choose which console's covers to see in \"Change cover\"."],
  },
  {
    version: "1.10.3",
    ar: ["لوحة المحل في الإنترو صارت بالاسم فقط، مثل الخلفية."],
    en: ["The shop sign in the intro shows the name only, like the background."],
  },
  {
    version: "1.10.2",
    ar: ["لوحة المحل في الخلفية صارت بالاسم فقط، بدون صورة."],
    en: ["The shop sign in the background shows the name only."],
  },
  {
    version: "1.10.1",
    ar: ["فحص يد التحكم صار تحت الملف الشخصي."],
    en: ["The controller test is now under the profile."],
  },
  {
    version: "1.10.0",
    ar: ["فحص يد التحكم، ويعطيك نسبة الدرفت."],
    en: ["A controller test that measures stick drift."],
  },
  {
    version: "1.9.2",
    ar: ["إضافة المجلدات صارت من التخصيص."],
    en: ["Folders are now added from Customise."],
  },
  {
    version: "1.9.1",
    ar: ["شعار جديد للبرنامج في كل مكان."],
    en: ["A new logo, everywhere in the app."],
  },
  {
    version: "1.9.0",
    ar: ["علامة وقائمة للألعاب المعرّبة.", "إخفاء البرامج اللي مو ألعاب من الرف.", "موسيقى الألعاب تبدأ أسرع."],
    en: ["A mark and a list for games in Arabic.", "Hide programs that are not games.", "Game music starts sooner."],
  },
  {
    version: "1.8.1",
    ar: ["موسيقى لعدد أكبر من الألعاب، وتشتغل أسرع."],
    en: ["Music for many more games, and it starts sooner."],
  },
  {
    version: "1.8.0",
    ar: ["موسيقى اللعبة تشتغل لما توقف عليها في الرف.", "تختار موسيقى أي لعبة بنفسك، أو من ملفاتك."],
    en: ["A game's own music plays while it is selected on the shelf.", "Choose the music of any game yourself, or use a file of yours."],
  },
  {
    version: "1.7.0",
    ar: ["التحكم من الجوال.", "وضع الأداء: يقفل برامج تختارها وقت اللعب.", "أغلفة PS1 وPS2 تجي أسرع وأدق، وتدعم CHD.", "إصلاحات بسيطة."],
    en: ["Control from your phone.", "Performance mode: closes the programs you choose while you play.", "PS1 and PS2 covers arrive faster and more exactly, CHD included.", "Small fixes."],
  },
  {
    version: "1.6.1",
    ar: ["مجلد «إضافة مجلد» في شاشة المنصات، لتسوية مجلداتك بسهولة."],
    en: ["\"Add a folder\" on the platform screen, to make your own folders easily."],
  },
  {
    version: "1.6.0",
    ar: ["مجموعاتي: مجلدات تسويها بنفسك.", "جهازي: لون الجهاز وملصقات عليه.", "أصوات مختلفة لفتح العلب.", "إصلاح تعليق القائمة."],
    en: ["My collections: folders of your own.", "My console: its colour, and stickers on it.", "Boxes sound like what they are made of.", "Fixed the menu getting stuck."],
  },
  {
    version: "1.5.3",
    ar: ["قوائم الخيارات في الإعدادات تنفتح باليد وتختار منها مباشرة."],
    en: ["Option lists in the settings now open with the controller."],
  },
  {
    version: "1.5.2",
    ar: ["حركة جديدة عند تشغيل اللعبة: القرص أو الشريط يدخل الجهاز."],
    en: ["A new animation when a game starts: its disc or cartridge goes into the console."],
  },
  {
    version: "1.5.1",
    ar: ["اختيار كتيّب اللعبة من الموجود.", "زر طريقة العرض داخل المجلدات أيضاً: RB + LB معاً."],
    en: ["Choose the game's booklet from those found.", "The view button is inside folders too: RB + LB together."],
  },
  {
    version: "1.5.0",
    ar: ["علب مثل الحقيقية لكل جهاز، بالقرص الأصلي وكتيّب اللعبة.", "تغيير صورة القرص وجانب الغلاف.", "شكل جديد وبسيط لشاشة المنصات."],
    en: ["Boxes like the real ones for each console, with the original disc and the game's booklet.", "Change the disc picture and the side of the box.", "A new, simple look for the platform screen."],
  },
  {
    version: "1.4.2",
    ar: ["عرض جديد للمجلدات: صالة أركيد.", "إصلاح السواد في رف المكتبة.", "تحسين فتح علبة اللعبة."],
    en: ["A new way to see your folders: the arcade hall.", "Fixed the black areas on the library shelf.", "Better opening of the game's box."],
  },
  {
    version: "1.4.1",
    ar: ["افتح علبة اللعبة وعاين القرص أو الشريط.", "زر لتغيير طريقة العرض من شاشة المنصات، لكل المجلدات أو لمجلد واحد.", "تحسين شكل رف المكتبة."],
    en: ["Open the game's box and look at the disc or cartridge.", "A button on the platform screen to change the view, for all folders or just one.", "A cleaner library shelf."],
  },
  {
    version: "1.4.0",
    ar: ["طرق عرض جديدة للألعاب: رف المكتبة والشبكة.", "صفحة أسهل لتنزيل المحاكيات وإدارتها.", "تحسين قراءة بطارية يد التحكم، وإشعار عند 20% وعند اكتمال الشحن."],
    en: ["New ways to show your games: library shelf and grid.", "An easier page to download and manage emulators.", "Better controller battery readings, with a notice at 20% and when fully charged."],
  },
  {
    version: "1.3.2",
    ar: ["شاشة الألعاب أخف على الجهاز.", "تحسين مكان اسم اللعبة تحت العلبة.", "إصلاح إرسال الاقتراحات."],
    en: ["The games screen is lighter on your PC.", "Better placement of the game's name under its box.", "Fixed sending suggestions."],
  },
  {
    version: "1.3.1",
    ar: ["إصلاح الوجه الخلفي للعلبة.", "تحسين الخلفية المتحركة وتقليل استهلاكها."],
    en: ["Fixed the back of the box.", "A better moving background that uses fewer resources."],
  },
  {
    version: "1.3.0",
    ar: ["تحسينات على شكل العلب والأغلفة.", "خلفية متحركة للشاشة الرئيسية."],
    en: ["Improvements to the boxes and covers.", "A moving background for the home screen."],
  },
  {
    version: "1.2.0",
    ar: [
      "خلفية الشاشة الرئيسية صارت شعار ARCADE N&H كامل بدقة 4K، فوق خلف المجلدات وتحت خلف الإعدادات. تتغير من التخصيص ← شاشة المنصات.",
      "دعم HDR: يشتغل تلقائياً مع الألعاب ويرجع مثل ما كان بعدها (الإعدادات ← عام)، أو لكل لعبة لحالها، أو من القائمة السريعة.",
      "«تابع اللعب» يعرض غلاف اللعبة.",
      "الملف الشخصي صار جنب «المنصات» و«الإعدادات والثيمات»، واسم البرنامج بلون الثيم، والحقوق أكبر.",
    ],
    en: [
      "The home screen's background is now the full ARCADE N&H logo scene in 4K, behind the folders and again behind the settings below. Change it in Customise → Platform screen.",
      "HDR support: turns on with your games and goes back after them (Settings → General), or per game, or from the quick menu.",
      "\"Continue playing\" shows the game's cover.",
      "The profile now sits next to the page tabs, the app's name takes the theme's colour, and the credits are bigger.",
    ],
  },
  {
    version: "1.1.1",
    ar: ["الاسم والشعار الجديد صاروا برا البرنامج أيضاً: أيقونة سطح المكتب، وقائمة ابدأ، وقائمة التطبيقات في ويندوز."],
    en: ["The new name and logo now show outside the app too: the desktop icon, the Start menu and Windows' list of installed apps."],
  },
  {
    version: "1.1.0",
    ar: [
      "الاسم والشعار الجديد: ARCADE N&H.",
      "أغلفة كاملة تلقائياً (خلف + جنب + أمام) لنفس اللعبة ونفس الجهاز، وسكان العلبة يظهر كامل بدون قص.",
      "إنجازات ألعاب المحاكيات من RetroAchievements (الإعدادات ← المحاكيات)، وإشعار أول ما تحصل على إنجاز في ألعاب المحاكيات و Steam.",
      "قفل الأطفال: L3 + R3 معاً (أو Ctrl + L) يمنع الخروج من البرنامج.",
      "زر إغلاق البرنامج، وصفحة لإرسال الملاحظات، في الصفحة اللي تحت المجلدات.",
      "حركة جديدة عند تشغيل أي لعبة: العلبة تطير باتجاهك والشاشة تظلم وتبدأ اللعبة.",
      "انترو جديد للبرنامج، وألعاب PC تأخذ غلاف نسخة PlayStation، وإذا ما لها نسخة تأخذ غلاف Xbox.",
      "البحث عن الأغلفة مفتوح: كل النتائج من كل الأجهزة، بدون حد.",
      "Start (أو M) يحفظ التغييرات في أي صفحة إعدادات أو تخصيص.",
      "زر «تخصيص ثيم جديد» مع الثيمات في الصفحة الرئيسية، والدخول لأي مجلد يبدأ من نصه.",
      "أي غلاف أو خلفية علبة تحطها أو تحذفها بنفسك ما يغيرها البرنامج أبداً.",
    ],
    en: [
      "New name and logo: ARCADE N&H.",
      "Full covers on their own (back + spine + front) for the exact game and platform, and box scans are shown whole.",
      "Achievements for emulator games from RetroAchievements (Settings → Emulators), and a notification as soon as you unlock one in emulator and Steam games.",
      "Kids lock: L3 + R3 together (or Ctrl + L) keeps the app from being left.",
      "Close the app, and a page to send us feedback, on the page below the folders.",
      "A new animation when a game starts: its box flies at you, the screen goes dark and the game opens.",
      "A new opening intro, and PC games get their PlayStation cover, or the Xbox one when there is none.",
      "Cover search is open: every result from every platform, no limit.",
      "Start (or M) saves your changes in any settings or customise page.",
      "Make a new theme from the themes on the home page, and a folder opens on the game in its middle.",
      "Any cover or box back you set or remove yourself is never changed by the app.",
    ],
  },
  {
    version: "0.9.2",
    ar: ["صفحة الإعدادات والثيمات وصفحة الساعات والإنجازات صارت أكبر وأوضح، والحقوق أكبر."],
    en: ["The settings and themes page and the hours and achievements page are bigger and clearer, with bigger credits."],
  },
  {
    version: "0.9.1",
    ar: [
      "شاشة «قيد التشغيل» صار فيها أزرار: A أو B للرجوع للعبة، Start للقائمة السريعة، Y لتصفح ZERORAF. ما تعلق بعد الآن لو برنامج ثاني (Steam أو شريط ألعاب Windows) أخذ زر اليد.",
      "مفتاح في الإعدادات ← الشكل والصوت يمنع شريط ألعاب Windows من فتح نفسه بزر Xbox.",
      "شعار وانترو لكل مجلد من عندك: صورة، أو صورة متحركة GIF / WebP، أو فيديو، من التخصيص.",
      "المحاكي اللي تضيفه بنفسك يروح لمجلد جهازه تلقائياً من اسم البرنامج (PCSX2 ← PS2 ...).",
      "أزرار الكيبورد تتغير من الإعدادات ← عام، والافتراضية صارت حروف موجودة في كل كيبورد (A / S بدل PgUp / PgDn).",
      "شريط الأزرار والحقوق أكبر.",
      "الملف الشخصي بصورته وزر تشغيل وإيقاف الموسيقى في الصفحة اللي تحت شاشة المنصات، وزر الموسيقى أوضح في الإعدادات.",
    ],
    en: [
      "The Now playing screen has buttons: A or B back to the game, Start for the quick menu, Y to browse ZERORAF. No more getting stuck when another app (Steam, the Windows Game Bar) takes the pad's home button.",
      "A switch in Settings → Look & sound stops the Windows Game Bar opening on the Xbox button.",
      "Your own logo and intro for each folder: a picture, an animated GIF / WebP, or a video, from Customize.",
      "A custom emulator goes to its console's folder by its program name (PCSX2 → PS2...).",
      "Keyboard keys can be changed in Settings → General; the defaults are letters every keyboard has (A / S instead of PgUp / PgDn).",
      "Bigger button hints and credits.",
      "Your profile with its picture and a music on/off switch on the page under the platform screen; a clearer music switch in Settings.",
    ],
  },
  {
    version: "0.9.0",
    ar: [
      "انزل بالعصا أو بالسهم لتحت: تحت الرف صفحة لساعات اللعبة وإنجازاتها، وتحت شاشة المنصات صفحة فيها الإعدادات ويدات التحكم والثيمات. الصفحة تنزلق كاملة بدون ما تصغر، وفوق تحت الاسم تشوف أنت في أي مستوى.",
      "ساعات اللعب من Steam وGOG Galaxy، وإنجازات Steam (المفتوحة والتالية مع صورها ونسبة اللاعبين)، تُقرأ من جهازك بدون تسجيل دخول.",
      "كل يدات التحكم المتصلة تظهر، كل وحدة ببطاريتها، وأكثر من يد PlayStation في نفس الوقت.",
      "ZERORAF ما يتحرك ولا يطلع أصوات إلا وهو في المقدمة، ولما تتصفحه فوق لعبة شغالة يكتم صوت اللعبة ويرجعه لما ترجع لها.",
      "غيّر ترتيب مجلدات المنصات من التخصيص (C أو L3) ← المكان.",
    ],
    en: [
      "Press down: below the shelf is a page with the game's hours and achievements, and below the platform screen a page with the settings, controllers and themes. The whole screen slides, nothing shrinks, and a strip under the name shows which level you are on.",
      "Play time from Steam and GOG Galaxy, and Steam achievements (unlocked and next, with pictures and how many players have them), read from this PC with no sign-in.",
      "Every connected controller shows, each with its battery, and several PlayStation pads work at once.",
      "ZERORAF only reacts to the controller and plays sounds while it is in front; browsing it over a running game mutes the game until you go back.",
      "Reorder the platform folders: Customize (C or L3) → Position.",
    ],
  },
  {
    version: "0.8.2",
    ar: [
      "شعار جديد للتطبيق.",
      "أيقونة يد التحكم ترجع تظهر دائماً ما دامت اليد متصلة، والبطارية تظهر لما يعرف Windows مستواها.",
      "أسماء المطورين تحت اسم التطبيق.",
      "للاقتراحات: حساب تيليجرام @V3VNL في الإعدادات ← التحديثات.",
      "القائمة السريعة بـ Select + Start معاً (View + Menu أو Share + Options) بدل زر Xbox / PS، حتى ما تتعارض مع شريط ألعاب Windows أو Steam. تقدر ترجع للزر من الإعدادات ← الشكل والصوت.",
      "العصا اليمنى تلف العلبة مكانها على الرف بين الألعاب، وتشوف وجهها الخلفي، وترجع لوحدها لما تتركها.",
      "كل مجلد منصة له أيقونة تميّزه.",
      "التخصيص: أشرطة التكبير والتصغير صارت تزيد لليمين، وأسهم موضع الخلفية تحرك العرض بنفس اتجاهها.",
    ],
    en: [
      "A new app logo.",
      "The controller icon shows again whenever a pad is connected; the battery shows when Windows knows its level.",
      "The developers' names under the app name.",
      "Suggestions: Telegram @V3VNL in Settings → Updates.",
      "The quick menu opens with Select + Start together (View + Menu or Share + Options) instead of the Xbox / PS button, so it no longer clashes with the Windows Game Bar or Steam. The button can be turned back on in Settings.",
      "The right stick turns the box in place on the shelf, shows its back, and lets it settle back when released.",
      "Each platform folder has its own icon.",
      "Customize: sliders grow to the right, and the background position arrows move the view their own way.",
    ],
  },
  {
    version: "0.8.1",
    ar: [
      "قائمة «ما الجديد» تظهر بعد كل تحديث (وتلقاها في الإعدادات ← التحديثات).",
      "بطاقة «تابع اللعب» تعرض صورة اللعبة مرة وحدة بدل مرتين.",
      "أيقونة يد التحكم صارت على شكل يد Xbox أو PlayStation، وعلامة الشحن ما تطلع إلا والبطارية تشحن.",
      "إصلاح يدي PS4 وPS5 بالبلوتوث.",
      "العلبة تتحرك ثلاثي الأبعاد بالعصا اليمنى مباشرة على الرف، بدون الضغط على R3.",
      "R1 ينقلك لليمين وL1 لليسار في كل مكان.",
      "رجع التنقل السريع بـ L2 وR2 على الرف (10 ألعاب بكل ضغطة).",
      "لوحة الرمز السري: الأعلى والأسفل يتنقلون بين الصفوف.",
    ],
    en: [
      "A \"What's new\" list after every update (also in Settings → Updates).",
      "The Continue card shows the game's picture once instead of twice.",
      "The controller icon now looks like an Xbox or PlayStation pad, and the charging sign shows only while charging.",
      "Fixed PS4 and PS5 pads over Bluetooth.",
      "Turn the box in 3D with the right stick right on the shelf, without pressing R3.",
      "R1 moves right and L1 left everywhere.",
      "Fast moves with L2 and R2 on the shelf are back (10 games a press).",
      "PIN pad: up and down move between rows.",
    ],
  },
  {
    version: "0.8.0",
    ar: [
      "القائمة السريعة بزر Guide أو PS: الرجوع للعبة، إغلاقها، تصفح ZERORAF وهي شغالة، والسكون وإعادة التشغيل والإطفاء.",
      "بطارية يد التحكم بجانب الساعة.",
      "دعم الشاشات الكبيرة والتلفزيون.",
      "الثيمات، ورمز PIN للملفات، وملف الأطفال.",
      "النسخ الاحتياطي والاستعادة، وسحب وقت اللعب من Steam، وتذكير الراحة.",
      "صفحة التعليمات في الإعدادات.",
    ],
    en: [
      "Quick menu on the Guide or PS button: back to the game, close it, browse ZERORAF while it runs, sleep, restart and shut down.",
      "Controller battery next to the clock.",
      "Big screens and TVs.",
      "Themes, profile PINs and kids profiles.",
      "Backup and restore, Steam play time, break reminder.",
      "Help pages in Settings.",
    ],
  },
];

/** Versions newer than `since` (all known ones when `since` is empty). */
export function changesSince(since: string): Release[] {
  const num = (v: string) => v.split(".").map((x) => parseInt(x, 10) || 0);
  const newer = (a: string, b: string) => {
    const [x, y] = [num(a), num(b)];
    for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
    return false;
  };
  return CHANGELOG.filter((r) => !since || newer(r.version, since)).filter((r) => !newer(r.version, APP_VERSION));
}
