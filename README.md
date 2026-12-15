# موعد (Maw3id) — نظام حجز مواعيد للعيادات والصالونات

نظام حجز مواعيد كامل: العميل يحجز من صفحة واحدة من غير تسجيل، وصاحب المكان يدير كل حاجة من لوحة إدارة محمية بكلمة سر.

Live: https://maw3id-five.vercel.app

![The live site](docs/screenshot.png)

## التقنيات (Tech Stack)

| الجزء | التقنية |
|---|---|
| الواجهة | React 18 + Vite (عربي RTL بالكامل) |
| الباك إند | Node.js + Express (REST API) |
| قاعدة البيانات | PostgreSQL (Neon في الإنتاج) عبر مكتبة pg، مع معاملات Transactions |
| الأمان | scrypt لتشفير كلمة السر، توكنات HMAC (زي JWT)، تحديد معدل الطلبات (Rate limiting)، ترويسات أمان |
| الاختبارات | node:test — 13 اختبار (وحدة + تكامل API) |

## المميزات

- **حجز بدون حساب**: العميل يختار الخدمة ← المختص ← اليوم ← الساعة، ويدخل اسمه ورقمه، وياخد كود حجز (MW-XXXXXX).
- **منع الحجز المزدوج**: إعادة فحص الميعاد داخل Transaction، فمستحيل شخصين ياخدوا نفس الميعاد حتى لو ضغطوا في نفس اللحظة.
- **مواعيد ذكية**: تتولّد من ساعات عمل كل مختص ومدة الخدمة، وتستبعد المواعيد المحجوزة والأوقات اللي فاتت النهاردة وأيام الإجازات.
- **إدارة الحجز للعميل**: استعلام وإلغاء بكود الحجز + رقم الموبايل.
- **لوحة إدارة** (`#/admin`): مواعيد اليوم، كل المواعيد مع فلترة، تأكيد/إتمام/إلغاء/لم يحضر، إدارة الخدمات (الاسم/المدة/السعر)، إدارة الفريق وأيام وساعات عمل كل واحد، قفل أيام (إجازات)، إحصائيات آخر 14 يوم (عدد + إيراد)، إعدادات المكان (الاسم، التليفون، الواتساب، الفترة بين المواعيد، مدة فتح الحجز)، وتغيير كلمة السر.
- **واتساب**: زر بعد الحجز يبعت تفاصيل الحجز لرقم واتساب المكان.

## التشغيل

يحتاج قاعدة Postgres — اضبطي `DATABASE_URL` الأول:

```bash
npm install
export DATABASE_URL=postgresql://user:pass@host/db
npm run build     # يبني واجهة React في dist/
npm start         # يشغّل السيرفر على http://localhost:3000
```

الجداول والبيانات التجريبية بتتعمل تلقائياً أول تشغيل.

الاختبارات (تحتاج قاعدة تجريبية منفصلة — الجداول بتتمسح فيها):

```bash
TEST_DATABASE_URL=postgresql://user:pass@host/testdb npm test
```

## دخول الإدارة

- المستخدم: `admin`
- كلمة السر بتتحدد من `ADMIN_PASSWORD` في الـ environment أول تشغيل. لو المتغير مش موجود
  والـ database جديدة، لوحة الإدارة بتفضل مقفولة لحد ما تحطيه وتعيدي التشغيل.
- بعد ما تدخلي، غيّريها من صفحة الإعدادات في لوحة الإدارة.

## متغيرات البيئة

| متغير | الوظيفة | الافتراضي |
|---|---|---|
| `PORT` | منفذ السيرفر | 3000 |
| `DATABASE_URL` | رابط قاعدة Postgres (مطلوب) | — |
| `APP_SECRET` | سر توقيع التوكنات (ثبّتيه في الإنتاج) | عشوائي عند كل تشغيل |
| `BIZ_TZ` | توقيت المكان (لحساب "اليوم" والمواعيد الفائتة) | Africa/Cairo |

## النشر على Vercel + Neon

المشروع جاهز للنشر: `api/index.js` هو السيرفرless function اللي بتخدم كل `/api/*`، و`vercel.json` بيبني الواجهة ويوجّه الطلبات. اربطي الريبو بمشروع Vercel واضبطي متغير `DATABASE_URL` (رابط Neon pooled) — البيانات بتفضل محفوظة في Postgres بين كل النشرات.

## هيكل المشروع

```
server/src/
  index.js          نقطة الدخول: Express + تقديم الواجهة المبنية
  db.js             إنشاء الجداول + بيانات تجريبية (Seed)
  auth.js           scrypt + توكنات HMAC + Rate limiter
  slots.js          منطق توليد المواعيد والتعارض (دوال نقية قابلة للاختبار)
  routes-public.js  API العام: الخدمات، الفريق، المواعيد المتاحة، الحجز، الاستعلام، الإلغاء
  routes-admin.js   API الإدارة: دخول، لوحة اليوم، إدارة الحجوزات والخدمات والفريق والإجازات والإعدادات
client/src/
  App.jsx           التوجيه (hash routing) + الهيكل العام
  api.js            عميل fetch لكل الـ endpoints
  pages/Book.jsx    خطوات الحجز الخمس
  pages/Manage.jsx  استعلام وإلغاء العميل
  pages/Admin.jsx   لوحة الإدارة (7 تبويبات)
tests/
  slots.test.js     اختبارات وحدة لمنطق المواعيد
  api.test.js       اختبارات تكامل لكل مسارات الـ API
```

## نقاط تتكلمي عنها في المقابلات

- **منع الحجز المزدوج**: الفحص والإدراج داخل Transaction واحدة في Postgres، فحتى مع طلبين متزامنين واحد بس اللي بينجح.
- **كلمة السر لا تُخزن نصياً**: scrypt مع salt عشوائي لكل مستخدم، ومقارنة بـ timingSafeEqual ضد هجمات التوقيت.
- **توكنات الجلسة**: توقيع HMAC-SHA256 بسرّ في السيرفر، مع تاريخ انتهاء، بدون مكتبات خارجية — نفس فكرة JWT.
- **Rate limiting**: حماية تسجيل الدخول (10 محاولات/10 دقائق) وإنشاء الحجوزات (20/10 دقائق) لكل IP.
- **فصل المنطق عن الإطار**: توليد المواعيد دوال نقية في `slots.js` مختبرة بدون سيرفر.
- **التحقق مرتين**: في الواجهة (تجربة المستخدم) وفي الـ API (الأمان الحقيقي).

## AI booking assistant

A chat widget ("مساعد الحجز") on the public pages books appointments from Egyptian-Arabic text
(e.g. «عايزة كشف بكرة بعد العصر»). It works in two modes through `POST /api/assistant`:

- Without a key: a built-in rule-based Arabic parser (no cost, no external calls).
- With `GEMINI_API_KEY` set (free Google AI Studio key): Gemini function calling over the same
  slot and booking functions. Optional `GEMINI_MODEL` (default `gemini-2.5-flash`).

Both modes book only through the same transaction as the website form, so double-booking is impossible.

## Tests

```bash
npm test
```

The suite covers slot generation (working hours, breaks, blocked days, existing bookings) and the API routes end to end against a test database. It needs `TEST_DATABASE_URL`, because the tests wipe the tables they use.

## Architecture

![Architecture](docs/architecture.png)

## How this was built

I chose the idea, wrote the requirements and decided what shipped.
An AI assistant wrote a large part of the code with me, including most of the first drafts.
I reviewed every file, ran the app and the tests, and fixed what broke.
When something did not match what I wanted, I changed it or had it redone.
The limits above are things I ran into while testing, not guesses.
