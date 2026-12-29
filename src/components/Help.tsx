// Settings -> Help: short pages on the important parts of ZERORAF, written
// in both languages (shown in the interface language, not machine-translated).

import { useState } from "react";
import { getLang } from "../lib/i18n";

type Text = { ar: string[]; en: string[] };
interface Page { id: string; title: { ar: string; en: string }; body: Text }

const PAGES: Page[] = [
  {
    id: "start",
    title: { ar: "البداية", en: "Getting started" },
    body: {
      ar: [
        "عند التشغيل يفحص ARCADE N&H الألعاب المثبتة في Steam وEpic وGOG وXbox وEA وUbisoft وBattle.net وAmazon وRiot وitch، ويضعها على الرف.",
        "شاشة المنصات تعرض مجلداً لكل منصة، ومجلد «كل الألعاب»، وبطاقة «تابع اللعب» لآخر لعبة. اختر مجلداً وادخل عليه لترى ألعابه على الرف.",
        "على الرف: الأسهم للتنقل، و Enter أو A للتشغيل، و Esc أو B للرجوع لشاشة المنصات.",
        "تعمل الواجهة كلها بيد التحكم (Xbox وPS4 وPS5) أو بالكيبورد والماوس.",
      ],
      en: [
        "On start ARCADE N&H scans the games installed in Steam, Epic, GOG, Xbox, EA, Ubisoft, Battle.net, Amazon, Riot and itch, and puts them on the shelf.",
        "The platform screen shows a folder for each platform, an \"All games\" folder, and a \"Continue\" card for your last game. Open a folder to see its games on the shelf.",
        "On the shelf: arrows to browse, Enter or A to play, Esc or B to go back to the platform screen.",
        "Everything works with a controller (Xbox, PS4, PS5) or with keyboard and mouse.",
      ],
    },
  },
  {
    id: "controls",
    title: { ar: "الأزرار", en: "Buttons" },
    body: {
      ar: [
        "A / Enter: تشغيل أو دخول  •  B / Esc: رجوع",
        "X / E: إعدادات اللعبة (أو الإعدادات العامة في شاشة المنصات)",
        "Y / I: تفاصيل اللعبة (أو الملفات الشخصية في شاشة المنصات)",
        "Select / F: بحث (أو الإحصائيات في شاشة المنصات)",
        "Start / M: القائمة  •  RB / W قفز لليمين، LB / Q قفز لليسار (حرف بحرف عند الترتيب بالاسم)",
        "RB + LB معاً / W + Q: طريقة العرض، في شاشة المنصات وداخل المجلد",
        "عند تشغيل اللعبة يدخل القرص أو الشريط الجهاز. B يتخطّى الحركة، وتغيّرها من الإعدادات ← الشكل والصوت.",
        "RT / S و LT / A: تنقّل سريع 10 ألعاب لليمين أو اليسار (اضغط للآخر). تقدر تغيّر أي حرف من الإعدادات ← عام ← أزرار الكيبورد",
        "حرّك العصا اليمنى على الرف: تلفّ العلبة مكانها بين الألعاب. R3 / R يفتح عرض العلبة الكامل (وفي شاشة المنصات R3 = «وش ألعب؟»)",
        "في عرض العلبة: A تفتح العلبة، ومرة ثانية تطلّع القرص أو الشريط وتلفّه بالعصا اليمنى. B يرجع خطوة، وRT يقلب. X والعلبة مفتوحة يطلّع الكتيّب للتصفّح (ومرة ثانية تختار كتيّباً غيره)، وفي غيرها يغيّر الصورة اللي قدامك (الأمام أو الخلف أو الجانب أو القرص).",
        "Start / M داخل أي صفحة إعدادات أو تخصيص: حفظ التغييرات",
        "على أي قائمة خيارات: A تفتحها، والأسهم للتنقل، و A للاختيار، و B للرجوع بدون تغيير. LB / RB تنقّل أسرع.",
        "Select + Start معاً: القائمة السريعة (الرجوع للعبة أو إغلاقها، الإطفاء...)، حتى وأنت داخل اللعبة",
        "L3 + R3 معاً (أو Ctrl + L): قفل الأطفال. يمنع إغلاق البرنامج والخروج منه (زر Windows و Alt+Tab و Alt+F4) وإطفاء الجهاز من القائمة. يُفتح بنفس الزرين ورمز ولي الأمر (أول مرة يطلب منك تحط رمزاً)، والإعدادات تطلب الرمز ما دام القفل شغال. Ctrl+Alt+Del يبقى شغال لأنه من Windows نفسه.",
        "L3 / C: التخصيص  •  Select + Start معاً / H: القائمة السريعة",
        "↓ تحت: صفحة الساعات والإنجازات تحت الرف، والإعدادات والثيمات تحت شاشة المنصات  •  ↑ أو B: رجوع لفوق",
        "الأزرار التي ليس لها عمل في الشاشة الحالية لا تفعل شيئاً. والأزرار المتاحة تظهر دائماً في الشريط أسفل الشاشة.",
      ],
      en: [
        "A / Enter: play or open  •  B / Esc: back",
        "X / E: game settings (settings on the platform screen)",
        "Y / I: game details (profiles on the platform screen)",
        "Select / F: search (stats on the platform screen)",
        "Start / M: menu  •  RB / W jumps right, LB / Q jumps left (letter by letter when sorted by name)",
        "RB + LB together / W + Q: how the games are shown, on the platform screen and inside a folder",
        "When a game starts, its disc or cartridge goes into the console. B skips it; change it in Settings → Look & sound.",
        "On any option list: A opens it, up / down to move, A to choose, B to leave it as it was. LB / RB move faster.",
        "RT / S and LT / A: fast moves, 10 games right or left (pull all the way). Any key can be changed in Settings → General → Keyboard keys",
        "Move the right stick on the shelf to turn the box in place. R3 / R opens the full box view (on the platform screen R3 = \"What to play?\")",
        "In the box view: A opens the box, and again takes the disc or cartridge out to turn with the right stick. B goes back a step, RT flips. X takes the booklet out of the open box to read (again to choose another one); otherwise it changes the picture in front of you (front, back, side or disc).",
        "Start / M inside any settings or customise page: save changes",
        "Select + Start together: the quick menu (back to the game or close it, power...), even from inside a game",
        "L3 + R3 together (or Ctrl + L): kids lock. It stops the app being closed or left (Windows key, Alt+Tab, Alt+F4) and the PC being turned off from the menu. The same buttons and a parent's PIN open it (it asks you to set one the first time), and settings need the PIN while it is on. Ctrl+Alt+Del still works, as it belongs to Windows itself.",
        "L3 / C: customise  •  Select + Start together / H: quick menu",
        "Down: the hours and achievements page under the shelf, and settings and themes under the platform screen  •  Up or B: back up",
        "Buttons with no job on the current screen do nothing. The ones you can use are always shown in the bar at the bottom.",
      ],
    },
  },
  {
    id: "add",
    title: { ar: "إضافة الألعاب", en: "Adding games" },
    body: {
      ar: [
        "ألعاب المتاجر تُضاف تلقائياً. اختر المتاجر من الإعدادات ← المنصات، أو «إعادة فحص الألعاب المثبتة» من القائمة.",
        "مجلد فيه ألعاب كثيرة: القائمة ← «إضافة مجلد ألعاب». يفحص ARCADE N&H كل ما بداخله، وتقدر تسحب المجلد وتفلته على الرف مباشرة.",
        "إذا وجد أكثر من ملف تشغيل للعبة، اختر الصحيح من «مراجعة ألعاب المجلدات».",
        "لعبة واحدة: القائمة ← «إضافة لعبة واحدة يدوياً»، وتقبل ملف exe أو اختصاراً أو رابطاً مثل steam://.",
        "لدمج نسختين من نفس اللعبة: إعدادات اللعبة ← «دمج مع لعبة أخرى».",
      ],
      en: [
        "Store games are added automatically. Choose the stores in Settings → Platforms, or use \"Scan for installed games\" in the menu.",
        "A folder with many games: Menu → \"Add a games folder\". ARCADE N&H scans everything inside; you can also drop the folder on the shelf.",
        "If a game has more than one exe, pick the right one in \"Review folder games\".",
        "One game: Menu → \"Add one game by hand\". It takes an exe, a shortcut or a link like steam://.",
        "To merge two copies of the same game: Game settings → \"Merge with another game\".",
      ],
    },
  },
  {
    id: "emu",
    title: { ar: "المحاكيات", en: "Emulators" },
    body: {
      ar: [
        "الإعدادات ← المحاكيات: اضغط «تنزيل» جنب المحاكي، ثم «اختر مجلد الألعاب»، وتظهر ألعابك في مجلد منصتها. التنزيل من الموقع الرسمي لكل محاكي.",
        "عندك المحاكي من قبل؟ اضغط «عندي من قبل» وحدد ملفه. ومحاكي مو في القائمة تضيفه من «خيارات متقدمة ومحاكيات ثانية».",
        "ARCADE N&H ما يوفر ألعاباً ولا ملفات BIOS. المحاكي اللي يحتاجها مكتوب عنده، وتجيبها من جهازك الأصلي.",
        "قالب أمر التشغيل يحدد كيف تُفتح اللعبة، مثل \"{emu}\" \"{rom}\". ولـ RetroArch يُختار الـ Core حسب امتداد الملف، وتقدر تغيّره لكل لعبة.",
      ],
      en: [
        "Settings → Emulators: press \"Download\" next to an emulator, then \"Choose the games folder\", and your games appear in their platform's folder. Downloads come from each emulator's official site.",
        "Already have it? Press \"I already have it\" and pick its exe. An emulator that is not listed can be added under \"Advanced options and other emulators\".",
        "ARCADE N&H offers no games or BIOS files. Emulators that need one say so; it comes from your own console.",
        "The launch command template says how a game is opened, like \"{emu}\" \"{rom}\". For RetroArch the core is picked by file extension and can be changed per game.",
      ],
    },
  },
  {
    id: "art",
    title: { ar: "الأغلفة والخلفيات", en: "Covers and backgrounds" },
    body: {
      ar: [
        "تُجلب الأغلفة والخلفيات تلقائياً من Steam وLaunchBox وlibretro، ومن SteamGridDB إذا أضفت مفتاحك في الإعدادات ← الأغلفة.",
        "لتغييرها: إعدادات اللعبة (X) ← تغيير الغلاف أو الغلاف الخلفي أو الخلفية. اختر من النتائج، أو اسحب صورة، أو الصقها بـ Ctrl+V، أو اكتب رابطها.",
        "تختار الجهاز من نفس الشاشة (مثل Switch 2) فتطلع أغلفته فقط، والغلاف يجيب علبته معه.",
        "في شاشة «تغيير الخلفية» تحرّك الصورة يميناً ويساراً وفوق وتحت بالأسهم أو بسحبها.",
        "تقدر تضع صوراً في مجلد covers باسم اللعبة، فيلتقطها ARCADE N&H تلقائياً.",
      ],
      en: [
        "Covers and backgrounds are fetched from Steam, LaunchBox and libretro, and from SteamGridDB if you add your key in Settings → Covers.",
        "To change them: Game settings (X) → change cover, back cover or background. Pick a result, drag a picture in, paste it with Ctrl+V, or type its link.",
        "On the same screen you can choose a console (such as Switch 2) to see only its covers; a cover brings its box along.",
        "In \"Change background\" you can move the picture left, right, up and down with the arrows or by dragging.",
        "Pictures named after a game in the covers folder are picked up automatically.",
      ],
    },
  },
  {
    id: "custom",
    title: { ar: "التخصيص والثيمات", en: "Customising and themes" },
    body: {
      ar: [
        "طريقة عرض الألعاب: RB + LB معاً (W + Q) في شاشة المنصات أو داخل المجلد، أو من القائمة. تختار الشكل، ثم كل المجلدات أو المجلد الحالي فقط. ومن نفس الزر تغيّر شكل المجلدات نفسها (العادي أو صالة أركيد أو بسيط).",
        "مجموعاتي: من التخصيص (زر «إضافة مجلد») أو من القائمة، تسوي مجلداً باسمك وتختار ألعابه، ويطلع مع المنصات. وتضيف اللعبة لمجموعة من إعداداتها أيضاً.",
        "جهازي: من القائمة، تختار لون الجهاز اللي يدخل فيه القرص وتحط عليه ملصقات، لكل الأجهزة أو لجهاز واحد.",
        "اضغط C أو L3 لفتح التخصيص. في شاشة المنصات تخصّص الشاشة والمجلد المختار (الاسم واللون والصورة والخلفية والإخفاء)، وفي رف الألعاب تخصّص الرف.",
        "الثيمات (الإعدادات ← الشكل والصوت): احفظ شكلك الحالي باسم وبدّل بين الثيمات بضغطة، ومعها ثيمات جاهزة.",
        "اللغة والخطوط في الإعدادات ← عام: العربية أو الإنجليزية، وثلاثة خطوط لكل لغة.",
        "للشاشات الكبيرة والتلفزيون: «حجم الواجهة» (تلقائي يكبّرها في شاشات 4K)، و«هامش التلفزيون» إذا كانت الأطراف مقصوصة.",
      ],
      en: [
        "How games are shown: RB + LB together (W + Q) on the platform screen or inside a folder, or from the menu. Pick a view, then all folders or only the current one. The same button changes how the folders themselves look (normal, arcade hall or simple).",
        "My collections: from Customise (\"Add a folder\") or from the menu, make a folder of your own and choose its games; it is shown with the platforms. A game can also be added to one in its settings.",
        "My console: from the menu, choose the colour of the console the disc goes into and put stickers on it, for every console or just one.",
        "Press C or L3 to customise. On the platform screen you customise that screen and the selected folder (name, colour, picture, background, hiding); on the shelf you customise the shelf.",
        "Themes (Settings → Look & sound): save your current look under a name and switch between themes in one press. Some ready-made themes are included.",
        "Language and fonts are in Settings → General: Arabic or English, three fonts each.",
        "Big screens and TVs: \"Interface size\" (Automatic enlarges it on 4K screens) and \"TV margin\" if the edges are cut off.",
      ],
    },
  },
  {
    id: "profiles",
    title: { ar: "الملفات الشخصية", en: "Profiles" },
    body: {
      ar: [
        "لكل ملف شخصي وقت لعبه ومفضلاته وحالة ألعابه وتقييماته، والمكتبة مشتركة. افتحها بـ Y أو I في شاشة المنصات.",
        "الصورة الشخصية: اختر صورة، ثم عدّل حدودها بالسحب والتكبير داخل الدائرة. وتقدر ترجع لـ «✂ تعديل الحدود» متى ما بغيت.",
        "رمز PIN: يُطلب عند الدخول على الملف.",
        "ملف للأطفال: لا تظهر فيه الألعاب المعلَّمة «للكبار فقط» (من إعدادات اللعبة)، ولا يفتح الإعدادات إلا برمز ملف آخر.",
      ],
      en: [
        "Each profile has its own play time, favorites, status and ratings; the library is shared. Open profiles with Y or I on the platform screen.",
        "Profile picture: choose a picture, then adjust its borders by dragging and zooming inside the circle. \"✂ Adjust borders\" lets you change it later.",
        "PIN: asked when switching to the profile.",
        "Kids profile: games marked \"Adults only\" (in Game settings) are hidden, and settings need another profile's PIN.",
      ],
    },
  },
  {
    id: "playing",
    title: { ar: "أثناء اللعب", en: "While playing" },
    body: {
      ar: [
        "وضع الأداء (الإعدادات ← عام): يقفل برامج تختارها أنت قبل اللعبة، ويرجّعها بعدها.",
        "التحكم من الجوال (الإعدادات ← الجوال): صوّر الرمز ووافق على الجوال، وبعدها تشغّل الألعاب وتتنقل وتكتب منه.",
        "Select + Start معاً (أو H في الكيبورد) يفتح القائمة السريعة، حتى وأنت داخل اللعبة. تقدر تخليها بزر Xbox / PS من الإعدادات ← الشكل والصوت. القائمة فيها: الرجوع للعبة، أو إغلاقها، أو تصفح ARCADE N&H وهي شغالة، أو سكون الجهاز أو إعادة تشغيله أو إطفاؤه.",
        "تذكير الراحة (الإعدادات ← عام): إشعار بعد مدة لعب تختارها. إذا كان «عدم الإزعاج» يعمل تلقائياً أثناء الألعاب في Windows، تجد الإشعار في مركز الإشعارات؛ أوقفه من إعدادات Windows ← النظام ← الإشعارات ليظهر فوق اللعبة.",
        "بطارية كل يد تحكم متصلة تظهر أعلى الشاشة بجانب الساعة، ويجيك إشعار في زاوية الشاشة عند 20% وعند اكتمال الشحن (الإعدادات ← الشكل والصوت).",
        "وأنت تتصفح ARCADE N&H فوق لعبة شغالة، صوت اللعبة ينكتم ويرجع لما ترجع لها. ARCADE N&H ما يستجيب ليد التحكم إلا وهو في المقدمة، لكن اللعبة نفسها قد تقرأ اليد حتى وهي خلفه، وهذا من اللعبة لا من ARCADE N&H.",
        "Discord: فعّل «يلعب الآن» وأضف Application ID ليرى أصحابك ما تلعبه.",
      ],
      en: [
        "Performance mode (Settings → General): closes the programs you choose before a game, and opens them after it.",
        "Control from your phone (Settings → Phone): scan the code and allow the phone, then start games, move around and type from it.",
        "Select + Start together (or H on the keyboard) opens the quick menu, even from inside a game; Settings can switch it to the Xbox / PS button. It offers: back to the game, close it, browse ARCADE N&H while it runs, or sleep, restart or shut down the PC.",
        "Break reminder (Settings → General): a notification after a play time you choose. If Windows turns on Do Not Disturb during games, the reminder goes to the notification centre; turn that off in Windows Settings → System → Notifications to see it over the game.",
        "Every connected controller's battery shows at the top, next to the clock. A notice appears in the corner of the screen at 20% and when fully charged (Settings → Look & sound).",
        "While you browse ARCADE N&H over a running game, the game is muted until you go back. ARCADE N&H only reacts to the controller while it is in front, but a game may still read the pad behind it; that is the game's doing, not ARCADE N&H's.",
        "Discord: turn on \"Playing\" and add an Application ID so friends see what you play.",
      ],
    },
  },
  {
    id: "data",
    title: { ar: "النسخ الاحتياطي والتحديثات", en: "Backups and updates" },
    body: {
      ar: [
        "الإعدادات ← البيانات ← «حفظ نسخة احتياطية»: ملف zip واحد فيه كل شيء. احفظه في فلاشة أو في السحابة.",
        "«استعادة نسخة» تستبدل البيانات الحالية وتعيد تشغيل البرنامج، وتعمل حتى في جهاز جديد أو باسم مستخدم مختلف.",
        "«سحب وقت اللعب من Steam» يضيف ساعاتك المسجلة في Steam.",
        "التحديثات تصل من داخل البرنامج: الإعدادات ← التحديثات ← «التحقق من التحديثات».",
      ],
      en: [
        "Settings → Data → \"Save a backup\": one zip file with everything. Keep it on a USB stick or in the cloud.",
        "\"Restore a backup\" replaces the current data and restarts ARCADE N&H. It works on a new PC or under another Windows user too.",
        "\"Get play time from Steam\" adds the hours Steam recorded.",
        "Updates arrive inside the app: Settings → Updates → \"Check for updates\".",
      ],
    },
  },
  {
    id: "trouble",
    title: { ar: "حل المشاكل", en: "Troubleshooting" },
    body: {
      ar: [
        "لعبة لم تظهر: أعد الفحص من القائمة، أو أضف مجلدها أو أضفها يدوياً.",
        "غلاف خاطئ: إعدادات اللعبة ← تغيير الغلاف، وابحث بالاسم الإنجليزي الكامل.",
        "يد التحكم لا تستجيب: حرّك العصا أو اضغط زراً وARCADE N&H في المقدمة. يدا PS4 وPS5 تعملان مباشرة بالكيبل أو البلوتوث بدون برامج إضافية.",
        "العصا تتحرك لحالها (درفت): «فحص يد التحكم» تحت الملف الشخصي في صفحة الإعدادات (أسفل الشاشة الرئيسية)، أو من القائمة، يقيس لك النسبة ويجرب الأزرار والاهتزاز.",
        "أطراف الواجهة مقصوصة في التلفزيون: كبّر «هامش التلفزيون» من الإعدادات ← الشكل والصوت.",
        "خطأ في التحديث: نزّل آخر نسخة من github.com/Nooh24/zeroraf/releases وثبّتها فوق الحالية، فبياناتك لا تُحذف.",
        "كل بياناتك في المجلد %APPDATA%\\GameShelf (الإعدادات ← عام ← فتح مجلد البيانات).",
      ],
      en: [
        "A game is missing: scan again from the menu, or add its folder, or add it by hand.",
        "Wrong cover: Game settings → Change cover, and search with the game's full English name.",
        "The controller doesn't respond: move a stick or press a button with ARCADE N&H in front. PS4 and PS5 pads work directly over cable or Bluetooth, with no extra software.",
        "A stick moves by itself (drift): \"Controller test\", under the profile on the settings page (below the home screen) or in the menu, measures how much, and tries the buttons and vibration.",
        "Edges cut off on a TV: raise \"TV margin\" in Settings → Look & sound.",
        "An update fails: download the latest version from github.com/Nooh24/zeroraf/releases and install it over the current one. Your data is kept.",
        "All your data is in %APPDATA%\\GameShelf (Settings → General → Open the data folder).",
      ],
    },
  },
];

export function HelpPages() {
  const [page, setPage] = useState(PAGES[0].id);
  const lang = getLang();
  const p = PAGES.find((x) => x.id === page)!;
  return (
    <div className="help" data-no-tr dir={lang === "en" ? "ltr" : "rtl"}>
      <nav className="help-nav">
        {PAGES.map((x, i) => (
          <button key={x.id} data-nav data-autofocus={i === 0 || undefined} className={`help-tab ${x.id === page ? "on" : ""}`}
            onClick={() => setPage(x.id)} onFocus={() => setPage(x.id)}>{x.title[lang]}</button>
        ))}
      </nav>
      <article className="help-body">
        <h3>{p.title[lang]}</h3>
        <ul>{p.body[lang].map((t, i) => <li key={i}>{t}</li>)}</ul>
      </article>
    </div>
  );
}
