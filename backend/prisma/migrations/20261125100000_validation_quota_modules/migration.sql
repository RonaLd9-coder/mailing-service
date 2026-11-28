-- Modules 15 et 16 : réservations atomiques de quotas et plafond global journalier.
CREATE TYPE "QuotaReservationState" AS ENUM ('CONSUMED', 'RELEASED');
CREATE TABLE "QuotaReservation" (
  "id" UUID NOT NULL,
  "messageId" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "day" DATE NOT NULL,
  "recipientCount" INTEGER NOT NULL,
  "state" "QuotaReservationState" NOT NULL DEFAULT 'CONSUMED',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "releasedAt" TIMESTAMP(3),
  CONSTRAINT "QuotaReservation_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "QuotaReservation_messageId_key" ON "QuotaReservation"("messageId");
CREATE INDEX "QuotaReservation_userId_day_idx" ON "QuotaReservation"("userId", "day");
CREATE INDEX "QuotaReservation_state_day_idx" ON "QuotaReservation"("state", "day");

CREATE TABLE "GlobalQuotaUsage" (
  "day" DATE NOT NULL,
  "recipientCount" INTEGER NOT NULL DEFAULT 0,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "GlobalQuotaUsage_pkey" PRIMARY KEY ("day")
);

-- Valeurs configurables initiales du plafond global et du fuseau horaire (UTC+3).
INSERT INTO "SystemSetting" ("key", "value", "updatedAt") VALUES
  ('globalEmailCap', '450'::jsonb, CURRENT_TIMESTAMP),
  ('quotaTimezoneOffsetMinutes', '180'::jsonb, CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;

ALTER TABLE "QuotaReservation"
  ADD CONSTRAINT "QuotaReservation_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "Message"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "QuotaReservation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
