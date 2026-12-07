-- Removes the expense bills. The expenses themselves (Transaction rows) stay.
BEGIN;
DROP TABLE IF EXISTS "ExpenseVoucherItem";
DROP TABLE IF EXISTS "ExpenseVoucher";
COMMIT;
