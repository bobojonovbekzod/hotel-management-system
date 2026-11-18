-- Reklama bo'yicha ROI: lidga reklama ID si va Instagram suhbat manbasi jadvali (qo'lda bajariladi, mavjud ma'lumotga tegmaydi)
ALTER TABLE leads ADD COLUMN IF NOT EXISTS "adId" TEXT;
CREATE INDEX IF NOT EXISTS leads_adid_idx ON leads ("adId");
CREATE TABLE IF NOT EXISTS ig_referrals (
  id SERIAL PRIMARY KEY,
  "igUserId" TEXT NOT NULL UNIQUE,
  "adId" TEXT NOT NULL,
  "adTitle" TEXT,
  source TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
