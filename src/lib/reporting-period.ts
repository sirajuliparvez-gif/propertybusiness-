import { dhakaISO } from "@/lib/dhaka-time";

// The month money counts in, everywhere income and expense are summed: the month it actually
// changed hands, by Bangladesh time. Rent for September received in November is November's
// income. (Which month's rent it settles is a separate matter, kept on the rent record.)
export function reportingMonthKey(transactionDate: Date) {
  return dhakaISO(transactionDate).slice(0, 7);
}
