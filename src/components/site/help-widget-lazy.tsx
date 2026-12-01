"use client";

import dynamic from "next/dynamic";

/** Loads the help widget bundle on the client only, out of the first-load JS. */
export const HelpWidgetLazy = dynamic(() => import("./help-widget").then((m) => m.HelpWidget), { ssr: false });
