-- B2B, step 1: organizations become the owner of every row.
-- Every existing account gets a personal organization (personal = true) that it OWNS; its notes and
-- reminders move into it. Nothing is deleted. Back up the database before running this in production.

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('OWNER', 'ADMIN', 'MANAGER', 'MEMBER', 'VIEWER');

-- CreateEnum
CREATE TYPE "OrgStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'PENDING_DELETION');

-- CreateEnum
CREATE TYPE "ReminderStatus" AS ENUM ('PENDING', 'SENDING', 'SENT', 'FAILED', 'CANCELLED');

-- CreateTable
CREATE TABLE "Organization" (
    "id" TEXT NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "personal" BOOLEAN NOT NULL DEFAULT false,
    "status" "OrgStatus" NOT NULL DEFAULT 'ACTIVE',
    "timeZone" TEXT NOT NULL DEFAULT 'Africa/Tunis',
    "currency" VARCHAR(3) NOT NULL DEFAULT 'TND',
    "approvalThreshold" DECIMAL(12,3) NOT NULL DEFAULT 500,
    "deletionScheduledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Organization_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Member" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" "Role" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Member_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Invitation" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "role" "Role" NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "invitedById" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "acceptedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Invitation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrganizationKey" (
    "organizationId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "wrappedDek" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "retiredAt" TIMESTAMP(3),

    CONSTRAINT "OrganizationKey_pkey" PRIMARY KEY ("organizationId","version")
);

-- CreateTable
CREATE TABLE "AuditEvent" (
    "id" BIGSERIAL NOT NULL,
    "organizationId" TEXT NOT NULL,
    "actorId" TEXT,
    "action" VARCHAR(80) NOT NULL,
    "entity" VARCHAR(40) NOT NULL,
    "entityId" TEXT NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "ip" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Member_userId_idx" ON "Member"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "Member_organizationId_userId_key" ON "Member"("organizationId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "Invitation_tokenHash_key" ON "Invitation"("tokenHash");

-- CreateIndex
CREATE INDEX "Invitation_organizationId_email_idx" ON "Invitation"("organizationId", "email");

-- CreateIndex
CREATE INDEX "AuditEvent_organizationId_at_idx" ON "AuditEvent"("organizationId", "at");

-- CreateIndex
CREATE INDEX "AuditEvent_organizationId_entity_entityId_idx" ON "AuditEvent"("organizationId", "entity", "entityId");

-- AddForeignKey
ALTER TABLE "Member" ADD CONSTRAINT "Member_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Member" ADD CONSTRAINT "Member_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invitation" ADD CONSTRAINT "Invitation_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invitation" ADD CONSTRAINT "Invitation_invitedById_fkey" FOREIGN KEY ("invitedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationKey" ADD CONSTRAINT "OrganizationKey_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ── User: last organization (validated against Member on every request) ─────
ALTER TABLE "User" ADD COLUMN "lastOrganizationId" TEXT;

-- ── Backfill: one personal organization per existing account ────────────────
-- Deterministic ids, so the mapping user → personal organization needs no temporary table.
INSERT INTO "Organization" ("id", "name", "personal", "updatedAt")
SELECT 'p' || substr(md5('personal:' || u."id"), 1, 24), left(coalesce(nullif(u."name", ''), 'Personal') || ' (personal)', 120), true, now()
FROM "User" u;

INSERT INTO "Member" ("id", "organizationId", "userId", "role")
SELECT 'm' || substr(md5('member:' || u."id"), 1, 24), 'p' || substr(md5('personal:' || u."id"), 1, 24), u."id", 'OWNER'
FROM "User" u;

UPDATE "User" SET "lastOrganizationId" = 'p' || substr(md5('personal:' || "id"), 1, 24);

-- ── Note: owned by the organization, the user becomes the author ────────────
ALTER TABLE "Note" DROP CONSTRAINT "Note_userId_fkey";
DROP INDEX "Note_userId_category_archivedAt_idx";
DROP INDEX "Note_userId_dueAt_idx";
DROP INDEX "Note_userId_pinned_idx";
ALTER TABLE "Note" RENAME COLUMN "userId" TO "createdById";
ALTER TABLE "Note" ALTER COLUMN "createdById" DROP NOT NULL;
ALTER TABLE "Note" ADD COLUMN "organizationId" TEXT, ADD COLUMN "keyVersion" INTEGER;
UPDATE "Note" SET "organizationId" = 'p' || substr(md5('personal:' || "createdById"), 1, 24);
ALTER TABLE "Note" ALTER COLUMN "organizationId" SET NOT NULL;
CREATE INDEX "Note_organizationId_category_archivedAt_idx" ON "Note"("organizationId", "category", "archivedAt");
CREATE INDEX "Note_organizationId_dueAt_idx" ON "Note"("organizationId", "dueAt");
CREATE INDEX "Note_organizationId_pinned_idx" ON "Note"("organizationId", "pinned");
ALTER TABLE "Note" ADD CONSTRAINT "Note_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Note" ADD CONSTRAINT "Note_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ── Reminder: an outbox row per recipient, with a status ───────────────────
ALTER TABLE "Reminder" DROP CONSTRAINT "Reminder_userId_fkey";
DROP INDEX "Reminder_noteId_fireAt_key";
DROP INDEX "Reminder_sentAt_fireAt_idx";
DROP INDEX "Reminder_userId_idx";
ALTER TABLE "Reminder" RENAME COLUMN "userId" TO "recipientId";
ALTER TABLE "Reminder" ALTER COLUMN "noteId" DROP NOT NULL;
ALTER TABLE "Reminder"
  ADD COLUMN "organizationId" TEXT,
  ADD COLUMN "deadlineId" TEXT,
  ADD COLUMN "offsetDays" INTEGER,
  ADD COLUMN "status" "ReminderStatus" NOT NULL DEFAULT 'PENDING',
  ADD COLUMN "attempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "nextAttemptAt" TIMESTAMP(3),
  ADD COLUMN "claimedAt" TIMESTAMP(3),
  ADD COLUMN "lastError" VARCHAR(300);
UPDATE "Reminder" r SET "organizationId" = n."organizationId" FROM "Note" n WHERE n."id" = r."noteId";
UPDATE "Reminder" SET "status" = 'SENT', "attempts" = 1 WHERE "sentAt" IS NOT NULL;
ALTER TABLE "Reminder" ALTER COLUMN "organizationId" SET NOT NULL;
CREATE UNIQUE INDEX "Reminder_noteId_fireAt_recipientId_key" ON "Reminder"("noteId", "fireAt", "recipientId");
CREATE UNIQUE INDEX "Reminder_deadlineId_offsetDays_recipientId_key" ON "Reminder"("deadlineId", "offsetDays", "recipientId");
CREATE INDEX "Reminder_status_fireAt_idx" ON "Reminder"("status", "fireAt");
CREATE INDEX "Reminder_recipientId_idx" ON "Reminder"("recipientId");
CREATE INDEX "Reminder_organizationId_idx" ON "Reminder"("organizationId");
ALTER TABLE "Reminder" ADD CONSTRAINT "Reminder_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Reminder" ADD CONSTRAINT "Reminder_recipientId_fkey" FOREIGN KEY ("recipientId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
