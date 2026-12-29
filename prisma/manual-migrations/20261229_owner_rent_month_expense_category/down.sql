-- Loses each expense's category, the bill month and each market's rent month setting.
-- Stops if a utility office payment is recorded: the older app does not know that entry type.
-- The enum value itself stays; PostgreSQL cannot drop one, and an unused value does no harm.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "Transaction" WHERE "type" = 'UTILITY_BILL_PAID') THEN
    RAISE EXCEPTION 'Utility office payments are recorded; remove or change them first.';
  END IF;
END $$;
ALTER TABLE "Transaction" DROP COLUMN IF EXISTS "billMonth";
ALTER TABLE "Transaction" DROP COLUMN IF EXISTS "expenseCategory";
ALTER TABLE "Property" DROP COLUMN IF EXISTS "ownerRentMonthsBehind";
COMMIT;
