import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DemoTrack } from "@/components/demo/demo-track";
import { demoOrder } from "@/lib/demo/sample";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const order = demoOrder(id);
  return {
    title: order ? `تتبع طلب تجريبي #${order.publicId}` : "تتبع طلب",
    robots: { index: false, follow: false, nocache: true },
  };
}

export default async function DemoTrackPage({ params }: Props) {
  const { id } = await params;
  if (!demoOrder(id)) notFound();
  return <DemoTrack publicId={id} />;
}
