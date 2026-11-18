# HotelBase — Loyiha xaritasi

> 2026-10-27 holatiga ko'ra butun kod (backend ~17k, frontend ~35k, kitchen ~3k qator) o'qib chiqilgan.
> Bu hujjat README'ni to'ldiradi: README'da yozilgan narsalar emas, **kodda haqiqatan qanday ishlashi** yozilgan.
> Hujjatda hech qanday parol, token yoki kalit yo'q.

---

## 1. Umumiy arxitektura

```
Brauzer (React SPA) ──► nginx (hotelbase.uz, 443)
                          ├─ /            → /var/www/hotelbase/html (frontend build)
                          ├─ /api, /uploads, /socket.io → Node backend (port 5001, pm2: hotel-backend)
                          ├─ /kitchen/    → Yunusobod Kitchen POS (pm2: yunusobod-kitchen)
                          └─ /sip-ws      → Asterisk WebSocket (operator brauzer-telefoni)

Backend ──► PostgreSQL (localhost:5432, Prisma)
        ──► Asterisk PBX (89.126.208.59) — SSH orqali: audio yozuvlar, CDR
        ──► Gemini / OpenAI — AI CFO, Instagram bot, mehmon tarjimasi, TTS/STT
        ──► Meta Graph API — Instagram Direct, Lead Ads
        ──► Telegram — JobBot (vakansiya), xodimlar guruhiga xabar
Filial kompyuteri (local-agent, Windows .exe) ──socket /agent──► backend ──► Hikvision Face ID
```

- **Server vaqt mintaqasi:** Asia/Tashkent.
- **Backend porti:** 5001 (README'da 5000 deb yozilgan). Firewall o'chiq, port internetga ochiq.
- **Deploy:** serverdagi git birinchi commit'da qotib qolgan. Fayllar to'g'ridan-to'g'ri nusxalanadi, `git pull` ishlamaydi.
- **Multi-tenant:** barcha jadvallarda `companyId` bor. `superadmin` kompaniyalarni boshqaradi. Family Hotel `companyId = 1`.

## 2. Texnologiyalar (haqiqiy)

| Qism | Texnologiya |
|---|---|
| Backend | Node.js (CommonJS), Express 5, Prisma 6, PostgreSQL, Socket.IO 4, node-cron, multer |
| AI | Gemini REST (AI CFO, mehmon tarjimasi), OpenAI `gpt-4o-mini` (Instagram Direct boti), OpenAI TTS |
| Frontend | React 18, Vite 5, **React Router 7**, Tailwind 3, Recharts, framer-motion, lucide-react, sip.js |
| Holat | Context API (`AuthContext`, `ThemeContext`, `SipContext`) + localStorage. **Redux yo'q** (README'da noto'g'ri) |
| Kitchen | Express 4 + `pg` (alohida jadvallar), PIN orqali kirish |

## 3. Rollar

`Role` enum: `superadmin, owner, director, supervisor, admin, cleaner, operator, investor`.

- `hr` roli kodda ko'p joyda ishlatilgan, lekin enum'da yo'q, ya'ni hech kimga berib bo'lmaydi.
- Yangi rol qo'shish uchun **baza migratsiyasi** kerak, chunki `ALTER TYPE "Role" ADD VALUE` bajariladi.

| Rol | Bosh sahifa | Asosiy imkoniyatlar |
|---|---|---|
| owner | `/owner/dashboard` | Hamma narsa + AI CFO (suzuvchi vidjet va `/owner/ai-assistant`) |
| director | `/director/dashboard` | O'z filiali: qabulxona, kassa, xarajat, oylik, HR, nazorat, ombor so'rovi |
| supervisor | `/supervisor/dashboard` | Owner dashboard'ining nusxasi + admin sahifalari |
| admin | `/admin/front-desk` | Qabulxona, smena, xarajat, davomat, kvitansiya, mehmon so'rovlari |
| cleaner | `/cleaner/dashboard` | Tozalash vazifalari (oldin/keyin rasm), davomat rasmi |
| operator | `/operator/statistics` | Lidlar voronkasi, qo'ng'iroqlar (SIP), xonalar |
| investor | `/investor/dashboard` | Biriktirilgan filiallar foydasi va ulushi |
| superadmin | `/superadmin/companies` | Kompaniyalar, obuna |

## 4. Ma'lumotlar modeli (31 model)

