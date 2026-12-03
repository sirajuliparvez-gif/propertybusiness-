-- Service tax: a new bill type and the remembered rate on a lease. Apply before the app rollout.
-- No BEGIN/COMMIT: a new enum value cannot be added and used inside one transaction.
ALTER TYPE "UtilityType" ADD VALUE IF NOT EXISTS 'SERVICE_TAX';
ALTER TABLE "TenantLease" ADD COLUMN IF NOT EXISTS "serviceTaxPercent" DECIMAL(65,30);

-- Hotel deposit taken from a guest (shown in the money pages, never counted as income).
ALTER TYPE "TransactionType" ADD VALUE IF NOT EXISTS 'GUEST_DEPOSIT_RECEIVED';
