-- Which month's rent a market's owner is paid, the expense's own category, and utility bills paid
-- to the utility office out of the tenants' bill money. Only adds: no existing row changes.
-- Apply before the app rollout.
-- No BEGIN/COMMIT: a new enum value cannot be added and used inside one transaction.
ALTER TYPE "TransactionType" ADD VALUE IF NOT EXISTS 'UTILITY_BILL_PAID';
-- 0: this month's rent is paid this month. 1: last month's rent is paid this month.
ALTER TABLE "Property" ADD COLUMN IF NOT EXISTS "ownerRentMonthsBehind" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Transaction" ADD COLUMN IF NOT EXISTS "expenseCategory" TEXT;
ALTER TABLE "Transaction" ADD COLUMN IF NOT EXISTS "billMonth" TEXT;
