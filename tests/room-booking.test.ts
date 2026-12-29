import assert from "node:assert/strict";
import { test } from "node:test";
import { findClash, freeFrom, nextDay, type RoomStay, nightsBetween } from "../src/lib/room-booking";

const TODAY = "2026-12-28";
const stay = (from: string, to: string | null, inRoom = false): RoomStay => ({ unitId: "r1", guestName: "রহিম", from, to, inRoom });
const clash = (booked: RoomStay, from: string, to: string | null) => findClash([booked], "r1", from, to, TODAY) != null;

test("the same room cannot be booked twice for the same night", () => {
  const booked = stay("2027-01-05", "2027-01-08");
  assert.equal(clash(booked, "2027-01-06", "2027-01-07"), true);
  assert.equal(clash(booked, "2027-01-01", "2027-01-06"), true);
  assert.equal(clash(booked, "2027-01-07", null), true);
  assert.equal(findClash([booked], "r2", "2027-01-06", "2027-01-07", TODAY), null);
});

test("one guest can leave and the next come on the same day", () => {
  const booked = stay("2027-01-05", "2027-01-08");
  assert.equal(clash(booked, "2027-01-08", "2027-01-10"), false);
  assert.equal(clash(booked, "2027-01-03", "2027-01-05"), false);
});

test("a booking with no leaving day takes one night; a guest in the room keeps it", () => {
  assert.equal(freeFrom(stay("2027-01-05", null), TODAY), "2027-01-06");
  assert.equal(clash(stay("2027-01-05", null), "2027-01-06", null), false);
  assert.equal(clash(stay("2026-12-20", null, true), "2027-03-01", null), true);
});

test("a guest who should have left still has the room tonight", () => {
  const overstayed = stay("2026-12-20", "2026-12-25", true);
  assert.equal(clash(overstayed, TODAY, null), true);
  assert.equal(clash(overstayed, "2026-12-29", null), false);
  // Leaving today: the room can go to someone arriving today.
  assert.equal(clash(stay("2026-12-26", TODAY, true), TODAY, null), false);
});

test("days roll over months and years", () => {
  assert.equal(nextDay("2026-12-31"), "2027-01-01");
  assert.equal(nextDay("2027-02-28"), "2027-03-01");
  assert.equal(nextDay("2027-01-10", -14), "2026-12-27");
});

test("nights are counted across a month end, and a same-day stay is one night", () => {
  assert.equal(nightsBetween("2027-05-31", "2027-06-05"), 5);
  assert.equal(nightsBetween("2027-05-31", "2027-05-31"), 1);
});
