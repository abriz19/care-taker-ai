-- CreateEnum
CREATE TYPE "request_status" AS ENUM ('EMERGENCY', 'TRIAGING', 'SUBMITTED', 'NEEDS_INFORMATION', 'READY_FOR_DISPATCH');

-- CreateEnum
CREATE TYPE "urgency" AS ENUM ('EMERGENCY', 'URGENT', 'ROUTINE');

-- CreateEnum
CREATE TYPE "maintenance_category" AS ENUM ('PLUMBING', 'ELECTRICAL', 'HEATING_COOLING', 'APPLIANCE', 'DOORS_WINDOWS_LOCKS', 'STRUCTURAL', 'PEST_CONTROL', 'GENERAL');

-- CreateEnum
CREATE TYPE "safety_hazard" AS ENUM ('GAS_LEAK', 'CARBON_MONOXIDE', 'FIRE', 'ELECTRICAL', 'FLOODING', 'SEWAGE', 'STRUCTURAL');

-- CreateEnum
CREATE TYPE "triage_confidence" AS ENUM ('HIGH', 'MEDIUM', 'LOW');

-- CreateEnum
CREATE TYPE "review_reason" AS ENUM ('AI_NOT_CONFIGURED', 'AI_UNAVAILABLE', 'AI_REFUSED', 'AI_INVALID_OUTPUT', 'LOW_CONFIDENCE');

-- CreateEnum
CREATE TYPE "clarification_key" AS ENUM ('WHEN_STARTED', 'WHERE_EXACTLY', 'STILL_HAPPENING', 'GETTING_WORSE', 'WATER_ACTIVE', 'WATER_AMOUNT', 'HEATING_OR_HOT_WATER', 'APPLIANCE_DETAILS', 'ERROR_SHOWN', 'HOW_MANY_AFFECTED', 'HOME_SECURE', 'SMELL_OF_GAS', 'SMOKE_OR_BURNING', 'SPARKS_OR_SHOCK', 'WATER_NEAR_ELECTRICS');

-- CreateEnum
CREATE TYPE "activity_type" AS ENUM ('SUBMITTED', 'PHOTO_SKIPPED', 'SAFETY_CHECKED', 'TRIAGE_STARTED', 'TRIAGE_COMPLETED', 'TRIAGE_FAILED', 'ANSWERED', 'MANAGER_REVIEWED');

-- CreateEnum
CREATE TYPE "scheduled_task_type" AS ENUM ('TRIAGE_REQUEST');

-- CreateEnum
CREATE TYPE "user_role" AS ENUM ('TENANT', 'PROPERTY_MANAGER');

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "role" "user_role";

