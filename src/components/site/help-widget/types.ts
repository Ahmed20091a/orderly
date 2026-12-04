export type ChatMsg = {
  id: string;
  kind: "bot" | "user" | "support" | "sys";
  label?: string | null;
  body: string;
  at: number;
  /** Option-node ids rendered as tappable choices under this message. */
  chips?: string[];
  pending?: boolean;
};

export type Stored = { id: string; claim: string; name?: string; phone?: string };

export type ServerMessage = { id: string; author: "merchant" | "admin" | "assistant" | "system"; label: string | null; body: string; at: string };
export type ServerThread = {
  id: string;
  status: "waiting_support" | "answered" | "closed";
  messages: ServerMessage[];
};

/** Bot decision tree: every step stays in the thread as chat messages. */
export type TreeNode = { id: string; label: string; answer?: string; children?: TreeNode[]; contact?: boolean };

export type VisitorId = { name: string; phone: string };
