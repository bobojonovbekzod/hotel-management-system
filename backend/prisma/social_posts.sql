-- Marketing (SMM) 2-bosqich: Instagram post qoralamalari jadvali. Prisma modeli SocialPost bilan mos.
CREATE TABLE IF NOT EXISTS social_posts (
  id SERIAL PRIMARY KEY,
  "companyId" INTEGER NOT NULL,
  "createdById" INTEGER NOT NULL,
  "createdByName" TEXT,
  "approvedById" INTEGER,
  "approvedByName" TEXT,
  format TEXT NOT NULL DEFAULT 'IMAGE',
  caption TEXT NOT NULL DEFAULT '',
  "mediaUrl" TEXT,
  status TEXT NOT NULL DEFAULT 'draft',
  "scheduledAt" TIMESTAMP(3),
  "approvedAt" TIMESTAMP(3),
  "publishedAt" TIMESTAMP(3),
  "igMediaId" TEXT,
  permalink TEXT,
  error TEXT,
  source TEXT NOT NULL DEFAULT 'manual',
  "ideaTitle" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX IF NOT EXISTS social_posts_status_scheduledat_idx ON social_posts (status, "scheduledAt");
