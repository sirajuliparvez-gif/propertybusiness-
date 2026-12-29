"use client";

import { createContext, useContext } from "react";

// Whether the signed-in person is an admin, set once by the dashboard layout. It only decides what is
// shown: a manager is not offered a button the server would refuse. The refusal itself is
// `requireAdmin()` in each action.
const AdminContext = createContext(false);

export function AdminProvider({ admin, children }: { admin: boolean; children: React.ReactNode }) {
  return <AdminContext.Provider value={admin}>{children}</AdminContext.Provider>;
}

export function useIsAdmin() {
  return useContext(AdminContext);
}

export function AdminOnly({ children, otherwise = null }: { children: React.ReactNode; otherwise?: React.ReactNode }) {
  return useIsAdmin() ? children : otherwise;
}
