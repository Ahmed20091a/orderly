"use client";

import dynamic from "next/dynamic";

/** Loads the feedback widget bundle on the client only, out of the first-load JS. */
export const FeedbackWidgetLazy = dynamic(() => import("./feedback-widget").then((m) => m.FeedbackWidget), { ssr: false });