-- CreateTable
CREATE TABLE "maintenance_requests" (
    "id" UUID NOT NULL,
    "tenant_user_id" UUID NOT NULL,
    "unit_id" UUID NOT NULL,
    "submission_id" UUID NOT NULL,
    "description" TEXT NOT NULL,
    "permission_to_enter" BOOLEAN NOT NULL,
    "access_instructions" TEXT,
    "contact_name" TEXT NOT NULL,
    "contact_phone" TEXT NOT NULL,
    "contact_email" TEXT,
    "status" "request_status" NOT NULL DEFAULT 'SUBMITTED',
    "category" "maintenance_category",
    "urgency" "urgency",
    "hazards" "safety_hazard"[],
    "safety_rules" TEXT[],
    "triage_round" INTEGER NOT NULL DEFAULT 1,
    "review_reason" "review_reason",
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "maintenance_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "maintenance_photos" (
    "id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "object_key" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "position" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "maintenance_photos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "visit_windows" (
    "id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "visit_windows_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clarifications" (
    "id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "round" INTEGER NOT NULL,
    "key" "clarification_key" NOT NULL,
    "answer" TEXT,
    "answered_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "clarifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "triage_results" (
    "id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "round" INTEGER NOT NULL,
    "category" "maintenance_category" NOT NULL,
    "urgency" "urgency" NOT NULL,
    "hazards" "safety_hazard"[],
    "suspected_cause" TEXT NOT NULL,
    "safety_concerns" TEXT[],
    "confidence" "triage_confidence" NOT NULL,
    "questions" "clarification_key"[],
    "model" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "triage_results_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "activity_logs" (
    "id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "type" "activity_type" NOT NULL,
    "actor_user_id" UUID,
    "from_status" "request_status",
    "to_status" "request_status",
    "note" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "activity_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "properties" (
    "id" UUID NOT NULL,
    "manager_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "properties_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "units" (
    "id" UUID NOT NULL,
    "property_id" UUID NOT NULL,
    "label" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "units_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tenants" (
    "id" UUID NOT NULL,
    "unit_id" UUID NOT NULL,
    "user_id" UUID,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "ended_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "tenants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invitations" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "accepted_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invitations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scheduled_tasks" (
    "id" UUID NOT NULL,
    "type" "scheduled_task_type" NOT NULL,
    "request_id" UUID NOT NULL,
    "dedupe_key" TEXT NOT NULL,
    "run_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMPTZ(3),
    "completed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "scheduled_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "maintenance_requests_tenant_user_id_created_at_idx" ON "maintenance_requests"("tenant_user_id", "created_at");

-- CreateIndex
CREATE INDEX "maintenance_requests_unit_id_status_idx" ON "maintenance_requests"("unit_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "maintenance_requests_tenant_user_id_submission_id_key" ON "maintenance_requests"("tenant_user_id", "submission_id");

-- CreateIndex
CREATE UNIQUE INDEX "maintenance_photos_object_key_key" ON "maintenance_photos"("object_key");

-- CreateIndex
CREATE UNIQUE INDEX "maintenance_photos_request_id_position_key" ON "maintenance_photos"("request_id", "position");

-- CreateIndex
CREATE INDEX "visit_windows_request_id_idx" ON "visit_windows"("request_id");

-- CreateIndex
CREATE UNIQUE INDEX "clarifications_request_id_key_key" ON "clarifications"("request_id", "key");

-- CreateIndex
CREATE UNIQUE INDEX "triage_results_request_id_round_key" ON "triage_results"("request_id", "round");

-- CreateIndex
CREATE INDEX "activity_logs_request_id_created_at_idx" ON "activity_logs"("request_id", "created_at");

-- CreateIndex
CREATE INDEX "properties_manager_id_idx" ON "properties"("manager_id");

-- CreateIndex
CREATE UNIQUE INDEX "units_property_id_label_key" ON "units"("property_id", "label");

-- CreateIndex
CREATE INDEX "tenants_unit_id_idx" ON "tenants"("unit_id");

-- CreateIndex
CREATE INDEX "tenants_user_id_idx" ON "tenants"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "invitations_token_hash_key" ON "invitations"("token_hash");

-- CreateIndex
CREATE INDEX "invitations_tenant_id_idx" ON "invitations"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "scheduled_tasks_dedupe_key_key" ON "scheduled_tasks"("dedupe_key");

-- CreateIndex
CREATE INDEX "scheduled_tasks_completed_at_run_at_idx" ON "scheduled_tasks"("completed_at", "run_at");

-- AddForeignKey
ALTER TABLE "maintenance_requests" ADD CONSTRAINT "maintenance_requests_tenant_user_id_fkey" FOREIGN KEY ("tenant_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_requests" ADD CONSTRAINT "maintenance_requests_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "units"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_photos" ADD CONSTRAINT "maintenance_photos_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "maintenance_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visit_windows" ADD CONSTRAINT "visit_windows_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "maintenance_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clarifications" ADD CONSTRAINT "clarifications_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "maintenance_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "triage_results" ADD CONSTRAINT "triage_results_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "maintenance_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activity_logs" ADD CONSTRAINT "activity_logs_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "maintenance_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activity_logs" ADD CONSTRAINT "activity_logs_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "properties" ADD CONSTRAINT "properties_manager_id_fkey" FOREIGN KEY ("manager_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "units" ADD CONSTRAINT "units_property_id_fkey" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenants" ADD CONSTRAINT "tenants_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "units"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenants" ADD CONSTRAINT "tenants_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scheduled_tasks" ADD CONSTRAINT "scheduled_tasks_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "maintenance_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