- **Tuzilma:** `Company` → `Branch` → `Room` (`RoomCategory`), `User`.
- **Mehmonxona:**
  - `Guest`, `Booking` (`BookingGuest`, `Payment`), `Receipt`.
  - `Booking.status`: `active`, `checked_out`, `cancelled`, `reserved`.
  - `bookingType`: `daily`, `hostel`, `monthly`.
- **Kassa:**
  - `Shift`: `totalIncome` va `totalBookings` hisoblagichlari, `hasIssue`, `issueResolvedBy`.
  - `Expense`: `ExpenseCategory` bilan, `paymentSource`, `isCompanyExpense`.
- **HR:**
  - `PayrollTransaction`: `advance`, `penalty`, `bonus`, `salary_payment`, `shift_earnings`.
  - `UserSalaryHistory`: oyma-oy stavka.
  - `Attendance`, `Device` (Hikvision), `Candidate` (JobBot).
- **Tozalash va vazifalar:** `CleaningTask`, `Task` (Jira'ga o'xshash), `Notification`.
- **Ombor:** `InventoryCategory`, `InventoryProduct`, `InventoryBatch`, `InventoryRequest`, `InventoryTransaction`.
- **Marketing:**
  - `Lead`: `stage` qiymatlari `new, no_answer, info_given, booked, sold, deferred, repeat_sale, rejected, not_our_cat, expired`.
  - `LeadCallLog`.
- **Mehmon portali:** `GuestRequest`, `GuestChatMessage`, `GuestFeedback`.

Muhim eslatmalar:
- Pul summalari `Float` turida saqlanadi. Yaxlitlash xatolari bo'lishi mumkin, oylik 100 so'mgacha yaxlitlanadi.
- `Lead` bilan `Booking` o'rtasida bog'lanish yo'q. Lid daromadi (`revenue`) operator tomonidan qo'lda kiritiladi.
- `migrations/` papkasida faqat `init` migratsiyasi bor, sxema esa ancha o'zgargan. Ehtimol `prisma db push` ishlatilgan. Shuning uchun README'dagi `prisma migrate deploy` buyrug'iga ishonib bo'lmaydi.

## 5. Backend modullari (`/api/...`)

| Yo'l | Fayl | Vazifasi |
|---|---|---|
| `auth` | auth.js | login (username yoki telefon), `me`, parol almashtirish. JWT 7 kun |
| `branches`, `rooms`, `room-categories` | | Filial va xonalar, xona holati |
| `bookings` | bookings.js | Check-in, bron, to'lov, jarima, uzaytirish, mehmon qo'shish, xona ko'chirish, check-out, bekor qilish |
| `guests` | guests.js | Mehmon qidirish, faol bronni tekshirish |
| `shifts` | shifts.js | Smena ochish/yopish, smena muammolari |
| `expenses`, `expense-categories` | | Xarajatlar, **`/marketing-roi`** (marketing xarajati → lid → daromad) |
| `transactions` | transactions.js | Kassa: kirim-chiqim jurnali, to'lovni tahrirlash |
| `dashboard` | dashboard.js | `/summary` (owner/director), `/admin` (admin oyligi) |
| `payroll` | payroll.js | Oylik hisob, director KPI, tranzaksiyalar |
| `users`, `profile` | | Xodimlar, rasm (Face ID), HR statistikasi |
| `attendance` | attendance.js | Hikvision webhook, veb-kamera, Telegram rasm, oylik tabel (cleaner) |
| `devices` | devices.js | Hikvision qurilmalari |
| `cleaning-tasks` | cleaningTasks.js | Tozalash so'rovi → boshlash/tugatish (rasm bilan) |
| `tasks`, `notifications` | | Vazifalar va bildirishnomalar |
| `inventory`, `inventory/requests` | | Bosh ombor, filialga transfer, so'rovlarni tasdiqlash |
| `leads` | leads.js | Meta Lead Ads webhook, CRM, KPI, Asterisk qo'ng'iroqlar tarixi |
| `candidates` | candidates.js | JobBot nomzodlari |
| `investor` | investor.js | Investor dashboard |
| `guest`, `guest-requests` | guestPortal.js | QR portal: ma'lumot, so'rov, AI chat, tarjima, baho. Admin javoblari |
| `instagram` | instagramWebhook.js | Instagram Direct webhook → `aiService` |
| `receipts` | receipts.js | Kvitansiyalar (yuridik shaxs nomidan) |
| `reports` | reports.js | Xonalar faolligi tahlili |
| `companies` | companies.js | Superadmin: kompaniyalar |
| `ai-voice` | aiVoice.js | AI CFO: chat (SSE stream), TTS, qo'ng'iroq, PBX `turn` |
| `recordings/*` | server.js | Asterisk'dan SSH orqali audio olish (keshlab) |

