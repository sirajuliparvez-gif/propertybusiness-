import assert from "node:assert/strict";
import test from "node:test";
import { collectableBalances } from "@/lib/rent-balances";
import { mergeSplitEntries, receivedByMethod } from "@/lib/combined-rent";
import { joinMethods, paymentMethodLabel } from "@/lib/payment-method";
import { fillParts, placeExtra, readPaymentParts, splitByPart, spreadReceived } from "@/lib/take-money";

const line = (key: string, cents: number) => ({ key, month: key, remainingCents: cents });

test("money fills the oldest due first and what is short stays on the newest", () => {
  const { paid, leftCents } = spreadReceived([line("2026-10", 1000), line("2026-11", 1000), line("2026-12", 1000)], 1500);
  assert.deepEqual([...paid], [["2026-10", 1000], ["2026-11", 500], ["2026-12", 0]]);
  assert.equal(leftCents, 0);
});

test("extra money goes to unticked dues, then the coming months, and never vanishes", () => {
  const rows = placeExtra(1500, [line("2026-10", 1000)], [line("2027-01", 1000), line("2027-02", 1000)]);
  assert.deepEqual(rows?.map((row) => [row.key, row.cents]), [["2026-10", 1000], ["2027-01", 500]]);
  assert.equal(placeExtra(5000, [], [line("2027-01", 1000)]), null);
});

test("an ended lease owes only the months stayed, or only written months when the leaving day is unknown", () => {
  const lease = {
    startDate: new Date("2026-10-01"), endDate: null, movedOutAt: new Date("2026-11-20"), status: "VACATED",
    monthlyRentAmount: 1000, serviceChargeType: null, serviceChargeValue: null, rentRates: [],
    rentPayments: [{ month: "2026-10", dueAmount: 1000, paidAmount: 400 }],
  };
  assert.deepEqual(collectableBalances(lease, "2026-12").map((row) => [row.month, row.remainingCents]), [["2026-10", 60000], ["2026-11", 100000]]);
  assert.deepEqual(collectableBalances({ ...lease, movedOutAt: null }, "2026-12").map((row) => row.month), ["2026-10"]);
});

test("the box left empty takes the rest of the money", () => {
  assert.deepEqual(fillParts([""], 2700000), { cents: [2700000], autoIndex: 0, differenceCents: 0, ready: true });
  assert.deepEqual(fillParts(["15000", "7000", ""], 2700000), { cents: [1500000, 700000, 500000], autoIndex: 2, differenceCents: 0, ready: true });
  assert.equal(fillParts(["", ""], 2700000).ready, false);
  assert.equal(fillParts(["15000", "7000"], 2700000).differenceCents, -500000);
  assert.equal(fillParts(["20000", "10000"], 2700000).differenceCents, 300000);
  assert.equal(fillParts(["27000", ""], 2700000).ready, false);
  assert.equal(fillParts(["27000", "0"], 2700000).ready, false);
});

test("parts that do not add up, or name no known way of paying, are refused", () => {
  const post = (rows: unknown) => readPaymentParts(JSON.stringify(rows), 1000000);
  assert.equal(post([{ method: "BANK", amount: "6000" }, { method: "CASH", amount: "3000" }]), null);
  assert.equal(post([{ method: "GOLD", amount: "10000" }]), null);
  assert.equal(post([{ method: "CASH", amount: "10001" }, { method: "BANK", amount: "-1" }]), null);
  assert.equal(post([{ method: "BKASH", amount: "10000", reference: "x".repeat(61) }]), null);
  assert.equal(readPaymentParts("", 0), null);
  assert.deepEqual(post([{ method: "BKASH", amount: "4000", reference: " 9AB " }, { method: "CASH", amount: "6000" }]), [
    { method: "BKASH", reference: "9AB", amountCents: 400000 }, { method: "CASH", reference: null, amountCents: 600000 },
  ]);
});

test("each charge gets its share of each way, and nothing is lost", () => {
  const october = { amountCents: 900000 }, november = { amountCents: 900000 }, december = { amountCents: 900000 };
  const pieces = splitByPart([october, november, december], [
    { method: "BANK", reference: null, amountCents: 1500000 }, { method: "CASH", reference: null, amountCents: 700000 },
    { method: "BKASH", reference: "9AB", amountCents: 500000 },
  ]);
  const short = (charge: typeof october) => pieces.get(charge)!.map((piece) => `${piece.method} ${piece.amountCents / 100}`);
  assert.deepEqual(short(october), ["BANK 9000"]);
  assert.deepEqual(short(november), ["BANK 6000", "CASH 3000"]);
  assert.deepEqual(short(december), ["CASH 4000", "BKASH 5000"]);
});

test("a receipt reads a split month as one line and lists what came each way", () => {
  const day = new Date("2026-12-28");
  const entry = (method: string, amount: number) => ({ rentPaymentId: "r1", utilityBillId: null, type: "RENT", method, amount, date: day });
  const iso = (date: Date) => date.toISOString().slice(0, 10);
  assert.deepEqual(mergeSplitEntries([entry("BANK", 6000), entry("CASH", 3000)], iso).map((row) => row.amount), [9000]);
  assert.deepEqual(receivedByMethod([entry("BANK", 6000), entry("CASH", 3000), entry("BANK", 9000)]).map((row) => [row.method, row.amount]), [["BANK", 15000], ["CASH", 3000]]);
  assert.equal(joinMethods(["BANK", "CASH", "BANK", null]), "BANK+CASH");
  assert.equal(joinMethods([]), null);
  assert.equal(paymentMethodLabel((key) => key, "BANK+CASH"), "paymentMethodBank + paymentMethodCash");
});
