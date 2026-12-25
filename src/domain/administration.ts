export const testPlans = {
  free: { label: "Free", amountMinor: 0, description: "Inventory, reminders and local assistance for one property." },
  plus: { label: "Plus", amountMinor: 7900, description: "Free features, online assistant, AI ranking and document processing." },
  pro: { label: "Pro", amountMinor: 14900, description: "Plus features, new service requests, connected sensors and multiple properties." },
} as const;

export type TestPlan = keyof typeof testPlans;
export type AccessPlan = "local" | TestPlan;
// Local installations are unrestricted. A plan never expands a member's role.
export function planIncludes(plan: AccessPlan | undefined, minimum: "plus" | "pro") {
  return !plan || plan === "local" || plan === "pro" || plan === minimum;
}

export type SubscriptionAction =
  | { action: "select"; plan: "free" }
  | { action: "select"; plan: "plus" | "pro"; payment: "approve" | "decline" }
  | { action: "renew"; payment: "approve" | "decline" }
  | { action: "advance" | "cancel" | "resume" | "exit" };

export type SubscriptionRequest = SubscriptionAction & { revision: number; requestId: string; confirmed: true };

export interface SubscriptionEvent {
  requestId: string;
  revision: number;
  at: string;
  billingDay: string;
  action: SubscriptionAction["action"];
  plan: AccessPlan;
  amountMinor: number;
  outcome: "approved" | "declined" | "recorded";
  by: string;
}

export interface SubscriptionSummary {
  plan: AccessPlan;
  accessPlan: AccessPlan;
  status: "local" | "free" | "active" | "ending" | "ended" | "due";
  currentDay: string;
  dueOn?: string;
  revision: number;
  history: SubscriptionEvent[];
}

export interface AccountEvent {
  at: string;
  action: string;
  actor: string;
  member: string;
}

export interface Administration {
  subscription: SubscriptionSummary;
  activity: AccountEvent[];
  usage: {
    members: number;
    properties: number;
    equipment: number;
    devices: number;
    documents: number;
    bytes: number;
    maxBytes: number;
    maxDocuments: number;
    sensors: number;
  };
}
