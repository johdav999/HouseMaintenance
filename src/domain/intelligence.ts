export const documentKinds = {
  manual: "Manual",
  warranty: "Warranty",
  invoice: "Invoice",
  other: "Other document",
} as const;

export type DocumentKind = keyof typeof documentKinds;

export interface LibraryDocument {
  id: string;
  propertyId: string;
  assetId: string;
  assetName: string;
  type: DocumentKind;
  name: string;
  mimeType: string;
  size: number;
  createdAt: string;
  excerpt?: string;
  excerptPage?: number;
}

export interface DocumentApplication {
  id: string;
  propertyId: string;
  attachmentId: string;
  attachmentName: string;
  assetId: string;
  kind: DocumentProposalKind;
  recordId: string;
  appliedAt: string;
  fileDigest: string;
  invoiceNumber?: string;
  supplier?: string;
}

export type DocumentProposalKind = "equipment" | "expense" | "maintenance";

export const reviewFields = {
  equipment: {
    manufacturer: "Manufacturer",
    model: "Model",
    serialNumber: "Serial number",
    installedOn: "Installation date",
    warrantyExpiresOn: "Warranty expiration",
    serviceIntervalMonths: "Service interval in months",
  },
  expense: {
    description: "Expense description",
    amount: "Total amount",
    date: "Invoice date",
    supplier: "Supplier",
    invoiceNumber: "Invoice number",
  },
  maintenance: {
    title: "Task title",
    reason: "Maintenance instruction",
    dueOn: "Due date",
    intervalMonths: "Repeat interval in months",
  },
} as const;

export interface DocumentProposal {
  kind: DocumentProposalKind;
  fields: Record<string, { value: string; excerpt: string; page?: number }>;
}

export interface DocumentReview {
  document: LibraryDocument;
  preview?: string;
  previewPages?: { page: number; text: string }[];
  localNote?: string;
  truncated: boolean;
  onlineAvailable: boolean;
  proposals: DocumentProposal[];
  applied: DocumentApplication[];
  method: "local" | "openai";
  warning?: string;
}

export type AssistantSection = "Property" | "Maintenance" | "Costs" | "Service" | "Rooms" | "Prevention";

export interface AssistantSource {
  id: string;
  label: string;
  detail?: string;
  section?: AssistantSection;
  document?: Pick<LibraryDocument, "id" | "propertyId" | "assetId">;
}

export interface AssistantAnswer {
  text: string;
  sources: AssistantSource[];
  method: "local" | "openai";
  urgency?: "professional" | "emergency";
  warning?: string;
}

export interface ConversationTurn {
  id: string;
  question: string;
  answer: AssistantAnswer;
  createdAt: string;
}

export interface Conversation {
  id: string;
  propertyId: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  turns: ConversationTurn[];
}

export type IntelligenceCommand = {
  type: "deleteConversation";
  propertyId: string;
  conversationId: string;
  confirmed: true;
};

export function attachmentLink(document: Pick<LibraryDocument, "id" | "propertyId" | "assetId">) {
  const query = new URLSearchParams({ propertyId: document.propertyId, assetId: document.assetId });
  return `/api/attachments/${encodeURIComponent(document.id)}?${query}`;
}
