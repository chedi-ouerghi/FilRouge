-- B2B, step 2: the equipment registry (FilRouge Pro) and its workflow tables.

-- CreateEnum
CREATE TYPE "AssetStatus" AS ENUM ('DRAFT', 'PENDING_REVIEW', 'IN_SERVICE', 'BROKEN', 'IN_REPAIR', 'RETIRED');

-- CreateEnum
CREATE TYPE "CoverageKind" AS ENUM ('WARRANTY', 'MAINTENANCE', 'INSURANCE', 'INSPECTION');

-- CreateEnum
CREATE TYPE "CoverageStatus" AS ENUM ('PROPOSED', 'ACTIVE', 'TERMINATED');

-- CreateEnum
CREATE TYPE "DeadlineKind" AS ENUM ('COVERAGE_END', 'NOTICE', 'CUSTOM');

-- CreateEnum
CREATE TYPE "DeadlineStatus" AS ENUM ('PLANNED', 'HANDLED', 'POSTPONED', 'EXPIRED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "InterventionStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'AT_VENDOR', 'RESOLVED', 'CLOSED');

-- CreateEnum
CREATE TYPE "DocumentKind" AS ENUM ('INVOICE', 'WARRANTY', 'REPORT', 'OTHER');

-- CreateTable
CREATE TABLE "Site" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "address" VARCHAR(300),
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Site_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Asset" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "siteId" TEXT,
    "ownerId" TEXT,
    "name" VARCHAR(200) NOT NULL,
    "reference" VARCHAR(80),
    "serialNumber" VARCHAR(80),
    "supplier" VARCHAR(120),
    "purchaseDate" DATE,
    "status" "AssetStatus" NOT NULL DEFAULT 'DRAFT',
    "notesEnc" BYTEA,
    "keyVersion" INTEGER,
    "sourceNoteId" TEXT,
    "createdById" TEXT,
    "retiredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Asset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Coverage" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "kind" "CoverageKind" NOT NULL,
    "provider" VARCHAR(120),
    "contractRef" VARCHAR(80),
    "startsOn" DATE NOT NULL,
    "endsOn" DATE NOT NULL,
    "noticeDays" INTEGER NOT NULL DEFAULT 0,
    "status" "CoverageStatus" NOT NULL DEFAULT 'PROPOSED',
    "proposedByParser" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Coverage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Deadline" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "coverageId" TEXT,
    "kind" "DeadlineKind" NOT NULL,
    "label" VARCHAR(200) NOT NULL,
    "dueOn" DATE NOT NULL,
    "status" "DeadlineStatus" NOT NULL DEFAULT 'PLANNED',
    "reason" VARCHAR(500),
    "handledById" TEXT,
    "handledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Deadline_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InterventionRequest" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "requesterId" TEXT,
    "title" VARCHAR(200) NOT NULL,
    "descriptionEnc" BYTEA,
    "keyVersion" INTEGER,
    "failureDate" DATE NOT NULL,
    "estimatedCost" DECIMAL(12,3),
    "actualCost" DECIMAL(12,3),
    "status" "InterventionStatus" NOT NULL DEFAULT 'DRAFT',
    "coveredById" TEXT,
    "underCoverage" BOOLEAN,
    "autoApproved" BOOLEAN NOT NULL DEFAULT false,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" VARCHAR(500),
    "submittedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InterventionRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Document" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "assetId" TEXT,
    "interventionId" TEXT,
    "kind" "DocumentKind" NOT NULL,
    "filename" VARCHAR(200) NOT NULL,
    "mimeType" VARCHAR(100) NOT NULL,
    "size" INTEGER NOT NULL,
    "contentEnc" BYTEA NOT NULL,
    "keyVersion" INTEGER NOT NULL,
    "uploadedById" TEXT,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Document_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Site_organizationId_name_key" ON "Site"("organizationId", "name");

-- CreateIndex
CREATE INDEX "Asset_organizationId_status_idx" ON "Asset"("organizationId", "status");

-- CreateIndex
CREATE INDEX "Asset_organizationId_reference_idx" ON "Asset"("organizationId", "reference");

-- CreateIndex
CREATE INDEX "Asset_organizationId_serialNumber_idx" ON "Asset"("organizationId", "serialNumber");

-- CreateIndex
CREATE INDEX "Coverage_organizationId_assetId_idx" ON "Coverage"("organizationId", "assetId");

-- CreateIndex
CREATE INDEX "Coverage_organizationId_endsOn_idx" ON "Coverage"("organizationId", "endsOn");

-- CreateIndex
CREATE INDEX "Deadline_organizationId_status_dueOn_idx" ON "Deadline"("organizationId", "status", "dueOn");

-- CreateIndex
CREATE INDEX "InterventionRequest_organizationId_status_idx" ON "InterventionRequest"("organizationId", "status");

-- CreateIndex
CREATE INDEX "InterventionRequest_organizationId_assetId_idx" ON "InterventionRequest"("organizationId", "assetId");

-- CreateIndex
CREATE INDEX "Document_organizationId_interventionId_idx" ON "Document"("organizationId", "interventionId");

-- CreateIndex
CREATE INDEX "Document_organizationId_assetId_idx" ON "Document"("organizationId", "assetId");

-- AddForeignKey
ALTER TABLE "Site" ADD CONSTRAINT "Site_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Coverage" ADD CONSTRAINT "Coverage_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Coverage" ADD CONSTRAINT "Coverage_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Deadline" ADD CONSTRAINT "Deadline_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Deadline" ADD CONSTRAINT "Deadline_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Deadline" ADD CONSTRAINT "Deadline_coverageId_fkey" FOREIGN KEY ("coverageId") REFERENCES "Coverage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InterventionRequest" ADD CONSTRAINT "InterventionRequest_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InterventionRequest" ADD CONSTRAINT "InterventionRequest_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InterventionRequest" ADD CONSTRAINT "InterventionRequest_requesterId_fkey" FOREIGN KEY ("requesterId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InterventionRequest" ADD CONSTRAINT "InterventionRequest_coveredById_fkey" FOREIGN KEY ("coveredById") REFERENCES "Coverage"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_interventionId_fkey" FOREIGN KEY ("interventionId") REFERENCES "InterventionRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reminder" ADD CONSTRAINT "Reminder_deadlineId_fkey" FOREIGN KEY ("deadlineId") REFERENCES "Deadline"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- R3: a coverage starts before it ends.
ALTER TABLE "Coverage" ADD CONSTRAINT "Coverage_dates_check" CHECK ("startsOn" <= "endsOn");
ALTER TABLE "Coverage" ADD CONSTRAINT "Coverage_notice_check" CHECK ("noticeDays" >= 0 AND "noticeDays" <= 365);
ALTER TABLE "InterventionRequest" ADD CONSTRAINT "Intervention_costs_check" CHECK (("estimatedCost" IS NULL OR "estimatedCost" >= 0) AND ("actualCost" IS NULL OR "actualCost" >= 0));
-- R8 in the database too: a closed request has a real cost.
ALTER TABLE "InterventionRequest" ADD CONSTRAINT "Intervention_closed_cost_check" CHECK ("status" <> 'CLOSED' OR "actualCost" IS NOT NULL);
ALTER TABLE "Document" ADD CONSTRAINT "Document_size_check" CHECK ("size" > 0 AND "size" <= 5242880);
ALTER TABLE "Document" ADD CONSTRAINT "Document_parent_check" CHECK ("assetId" IS NOT NULL OR "interventionId" IS NOT NULL);
