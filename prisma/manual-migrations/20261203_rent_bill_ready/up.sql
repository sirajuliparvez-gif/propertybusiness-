-- Bills prepared and saved before printing. Apply before the app rollout.
-- Written by the server database role only; closed to the public API like the other tables.
BEGIN;
CREATE TABLE IF NOT EXISTS "RentBillReady" (
  "tenantLeaseId"  TEXT NOT NULL REFERENCES "TenantLease"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "month"          TEXT NOT NULL,
  "selected"       JSONB NOT NULL,
  "arrearsIds"     JSONB NOT NULL,
  "preparedByName" TEXT,
  "preparedAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("tenantLeaseId", "month")
);
ALTER TABLE "RentBillReady" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "RentBillReady" FROM PUBLIC;
DO $$
DECLARE
  api_role text;
BEGIN
  FOR api_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated') LOOP
    EXECUTE format('REVOKE ALL ON TABLE "RentBillReady" FROM %I', api_role);
  END LOOP;
END $$;
COMMIT;
