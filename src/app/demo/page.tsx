import type { Metadata } from "next";
import { DemoStore } from "@/components/demo/demo-store";

export const metadata: Metadata = {
  title: "متجر تجريبي",
  robots: { index: false, follow: false, nocache: true },
};

export default function DemoStorePage() {
  return <DemoStore />;
}
