"use server";

import { findRentPayers, searchEverything } from "@/lib/dashboard-data";

import { requireCurrentUser } from "@/lib/auth/session";
export async function searchAction(query: string) {
  await requireCurrentUser();
  return searchEverything(query);
}

export async function findRentPayersAction(query: string) {
  await requireCurrentUser();
  return findRentPayers(query.slice(0, 60));
}
