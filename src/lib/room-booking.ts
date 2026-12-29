import { dhakaISO } from "@/lib/dhaka-time";

// Which nights a hotel room is taken. Days are "YYYY-MM-DD"; the day a guest leaves is free again,
// so one guest can go and the next can come on the same day.
export type RoomStay = {
  unitId: string;
  guestName: string;
  from: string;
  // The day they leave, or null when it was not written down.
  to: string | null;
  inRoom: boolean;
};

export function nextDay(day: string, days = 1) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

// Nights paid for. In and out on the same day is still one night.
export function nightsBetween(from: string, to: string) {
  return Math.max(1, Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000));
}

export function stayDays(stay: { unitId: string; guestName: string; checkInDate: Date; checkOutDate: Date | null; status: string }): RoomStay {
  return {
    unitId: stay.unitId,
    guestName: stay.guestName,
    from: dhakaISO(stay.checkInDate),
    to: stay.checkOutDate ? dhakaISO(stay.checkOutDate) : null,
    inRoom: stay.status === "CHECKED_IN",
  };
}

// The first day the room is free again. A guest who is in the room keeps it until they check out:
// with no leaving day it is taken for good, and one who has overstayed still has it tonight.
export function freeFrom(stay: RoomStay, today: string): string | null {
  if (stay.inRoom) {
    if (!stay.to) return null;
    return stay.to < today ? nextDay(today) : stay.to;
  }
  // Same day in and out, or no leaving day on a booking: at least that one night.
  return stay.to && stay.to > stay.from ? stay.to : nextDay(stay.from);
}

// The booking that is in the way of this room and these dates, if there is one.
export function findClash(stays: RoomStay[], unitId: string, from: string, to: string | null, today: string): RoomStay | null {
  const end = to && to > from ? to : nextDay(from);
  return stays.find((stay) => {
    if (stay.unitId !== unitId) return false;
    const free = freeFrom(stay, today);
    return stay.from < end && (free === null || free > from);
  }) ?? null;
}
