-- Service charge as a flat amount, beside the percentage. Apply before the app rollout.
ALTER TABLE "TenantLease" ADD COLUMN IF NOT EXISTS "serviceTaxFlatAmount" DECIMAL(65,30);
