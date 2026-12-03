import type { ReactNode } from "react";

// The connect and sync-now server actions run under this route: allow up to 60 s so a slow Shopify store cannot hit the platform default time limit.
export const maxDuration = 60;

export default function ConnectionsLayout({ children }: { children: ReactNode }) {
  return children;
}
