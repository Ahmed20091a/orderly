"use client";

import { createContext, useContext } from "react";
import type { RoleHint } from "@/lib/role-hint";

const RoleHintContext = createContext<RoleHint>(null);

export function RoleHintProvider({ role, children }: { role: RoleHint; children: React.ReactNode }) {
  return <RoleHintContext.Provider value={role}>{children}</RoleHintContext.Provider>;
}

export function useRoleHint(): RoleHint {
  return useContext(RoleHintContext);
}

export function roleHref(role: Exclude<RoleHint, null>) {
  return role === "admin" ? "/admin" : role === "customer" ? "/account/orders" : "/dashboard";
}

export function roleLabel(role: Exclude<RoleHint, null>) {
  return role === "admin" ? "لوحة الإدارة" : role === "customer" ? "طلباتي" : "لوحة التحكم";
}
