-- Marketing (targetolog): reklamani boshqarish jurnali. Prisma modeli AdAction bilan mos.
CREATE TABLE IF NOT EXISTS ad_actions (
  id SERIAL PRIMARY KEY,
  "companyId" INTEGER NOT NULL,
  "userId" INTEGER NOT NULL,
  "userName" TEXT,
  action TEXT NOT NULL,
  level TEXT,
  "targetId" TEXT NOT NULL,
  "targetName" TEXT,
  "beforeData" JSONB,
  "afterData" JSONB,
  ok BOOLEAN NOT NULL DEFAULT true,
  error TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS ad_actions_createdat_idx ON ad_actions ("createdAt");
