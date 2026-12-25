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
}

export const ownerCommands = new Set([
  "addProperty", "updateProperty", "authorizeRequest", "recordContact", "approveQuote",
  "reopenRequest", "confirmBooking", "cancelRequest", "completeRequest",
  "removeExpense", "retireAsset", "removeRoom", "archiveContractor", "deleteConversation",
]);
