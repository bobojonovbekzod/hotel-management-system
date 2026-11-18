-- Oldindan bron: kelish sanasi aniq emas belgisi
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS "checkInTbd" BOOLEAN NOT NULL DEFAULT false;
