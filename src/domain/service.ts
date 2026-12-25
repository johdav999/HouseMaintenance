import type { Quote, ScopedRecord } from "./workspace";

export interface ContractorDetails {
  name: string;
  trade: string;
  email?: string;
  phone?: string;
  notes?: string;
  rating?: number;
}

export interface Contractor extends ScopedRecord, ContractorDetails {
  archivedAt?: string;
}

export interface ServiceEvent {
  id: string;
  at: string;
  by: string;
  detail: string;
}

export interface ServiceDetails {
  taskId?: string;
  events?: ServiceEvent[];
  booking?: { quoteId: string; confirmedAt: string; reference: string };
  completion?: { completedOn: string; notes?: string; amountMinor?: number; expenseId?: string; historyId: string };
}

export interface QuoteDetails {
  contractorId?: string;
  time?: string;
  supersededAt?: string;
}

type Scope = { propertyId: string };
type RequestRef = Scope & { requestId: string };
export type ServiceCommand =
  | (Scope & ContractorDetails & { type: "addContractor" })
  | (Scope & ContractorDetails & { type: "updateContractor"; contractorId: string })
  | (Scope & { type: "archiveContractor"; contractorId: string; confirmed: true })
  | (Scope & { type: "addRequest"; assetId?: string; taskId?: string; description: string })
  | (RequestRef & { type: "authorizeRequest"; approved: true })
  | (RequestRef & { type: "recordContact"; contractorId: string; confirmed: true })
  | (RequestRef & { type: "addQuote" } & Omit<Quote, "id" | "supersededAt">)
  | (RequestRef & { type: "approveQuote"; quoteId: string; approved: true })
  | (RequestRef & { type: "reopenRequest"; reason: string; confirmed: true })
  | (RequestRef & { type: "confirmBooking"; quoteId: string; reference: string; confirmed: true })
  | (RequestRef & { type: "completeRequest"; completedOn?: string; notes?: string; amountMinor?: number; expenseId?: string })
  | (RequestRef & { type: "cancelRequest" });
