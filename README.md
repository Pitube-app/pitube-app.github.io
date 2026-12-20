# PiTube

تطبيق مشاركة فيديوهات مبني باستخدام React و TypeScript و Vite و Supabase، مع دعم مبدئي للتعرف على حساب Pi Network داخل Pi Browser.

## قبل التشغيل

1. أنشئ مشروعاً في Supabase.
2. افتح SQL Editor وشغّل محتوى `supabase/setup.sql`.
3. من Supabase > Project Settings > API انسخ Project URL ومفتاح `anon` أو `publishable` فقط.
4. أنشئ ملفاً باسم `.env` في جذر المشروع، وانسخ إليه:

```env
VITE_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_PUBLIC_ANON_OR_PUBLISHABLE_KEY
VITE_PI_SANDBOX=true
```

لا تضع `service_role` أو أي مفتاح سري داخل ملفات الواجهة أو GitHub.

## التشغيل على الكمبيوتر

```bash
npm install
npm run dev
```

## البناء

```bash
npm run build
```

## النشر على GitHub Pages

- تأكد أن اسم المستودع `PiTube` أو عدّل `base` في `vite.config.ts` ليتطابق مع اسم المستودع.
- في GitHub افتح Settings > Secrets and variables > Actions وأضف:
  - `VITE_SUPABASE_URL`
  - `VITE_SUPABASE_ANON_KEY`
- افتح Settings > Pages واختر GitHub Actions كمصدر النشر.
- ارفع الملفات إلى فرع `main`. سير العمل في `.github/workflows/deploy.yml` سيبني الموقع وينشره.

## ملاحظات مهمة

- تسجيل الدخول بالبريد الإلكتروني يستخدم Supabase Auth.
- زر Pi Network يستدعي Pi SDK ويتعرف على اسم مستخدم Pi. هذا وحده لا ينشئ جلسة Supabase، لذلك رفع الفيديو حالياً يتطلب تسجيل الدخول بالبريد الإلكتروني.
- ربط Pi Login بمصادقة Supabase بشكل آمن يحتاج إلى خادم/Edge Function يتحقق من Pi access token؛ لا تضع مفاتيح الخادم السرية في المتصفح.
- الرفع الحالي مضبوط على 500MB في الواجهة، لكن حدود Supabase الفعلية تعتمد على إعدادات المشروع والخطة.
- التصنيفات في هذه النسخة تعتمد على وجود وسم مثل `#رياضة` داخل وصف الفيديو.
