import { randomUUID } from "node:crypto";
import { appointmentInstant } from "../domain/calendar";
import type { ContractorDetails } from "../domain/service";
import type { Property, Quote, ScopedRecord, ServiceRequest, Task, Workspace } from "../domain/workspace";
import { finishTask } from "./workspace-completion";
import { currentDate, dateField, numberField, optionalDate, optionalInteger, optionalText, requiredText, WorkspaceError } from "./workspace-validation";

function inProperty<T extends ScopedRecord>(items: T[], id: string, propertyId: string): T {
  const match = items.find(row => row.id === id && row.propertyId === propertyId);
  if (!match) throw new WorkspaceError("Record was not found on this property.", 404);
  return match;
}

function contractorDetails(input: Record<string, unknown>): ContractorDetails {
  const email = optionalText(input, "email", 254);
  const phone = optionalText(input, "phone", 40);
  if (email && !/^[a-z0-9._+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(email)) {
    throw new WorkspaceError("Enter a valid contact email address.");
  }
  if (phone && !/^[0-9 +()\-.]{5,40}$/.test(phone)) throw new WorkspaceError("Enter a valid phone number.");
  return {
    name: requiredText(input, "name"), trade: requiredText(input, "trade", 100), email, phone,
    rating: optionalInteger(input, "rating", 1, 5), notes: optionalText(input, "notes", 1000),
  };
}

function requireApproval(input: Record<string, unknown>, key = "confirmed") {
  if (input[key] !== true) throw new WorkspaceError("Explicit confirmation is required.");
}

function expect(request: ServiceRequest, status: ServiceRequest["status"]) {
  if (request.status !== status) throw new WorkspaceError("This service request is no longer at that step. Refresh and retry.", 409);
}

function activeContractor(workspace: Workspace, id: string, propertyId: string) {
  const contractor = inProperty(workspace.contractors, id, propertyId);
  if (contractor.archivedAt) throw new WorkspaceError("This contact has been archived.", 409);
  return contractor;
}

function addRequest(workspace: Workspace, propertyId: string, input: Record<string, unknown>, now: string) {
  const taskId = optionalText(input, "taskId");
  const task = taskId ? inProperty(workspace.tasks, taskId, propertyId) : undefined;
  const assetId = optionalText(input, "assetId") ?? task?.assetId;
  if (assetId && inProperty(workspace.assets, assetId, propertyId).retiredOn) throw new WorkspaceError("Equipment has been retired.", 409);
  if (task) {
    if (task.status !== "open" || task.assetId !== assetId) throw new WorkspaceError("Select an open task for this equipment.", 409);
    if (workspace.requests.some(item => item.taskId === task.id && !["cancelled", "completed"].includes(item.status))) {
      throw new WorkspaceError("This task already has an active service request.", 409);
    }
  }
  const record: ServiceRequest = {
    id: randomUUID(), propertyId, assetId, taskId, description: requiredText(input, "description", 2000),
    createdAt: now, status: "draft", quotes: [],
  };
  workspace.requests.push(record);
  return record;
}

function recordQuote(workspace: Workspace, request: ServiceRequest, input: Record<string, unknown>, today: string, timeZone: string): Quote {
  const contractorId = optionalText(input, "contractorId");
  const provider = contractorId ? activeContractor(workspace, contractorId, request.propertyId).name : requiredText(input, "provider");
  const appointmentOn = dateField(input, "appointmentOn");
  const time = optionalText(input, "time", 5);
  if (time && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new WorkspaceError("Enter a valid appointment time.");
  if (appointmentOn < today) throw new WorkspaceError("Appointment date cannot be in the past.");
  if (time && !appointmentInstant(appointmentOn, time, timeZone)) {
    throw new WorkspaceError("The clock changes on that date. Choose a valid time in " + timeZone + ".");
  }
  const quote = {
    id: randomUUID(), provider, contractorId, appointmentOn, time,
    amountMinor: numberField(input, "amountMinor", 0, 100_000_000_000), scope: requiredText(input, "scope", 2000),
  };
  request.quotes.push(quote);
  return quote;
}

function finishRequest(workspace: Workspace, property: Property, request: ServiceRequest, input: Record<string, unknown>, today: string) {
  expect(request, "booked");
  const quote = request.approval;
  if (!quote || quote.id !== request.booking?.quoteId) throw new WorkspaceError("The booking needs confirmation.", 409);
  const completedOn = optionalDate(input, "completedOn") ?? today;
  if (completedOn > today || completedOn < quote.appointmentOn) throw new WorkspaceError("Enter a completion date from the booked visit through today.");
  const notes = optionalText(input, "notes", 1500);
  let expenseId = optionalText(input, "expenseId");
  let amountMinor = optionalInteger(input, "amountMinor", 0, 100_000_000_000);
  const { propertyId, assetId } = request;
  if (expenseId) {
    if (amountMinor !== undefined) throw new WorkspaceError("Choose either an existing expense or a new cost.");
    const expense = inProperty(workspace.expenses, expenseId, propertyId);
    if (expense.serviceRequestId || expense.assetId !== assetId) throw new WorkspaceError("Choose an unlinked expense for this equipment.", 409);
    expense.serviceRequestId = request.id;
    amountMinor = expense.amountMinor;
  } else if (amountMinor !== undefined) {
    expenseId = randomUUID();
    workspace.expenses.push({
      id: expenseId, propertyId, assetId, serviceRequestId: request.id, currency: property.currency,
      amountMinor, date: completedOn, description: quote.provider + " · " + request.description.slice(0, 250), category: "Service",
    });
  }
  let task: Task;
  if (request.taskId) {
    task = inProperty(workspace.tasks, request.taskId, property.id);
    if (task.status !== "open") throw new WorkspaceError("This task was already completed.", 409);
  } else {
    task = {
      id: randomUUID(), assetId, propertyId, title: request.description.slice(0, 160),
      status: "open", dueOn: quote.appointmentOn, source: "manual", reason: quote.scope,
    };
    workspace.tasks.push(task);
    request.taskId = task.id;
  }
  const entry = finishTask(workspace, task, completedOn, [quote.provider, notes].filter(Boolean).join(" · "));
  request.completion = { completedOn, notes, amountMinor, expenseId, historyId: entry.id };
  request.status = "completed";
}

const operations = new Set([
  "addContractor", "updateContractor", "archiveContractor", "addRequest", "authorizeRequest",
  "recordContact", "addQuote", "approveQuote", "reopenRequest", "confirmBooking", "cancelRequest", "completeRequest",
]);

export function applyServiceCommand(workspace: Workspace, input: Record<string, unknown>, property: Property) {
  const type = requiredText(input, "type", 30);
  if (!operations.has(type)) return false;
  const propertyId = property.id;
  const now = new Date().toISOString();
  const today = currentDate(property.timeZone);
  if (type === "addContractor") {
    workspace.contractors.push({ id: randomUUID(), propertyId, ...contractorDetails(input) });
    return true;
  }
  if (type === "updateContractor" || type === "archiveContractor") {
    const contractor = activeContractor(workspace, requiredText(input, "contractorId"), propertyId);
    if (type === "updateContractor") Object.assign(contractor, contractorDetails(input));
    else {
      requireApproval(input);
      contractor.archivedAt = now;
    }
    return true;
  }

  const request = type === "addRequest" ? addRequest(workspace, propertyId, input, now)
    : inProperty(workspace.requests, requiredText(input, "requestId"), propertyId);
  let detail = "Prepared request";
  switch (type) {
    case "authorizeRequest":
      expect(request, "draft");
      requireApproval(input, "approved");
      request.status = "authorized";
      request.authorizedAt = now;
      request.authorization = { approved: true, recordedAt: now };
      detail = "Authorized quote requests";
      break;
    case "recordContact": {
      expect(request, "authorized");
      requireApproval(input);
      const contact = activeContractor(workspace, requiredText(input, "contractorId"), propertyId);
      detail = "Reported contacting " + contact.name;
      break;
    }
    case "addQuote": {
      expect(request, "authorized");
      const quote = recordQuote(workspace, request, input, today, property.timeZone);
      detail = "Entered quote from " + quote.provider;
      break;
    }
    case "approveQuote": {
      expect(request, "authorized");
      requireApproval(input, "approved");
      const quoteId = requiredText(input, "quoteId");
      const quote = request.quotes.find(item => item.id === quoteId && !item.supersededAt);
      if (!quote) throw new WorkspaceError("Choose a current quote for this request.", 404);
      if (quote.appointmentOn < today) throw new WorkspaceError("This appointment date has passed.", 409);
      request.status = "approved";
      request.approvedQuoteId = quote.id;
      request.approvedAt = now;
      request.approval = { ...quote, approved: true, recordedAt: now };
      detail = "Approved " + quote.provider + " for " + quote.appointmentOn;
      break;
    }
    case "confirmBooking": {
      expect(request, "approved");
      requireApproval(input);
      const quoteId = requiredText(input, "quoteId");
      const approved = request.approval;
      if (!approved || quoteId !== approved.id || approved.appointmentOn < today) {
        throw new WorkspaceError("Review and approve a current quote before confirming.", 409);
      }
      request.booking = { quoteId, confirmedAt: now, reference: requiredText(input, "reference", 300) };
      request.status = "booked";
      detail = "Recorded booking · " + request.booking.reference;
      break;
    }
    case "reopenRequest": {
      if (!["approved", "booked"].includes(request.status)) throw new WorkspaceError("There is no approved quote to change.", 409);
      requireApproval(input);
      const prior = request.quotes.find(quote => quote.id === request.approvedQuoteId);
      if (prior) prior.supersededAt = now;
      detail = "Withdrew approval" + (request.booking ? " · " + request.booking.reference : "") + " · " + requiredText(input, "reason", 500);
      request.status = "authorized";
      request.booking = undefined;
      request.approvedAt = undefined;
      request.approval = undefined;
      request.approvedQuoteId = undefined;
      break;
    }
    case "completeRequest":
      finishRequest(workspace, property, request, input, today);
      detail = "Recorded completion on " + request.completion!.completedOn;
      break;
    case "cancelRequest":
      if (request.status === "completed" || request.status === "cancelled") throw new WorkspaceError("This request is already closed.", 409);
      request.status = "cancelled";
      detail = "Cancelled request in the household record";
      break;
  }
  (request.events ??= []).push({ id: randomUUID(), at: now, by: workspace.access?.name ?? "Local owner", detail });
  return true;
}
