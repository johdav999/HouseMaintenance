import type { FinanceBudget, FinanceCommand, FinanceProject, FinanceSettings } from "./finance";
import type { SensorCommand, SensorConnection, SensorSettings } from "./sensors";
import type { HouseholdAccess } from "./household";
import type { Conversation, DocumentApplication, IntelligenceCommand } from "./intelligence";
import type { Contractor, QuoteDetails, ServiceCommand, ServiceDetails } from "./service";
import type { DismissedSuggestion, Room, UpkeepAssetFields, UpkeepCommand, UpkeepTaskFields } from "./upkeep";

export interface Property {
  id: string;
  name: string;
  location: string;
  timeZone: string;
  currency: string;
}

export interface ScopedRecord {
  id: string;
  propertyId: string;
}

export interface AssetDetails extends UpkeepAssetFields {
  name: string;
  category: string;
  location: string;
  manufacturer?: string;
  model?: string;
  serialNumber?: string;
  installedOn?: string;
  warrantyExpiresOn?: string;
  serviceIntervalMonths?: number;
  serviceCostMinor?: number;
  replacementCostMinor?: number;
  lifespanYears?: number;
}

export interface Asset extends ScopedRecord, AssetDetails {
  retiredOn?: string;
}

export interface Task extends ScopedRecord, UpkeepTaskFields {
  alertId?: string;
  assetId?: string;
  title: string;
  reason: string;
  dueOn: string;
  status: "open" | "completed";
  completedOn?: string;
  intervalMonths?: number;
  source?: "service" | "warranty" | "manual";
}

export interface HistoryEntry extends ScopedRecord {
  taskId: string;
  assetId?: string;
  title: string;
  completedOn: string;
  notes?: string;
}

export interface Expense extends ScopedRecord {
  sourceAttachmentId?: string;
  serviceRequestId?: string;
  assetId?: string;
  description: string;
  amountMinor: number;
  date: string;
  category?: string;
  currency: string;
}

export interface Diagnosis extends ScopedRecord {
  assetId?: string;
  symptoms: string;
  createdAt: string;
  urgency: "routine" | "professional" | "emergency";
  summary: string;
  checks: string[];
  questions: string[];
  sources: string[];
}

export interface Quote extends QuoteDetails {
  id: string;
  provider: string;
  scope: string;
  amountMinor: number;
  appointmentOn: string;
}

export interface ServiceRequest extends ScopedRecord, ServiceDetails {
  assetId?: string;
  description: string;
  createdAt: string;
  status: "draft" | "authorized" | "approved" | "booked" | "completed" | "cancelled";
  quotes: Quote[];
  authorizedAt?: string;
  approvedQuoteId?: string;
  approvedAt?: string;
  authorization?: { approved: true; recordedAt: string };
  approval?: Quote & { approved: true; recordedAt: string };
}

export type ReadingMetric = "humidity" | "temperature" | "waterFlow" | "energy";

export interface Reading extends ScopedRecord {
  assetId?: string;
  sensorId?: string;
  sensor: string;
  metric: ReadingMetric;
  value: number;
  recordedAt: string;
}

export interface Alert extends ScopedRecord {
  assetId?: string;
  sensorId?: string;
  sensor: string;
  metric: ReadingMetric;
  title: string;
  explanation: string;
  recommendation: string;
  createdAt: string;
  readingIds: string[];
  status: "open" | "dismissed";
}

export interface ForecastYear {
  propertyId: string;
  year: number;
  currency: string;
  actualMinor: number;
  maintenanceMinor: number;
  replacementMinor: number;
  totalMinor: number;
  assumptions: string[];
}

export interface Workspace {
  access?: HouseholdAccess;
  financeSettings: FinanceSettings[];
  financeBudgets: FinanceBudget[];
  financeProjects: FinanceProject[];
  sensorSettings: SensorSettings[];
  sensorConnections: SensorConnection[];
  rooms: Room[];
  dismissedSuggestions: DismissedSuggestion[];
  contractors: Contractor[];
  conversations: Conversation[];
  documentApplications: DocumentApplication[];
  properties: Property[];
  assets: Asset[];
  tasks: Task[];
  history: HistoryEntry[];
  expenses: Expense[];
  diagnoses: Diagnosis[];
  requests: ServiceRequest[];
  readings: Reading[];
  alerts: Alert[];
  forecast: ForecastYear[];
}

type PropertyCommand = { propertyId: string };

export type WorkspaceCommand =
  | FinanceCommand
  | SensorCommand
  | UpkeepCommand
  | ServiceCommand
  | IntelligenceCommand
  | ({ type: "addProperty" } & Omit<Property, "id">)
  | ({ type: "updateProperty" } & PropertyCommand & Omit<Property, "id">)
  | ({ type: "addAsset" } & PropertyCommand & AssetDetails)
  | ({ type: "updateAsset"; assetId: string } & PropertyCommand & AssetDetails)
  | ({ type: "retireAsset"; assetId: string; retiredOn?: string } & PropertyCommand)
  | ({ type: "addTask"; assetId?: string; title: string; reason: string; dueOn: string; intervalMonths?: number } & PropertyCommand)
  | ({ type: "completeTask"; taskId: string; completedOn?: string; notes?: string } & PropertyCommand)
  | ({ type: "addExpense" } & Omit<Expense, "id" | "currency" | "sourceAttachmentId" | "serviceRequestId">)
  | ({ type: "removeExpense"; expenseId: string } & PropertyCommand)
  | ({ type: "addDiagnosis"; assetId?: string; symptoms: string } & PropertyCommand)
  | ({ type: "addReading" } & Omit<Reading, "id" | "sensorId">)
  | ({ type: "planAlert"; alertId: string } & PropertyCommand)
  | ({ type: "dismissAlert"; alertId: string } & PropertyCommand);
