-- Bills (vouchers) for expenses: who was paid and line by line what for. Apply before the app rollout.
-- Written by the server database role only; closed to the public API like the other tables.
BEGIN;
CREATE TABLE IF NOT EXISTS "ExpenseVoucher" (
  "id"              TEXT NOT NULL PRIMARY KEY,
  "year"            INTEGER NOT NULL,
  "serial"          INTEGER NOT NULL,
  "transactionId"   TEXT NOT NULL REFERENCES "Transaction"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "payeeName"       TEXT,
  "payeeContact"    TEXT,
  "receiptUrl"      TEXT,
  "receiptFileType" TEXT,
  "createdAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "ExpenseVoucher_transactionId_key" ON "ExpenseVoucher" ("transactionId");
CREATE UNIQUE INDEX IF NOT EXISTS "ExpenseVoucher_year_serial_key" ON "ExpenseVoucher" ("year", "serial");

CREATE TABLE IF NOT EXISTS "ExpenseVoucherItem" (
  "id"          TEXT NOT NULL PRIMARY KEY,
  "voucherId"   TEXT NOT NULL REFERENCES "ExpenseVoucher"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "position"    INTEGER NOT NULL,
  "description" TEXT NOT NULL,
  "quantity"    DECIMAL(65,30) NOT NULL,
  "unitPrice"   DECIMAL(65,30) NOT NULL
);
CREATE INDEX IF NOT EXISTS "ExpenseVoucherItem_voucherId_idx" ON "ExpenseVoucherItem" ("voucherId");

ALTER TABLE "ExpenseVoucher" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ExpenseVoucherItem" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "ExpenseVoucher" FROM PUBLIC;
REVOKE ALL ON TABLE "ExpenseVoucherItem" FROM PUBLIC;
DO $$
DECLARE
  api_role text;
BEGIN
  FOR api_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated') LOOP
    EXECUTE format('REVOKE ALL ON TABLE "ExpenseVoucher" FROM %I', api_role);
    EXECUTE format('REVOKE ALL ON TABLE "ExpenseVoucherItem" FROM %I', api_role);
  END LOOP;
END $$;
COMMIT;