**Servislar:**
- `voiceAssistantService.js` — AI CFO: tool'lar, fast-path, Kirill/Lotin, TTS.
- `aiService.js` — Instagram boti: eng yaqin filial, filial rasmlari, lokatsiya, operator takeover 15 daqiqa, lid saqlash.
- `geminiService.js` — mehmon tarjimasi va konsyerj.
- `hikvision.js` — Face ID.

**Botlar:**
- `jobBot.js` — admin va tozalovchi vakansiyalari uchun test-intervyu.
- `telegramBot.js` — o'chirilgan (stub).

**Cron:**
- `autoCheckout` — har daqiqada ishlaydi. Muddati o'tgan, oylik bo'lmagan va **qarzsiz** bronlarni chiqaradi, xonani `cleaning` holatiga o'tkazadi.
- `cleanImages` — har kuni 02:00 da ishlaydi. Tozalash rasmlarini 5 kundan keyin o'chiradi.

## 6. Biznes qoidalari (kodda qanday ishlaydi)

**Biznes kuni**
- `dashboard` va xarajatlar: **08:00** dan boshlanadi.
- `transactions`: **06:00** dan boshlanadi.
- Shuning uchun ikki sahifadagi raqamlar bir-biriga mos kelmasligi mumkin.

**Smena**
- Filialda bir vaqtda faqat bitta faol smena bo'ladi.
- Muddati o'tgan kunlik bron qolsa, smenani yopib bo'lmaydi.
- Inkassatsiya summasini saqlaydigan maydon **yo'q** (README'da bor deb yozilgan).

**Check-in**
- Bir mehmonning ikkinchi faol broni telefon raqamining oxirgi 7 raqami yoki pasport bo'yicha bloklanadi.
- `hostel` turidagi bronda xona sig'imi tekshiriladi.
- `shiftType`: soat 8–19 oralig'ida `morning`, qolgan vaqtda `night`.

**To'lov**
- Har bir to'lov `Payment` ga yoziladi va faol smenaning `totalIncome` qiymatiga qo'shiladi.
- `monthly` bronda `periodEnd` kelsa, `totalPrice` qiymatiga `monthlyFee` qo'shiladi.

**Oylik**
- `salaryType` turlari: `static`, `per_shift`, `per_room`.
- Admin KPI filialning `adminKpiTiers` sozlamasidan olinadi.
- Kunlar davomat orqali, xonalar `CleaningTask` orqali hisoblanadi.
- `advance` va `salary_payment` avtomatik ravishda "Xodimlar maoshi" xarajati sifatida yoziladi. `penalty` xarajatga kirmaydi.
- Tranzaksiya o'chirilganda unga tegishli xarajat **taxminiy moslik** bo'yicha topilib o'chiriladi (summa, sana, tavsif). Ular o'rtasida to'g'ridan-to'g'ri bog'lanish yo'q.

**Lidlar**
- Manbalar: Meta Lead Ads webhook, Instagram Direct boti (`saveLead`), operator qo'lda kiritadi.
- "Sotilgan" hisoblanadigan bosqichlar: `booked`, `sold`, `repeat_sale`.

## 7. Frontend tuzilishi

- `App.jsx`: barcha route'lar shu yerda, `ProtectedRoute` + `allowedRoles` orqali himoyalangan, sahifalar lazy yuklanadi.
- `components/Layout.jsx`: rolga qarab menyu chiqaradi.
  - owner va director uchun guruhlangan menyu: `ownerNavGroups`, `directorNavGroups`.
  - Qolgan rollar uchun oddiy ro'yxat: `adminNav`, `supervisorNav`, `operatorNav`, `investorNav`, `hrNav`, `superadminNav`.
