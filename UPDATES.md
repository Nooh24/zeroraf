# نشر تحديث لـ ZERORAF

يتحقق البرنامج عند كل تشغيل من هذا الرابط:
`https://github.com/Nooh24/zeroraf/releases/latest/download/latest.json`

إذا وجد إصداراً أحدث يظهر للمستخدم شريط «تحديث جديد متوفر»، فيُنزَّل التحديث ويُثبَّت ثم يُعاد تشغيل البرنامج. يمكن تغيير الرابط من: الإعدادات ← التحديثات.

## المفتاح (مهم جداً)

- `.tauri-keys/zeroraf-updater.key` هو المفتاح الخاص، وهو غير مرفوع على GitHub (موجود في `.gitignore`). لا تشاركه مع أحد، واحتفظ بنسخة منه في مكان آمن خارج الجهاز.
- إذا ضاع المفتاح فلن تقبل النسخ المثبّتة أي تحديث جديد، وسيلزم تثبيت البرنامج من جديد يدوياً.
- المفتاح العام موجود داخل `src-tauri/tauri.conf.json`. لا تغيّره.

## خطوات كل تحديث

1. ارفع رقم الإصدار في `src-tauri/tauri.conf.json` و`src-tauri/Cargo.toml` و`package.json` (مثلاً 0.2.0 ← 0.2.1).
2. شغّل سكربت النشر من مجلد المشروع:
   ```powershell
   .\scripts\release.ps1 -Notes "ما الجديد في هذا الإصدار"
   ```
   يبني المثبّت موقّعاً، ويضع في `dist-installers` الملفات:
   `ZERORAF_X.Y.Z_x64-setup.exe` و`latest.json`.
3. ارفع الكود إلى GitHub (`git add -A`، ثم `git commit`، ثم `git push`).
4. في صفحة المستودع: **Releases ← Draft a new release**.
   - **Tag:** `vX.Y.Z` (نفس رقم الإصدار مع حرف v، مثل `v0.2.1`).
   - **الملفات:** أرفق الملفين `ZERORAF_X.Y.Z_x64-setup.exe` و`latest.json`.
   - انشر الإصدار (Publish release).

بعد النشر تصل النسخة الجديدة لكل المستخدمين تلقائياً عند تشغيل البرنامج.
