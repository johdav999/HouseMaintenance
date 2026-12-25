import type { AccessPlan } from "./administration";

export type HouseholdRole = "owner" | "editor" | "viewer";

export interface HouseholdMember {
  id: string;
  name: string;
  role: HouseholdRole;
  username?: string;
}

export interface HouseholdAccess {
  mode: "local" | "token" | "account";
  role: HouseholdRole;
  name: string;
  userId: string;
  members: HouseholdMember[];
  deviceEnabled?: boolean;
  plan?: AccessPlan;
}

export const ownerCommands = new Set([
  "setFinanceSettings", "setFinanceBudget", "removeFinanceBudget", "removeFinanceProject",
  "setSensorIngestion", "createSensor", "updateSensor",
  "addProperty", "updateProperty", "authorizeRequest", "recordContact", "approveQuote",
  "reopenRequest", "confirmBooking", "cancelRequest", "completeRequest",
  "removeExpense", "retireAsset", "removeRoom", "archiveContractor", "deleteConversation",
]);