- `lib/api.js`: axios, `/api` manzili, token `localStorage.hotel_token` dan olinadi. 401 javobida avtomatik logout qilinadi.
- **Ochiq (login'siz) sahifalar:**
  - `/room/:branchId/:roomNumber` — mehmon portali.
  - `/guest-links`.
  - `/privacy`.
  - Telegram kamera sahifasi.
- **AI chat namunasi:** `pages/owner/AIAssistantPage.jsx`.
  - `fetch('/api/ai-voice/chat-stream')` orqali SSE oqimini o'qiydi.
  - Xabarlar localStorage'da saqlanadi.
  - Marketing paneli uchun shu sahifa asos qilib olinadi.

## 8. Real vaqt (Socket.IO)

- Frontend `join-branch` hodisasi bilan `branch-<id>` xonasiga qo'shiladi.
- Backend quyidagi hodisalarni yuboradi:
  - `booking-created`, `booking-checked-out`, `booking-extended`, `room-status-changed`;
  - `cleaning-task-*`, `task_*`;
  - `new_lead_received`, `lead_updated`;
  - `new_guest_request`, `guest_chat_message`, `new_guest_feedback`.
- Alohida `/agent` namespace bor, filiallardagi local-agent kompyuterlari shunga ulanadi.

## 9. Topilgan muammolar (muhimlik bo'yicha)

### 🔴 Kritik
1. **Kodda ochiq sirlar** (va ular git tarixida GitHub'da turibdi):
   - Asterisk root paroli: `server.js` da 2 marta, `leads.js` da 2 marta, `voiceAssistantService.js` da yashirilgan holda.
   - CDR MySQL paroli.
   - JobBot Telegram tokeni.
   - Agent tokenining zaxira qiymati.
   - Webhook verify token'ining standart qiymati.
   - `backend/.env` va `frontend/.env` git'da kuzatiladi.
2. **`/api/recordings/list` va `/api/recordings/fetch` himoyasiz.** Istalgan odam telefon raqami bo'yicha qo'ng'iroq yozuvlarini ro'yxatlab, yuklab olishi mumkin.
3. **Direktor `owner` yoki `superadmin` yarata oladi.** `POST/PUT /api/users` da rol cheklovi yo'q.
4. **Kitchen API to'liq ochiq.** `hotelbase.uz/kitchen/api/stats/balance` login'siz 200 qaytaradi. Buyurtmalar va to'lovlar (payouts) ham ochiq, token hech qayerda tekshirilmaydi. Standart PIN'lar kodda yozilgan.
5. **Login'siz davomat va tozalashni soxtalashtirish mumkin.**
   - `POST /attendance/bot-photo`, `/cleaning-tasks/bot-start` va `/cleaning-tasks/bot-finish` istalgan `userId` nomidan ishlaydi. Hikvision `/attendance/webhook` ham himoyasiz.
   - Natijada oylik (`per_room` va `per_shift`) sun'iy oshirilishi mumkin.

### 🟠 Yuqori
6. `GET /dashboard/summary`: `cleaner`, `operator`, `investor` va `supervisor` rollari butun kompaniyaning moliyasini ko'radi.
7. `PATCH/DELETE /leads/:id`: istalgan login qilgan xodim istalgan lidni o'zgartira yoki o'chira oladi, kompaniya tekshiruvi ham yo'q.
8. `DELETE /receipts/:id`: rol va kompaniya tekshiruvisiz ishlaydi.
9. `POST /bookings/:id/payments`: **manfiy summa** qabul qilinadi, bu smena kassasini kamaytirib yuboradi. Bron qaysi kompaniyaga tegishli ekani ham tekshirilmaydi.
10. Instagram webhook `X-Hub-Signature-256` imzosini tekshirmaydi.

### 🟡 O'rta
11. `GET /payroll/:userId`: har bir xodim hamkasbining oylik tarixini ko'ra oladi.
12. `PUT /shifts/:id/close`: istalgan admin boshqa adminning smenasini yopa oladi.
13. Mehmon portalidagi admin endpoint'lari (`status`, `chat/:sessionId`) kompaniya bo'yicha cheklanmagan.
14. Socket.IO'da avtorizatsiya yo'q: istalgan odam istalgan filial xonasiga ulanib, bron hodisalarini olishi mumkin.
15. Login'da urinishlar soni cheklanmagan. Xato xabarlari esa login mavjudligini oshkor qiladi.
16. Bron yaratish tranzaksiya ichida bajarilmaydi: bir xonaga bir vaqtda ikki bron tushishi mumkin. Xona kompaniya bo'yicha tekshirilmaydi.

### 🐞 Xatolar va nomuvofiqliklar
17. `owner/RoomsPage` va `OperatorRoomsPage` `booking_created`, `check_in`, `check_out`, `room_updated` hodisalarini kutadi, lekin backend ularni yubormaydi. Bu sahifalar xonaga ham qo'shilmaydi, shuning uchun **jonli yangilanmaydi**.
18. `new_notification` hodisasini hech kim yubormaydi. Bildirishnoma qo'ng'irog'i faqat sahifa yuklanganda yangilanadi.
19. Biznes kuni chegarasi har xil: 06:00 va 08:00 (6-bo'limga qarang).
20. `PUT /bookings/:id/extend` ikki marta e'lon qilingan, ikkinchisi hech qachon ishlamaydi. `/superadmin/companies` route'i ham ikki marta e'lon qilingan.
21. Supervisor menyusidagi `/supervisor/attendance` route'i mavjud emas, bosilganda login sahifasiga qaytaradi.
22. `hr` roli enum'da yo'q (3-bo'limga qarang).
23. AI CFO sahifasidagi "avtomatik rejalar" (22:00 hisobot qo'ng'irog'i) faqat brauzer xotirasida saqlanadi. Backend'da ularni ishga tushiradigan kod yo'q.
24. README'dagi noto'g'ri ma'lumotlar: Redux, React Router 6, Instagram boti uchun Gemini, port 5000, `git pull` orqali deploy, inkassatsiya.

## 10. Marketer roli va agentlar uchun tayyor poydevor

- `GET /expenses/marketing-roi`: marketing xarajati, lidlar, sotuv, ROMI, CAC, kanal va filial bo'yicha. Hozircha owner va director uchun.
- `Lead` + `/leads/stats`: lidlar voronkasi va KPI.
- `AIAssistantPage` va `aiVoice` chat-stream: agent chati uchun tayyor UI va SSE namunasi.
- `aiService.js`: Meta Graph API bilan ishlash namunasi (Direct xabar va rasm yuborish).
- `branch_photos/` va `aiService` ichidagi `BRANCH_LOCATIONS` / `BRANCH_PHOTO_COUNTS`: filial rasmlari va manzillari.
- Meta tokenida yetishmayotgan ruxsatlar: `instagram_content_publish`, `instagram_manage_comments`, `instagram_manage_insights`, `ads_read`, `ads_management`.
- Kerakli o'zgarishlar:
  - `Role` enum'ga `marketer` qo'shish (migratsiya).
  - `Lead` ga `bookingId` qo'shish, shunda attributsiya avtomatik bo'ladi.
  - Agent natijalari uchun alohida jadval (tasdiqlash navbati).

## 11. Yunusobod Kitchen (oshxona POS)

`/root/yunusobod-kitchen` (pm2: `yunusobod-kitchen`, port 5008, nginx `/kitchen/`). Alohida PostgreSQL bazasi `yunusobod_kitchen`, Prisma yo'q, toza `pg`.

**Biznes modeli (konsignatsiya):** egasi tovarni tannarxda sotuvchiga topshiradi (`supplies`) → sotuvchi sotadi (`orders`) → egasiga pul topshiradi (`payouts`). Sotuvchi qarzi = jami topshirilgan tovar tannarxi − jami topshirilgan pul (sotilmagan tovar ham qarzga kiradi).

**Jadvallar:** `categories`, `products` (cost_price, selling_price, stock_quantity), `supplies`, `orders` + `order_items`, `payouts`, `audit_logs`.

**Rollar:** PIN orqali — `owner` (kirim, pul qabul, mahsulot tahriri, balans) va `seller` (kassa). 2026-10-27 dan imzolangan token (`src/middleware/auth.js`).

**Mini-ilova:** `public/app.js` + `index.html` (vanilla JS, Telegram WebApp). Sotuvchi savatda narxni erkin o'zgartira oladi (ataylab qilingan funksiya).

**Telegram bot** (`src/bot.js`): `/start` (ilovani ochish tugmasi), `/balans` (hisobot).

**Kamchiliklar:**
- `/balans` va "Joriy balans" tugmasi chat ID tekshirmaydi — botni topgan har kim moliyaviy hisobotni oladi.
- ~~Chek raqami tasodifiy 4 xonali son edi va to'qnashardi~~ — 2026-10-28 tuzatildi: `OSH-YYYYMMDD-<id, 5 xona>` (Toshkent sanasi).
- Kirimda mavjud mahsulotning `selling_price` i tannarxga tenglashtirib yuboriladi (`supplies.js`).
- Server tomonda qoldiq tekshirilmaydi — `stock_quantity` manfiy bo'lishi mumkin; narx ham faqat mijoz tomonda.
- Savdoni bekor qilish/qaytarish yo'q.
- `db.js` da zaxira `DATABASE_URL` ichida parol bor.
- Sotuvchi nomi doim "Universal Sotuvchi", bir nechta sotuvchi ajratilmaydi.
