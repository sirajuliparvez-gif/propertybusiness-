-- Where the money is: counts of each place (cash, bKash, Nagad, bank) and money moved between them.
-- Only adds two tables; no existing row changes. Apply before the app rollout.
-- Written by the server database role only; closed to the public API like the other tables.
BEGIN;
CREATE TABLE IF NOT EXISTS "MoneyCount" (
  "id"               TEXT NOT NULL PRIMARY KEY,
  "place"            TEXT NOT NULL CHECK ("place" IN ('CASH', 'BKASH', 'NAGAD', 'BANK')),
  "startsAt"         TIMESTAMP(3) NOT NULL,
  "countedAmount"    DECIMAL(65,30) NOT NULL,
  "expectedAmount"   DECIMAL(65,30),
  "recordedByUserId" TEXT,
  "createdAt"        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "MoneyCount_place_createdAt_idx" ON "MoneyCount" ("place", "createdAt");

CREATE TABLE IF NOT EXISTS "MoneyTransfer" (
  "id"               TEXT NOT NULL PRIMARY KEY,
  "fromPlace"        TEXT NOT NULL CHECK ("fromPlace" IN ('CASH', 'BKASH', 'NAGAD', 'BANK')),
  "toPlace"          TEXT NOT NULL CHECK ("toPlace" IN ('CASH', 'BKASH', 'NAGAD', 'BANK')),
  "amount"           DECIMAL(65,30) NOT NULL CHECK ("amount" > 0),
  "date"             TIMESTAMP(3) NOT NULL,
  "notes"            TEXT,
  "recordedByUserId" TEXT,
  "createdAt"        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK ("fromPlace" <> "toPlace")
);
CREATE INDEX IF NOT EXISTS "MoneyTransfer_date_idx" ON "MoneyTransfer" ("date");

ALTER TABLE "MoneyCount" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "MoneyTransfer" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "MoneyCount" FROM PUBLIC;
REVOKE ALL ON TABLE "MoneyTransfer" FROM PUBLIC;
DO $$
DECLARE
  api_role text;
BEGIN
  FOR api_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated') LOOP
    EXECUTE format('REVOKE ALL ON TABLE "MoneyCount" FROM %I', api_role);
    EXECUTE format('REVOKE ALL ON TABLE "MoneyTransfer" FROM %I', api_role);
  END LOOP;
END $$;
COMMIT;
