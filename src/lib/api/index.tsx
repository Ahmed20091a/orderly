"use client";

import { createContext, useContext, type ReactNode } from "react";
import { IS_DEMO } from "@/lib/config";
import { demoApi } from "./demo";
import { supabaseApi } from "./supabase";
import type { Api } from "./types";

const ApiContext = createContext<Api | null>(null);

export function ApiProvider({ children }: { children: ReactNode }) {
  return <ApiContext.Provider value={IS_DEMO ? demoApi : supabaseApi}>{children}</ApiContext.Provider>;
}

export function useApi() {
  const api = useContext(ApiContext);
  if (!api) throw new Error("useApi must be used inside ApiProvider");
  return api;
}

export type { Api } from "./types";
