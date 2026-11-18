-- Karusel uchun: yangi ustun (qo'lda bajariladi, mavjud ma'lumotga tegmaydi)
ALTER TABLE social_posts ADD COLUMN IF NOT EXISTS "mediaUrls" TEXT;
