import type { Metadata } from "next";
import { DemoOrders } from "@/components/demo/demo-orders";

export const metadata: Metadata = {
  title: "لوحة طلبات تجريبية",
  robots: { index: false, follow: false, nocache: true },
};

export default function DemoDashboardPage() {
  return <DemoOrders />;
}
