import { planIncludes, testPlans, type AccessPlan, type AccountEvent, type SubscriptionEvent, type SubscriptionRequest, type SubscriptionSummary } from "../domain/administration";
import { currentDate, numberField, plusMonths, requiredText, WorkspaceError } from "./workspace-validation";

export const subscriptionKey = "household:subscription";
const activityKey = "household:activity";
type Metadata = ReadonlyMap<string, string>;

interface SubscriptionState {
  plan: AccessPlan;
  startedOn?: string;
  period: number;
  cancelAtEnd?: boolean;
  simulatedDay?: string;
  revision: number;
  history: SubscriptionEvent[];
}

function readState(metadata: Metadata): SubscriptionState {
  const serialized = metadata.get(subscriptionKey);
  if (!serialized) return { plan: "local", period: 0, revision: 0, history: [] };
  return JSON.parse(serialized);
}

function summary(state: SubscriptionState, today: string): SubscriptionSummary {
  const { plan, revision, history } = state;
  const currentDay = state.simulatedDay && state.simulatedDay > today ? state.simulatedDay : today;
  const dueOn = state.startedOn && plusMonths(state.startedOn, state.period);
  const due = !!dueOn && currentDay >= dueOn;
  const status = plan === "local" || plan === "free" ? plan : due
    ? state.cancelAtEnd ? "ended" : "due"
    : state.cancelAtEnd ? "ending" : "active";
  return { plan, status, accessPlan: due ? "free" : plan, revision, currentDay, dueOn, history };
}

export function subscriptionSummary(metadata: Metadata, today = currentDate("UTC")) {
  return summary(readState(metadata), today);
}

export function accountActivity(metadata: Metadata): AccountEvent[] {
  return JSON.parse(metadata.get(activityKey) ?? "[]");
}

export function recordAccountActivity(metadata: Map<string, string>, actor: string, action: string, member: string) {
  const event: AccountEvent = { at: new Date().toISOString(), action, actor, member };
  metadata.set(activityKey, JSON.stringify([event, ...accountActivity(metadata)].slice(0, 50)));
}

function validRequest(input: Record<string, unknown>): SubscriptionRequest {
  if (input.confirmed !== true) throw new WorkspaceError("Confirm the test change before continuing.");
  const requestId = requiredText(input, "requestId", 36);
  if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(requestId)) throw new WorkspaceError("Invalid request ID.");
  const revision = numberField(input, "revision", 0, Number.MAX_SAFE_INTEGER);
  const base = { requestId, revision, confirmed: true as const };
  const { action, plan, payment } = input;
  const paid = action === "renew" || (action === "select" && (plan === "plus" || plan === "pro"));
  const allowed = ["requestId", "revision", "confirmed", "action"];
  if (action === "select") allowed.push("plan");
  if (paid) allowed.push("payment");
  if (Object.keys(input).some(key => !allowed.includes(key))) {
    throw new WorkspaceError("Use only test controls. Do not send payment details.");
  }
  if (action === "select" && plan === "free") return { ...base, action, plan };
  if (payment === "approve" || payment === "decline") {
    if (action === "select" && (plan === "plus" || plan === "pro")) return { ...base, action, plan, payment };
    if (action === "renew") return { ...base, action, payment };
  }
  if (action === "advance" || action === "resume" || action === "cancel" || action === "exit") return { ...base, action };
  throw new WorkspaceError("Choose a test plan and an applicable payment outcome.");
}

// The caller reads and saves this value under the same SQL transaction lock.
// Keep only simulated results. No card numbers or payment-provider keys are accepted.
export function changeSubscription(metadata: Metadata, input: Record<string, unknown>, actor: string, today = currentDate("UTC")) {
  const command = validRequest(input);
  const state = readState(metadata);
  const before = summary(state, today);
  const { action, requestId, revision } = command;
  const prior = state.history.find(entry => entry.requestId === requestId);
  const outcome = "payment" in command ? command.payment === "approve" ? "approved" : "declined" : "recorded";
  if (prior) {
    if (prior.action !== action || prior.revision !== revision + 1 || prior.outcome !== outcome ||
      (action === "select" && prior.plan !== command.plan)) throw new WorkspaceError("Request ID was already used.", 409);
    return { subscription: before, duplicate: true };
  }
  if (revision !== state.revision) throw new WorkspaceError("The plan changed. Reload the plan and try again.", 409);
  const conflict = () => { throw new WorkspaceError("That change is unavailable for the current plan.", 409); };
  const plan = action === "select" ? command.plan : action === "exit" ? "local" : state.plan;
  const day = before.currentDay;
  switch (action) {
    case "select":
    case "exit":
      if (plan === state.plan && before.status !== "ended") conflict();
      if (outcome !== "declined") {
        state.plan = plan;
        state.cancelAtEnd = false;
        state.startedOn = plan === "local" || plan === "free" ? undefined : day;
        state.period = state.startedOn ? 1 : 0;
        if (plan === "local") state.simulatedDay = undefined;
      }
      break;
    case "cancel":
      if (before.status !== "active" && before.status !== "due") conflict();
      state.cancelAtEnd = true;
      break;
    case "resume":
      if (before.status !== "ending") conflict();
      state.cancelAtEnd = false;
      break;
    case "advance":
      if (!["active", "ending"].includes(before.status)) conflict();
      state.simulatedDay = before.dueOn;
      break;
    case "renew":
      if (before.status !== "due") conflict();
      if (outcome === "approved") {
        // Preserve the original calendar anchor across short months. Restart late
        // renewals today so an inactive period never creates backdated charges.
        if (day === before.dueOn) state.period += 1;
        else { state.startedOn = day; state.period = 1; }
      }
      break;
  }
  state.revision += 1;
  const event: SubscriptionEvent = {
    requestId, revision: state.revision, at: new Date().toISOString(), action, plan, by: actor,
    billingDay: action === "advance" ? before.dueOn! : day, outcome,
    amountMinor: outcome === "recorded" || plan === "local" ? 0 : testPlans[plan].amountMinor,
  };
  state.history = [event, ...state.history].slice(0, 100);
  return { subscription: summary(state, today), serialized: JSON.stringify(state), duplicate: false };
}

export function requirePlan(plan: AccessPlan | undefined, minimum: "plus" | "pro") {
  if (planIncludes(plan, minimum)) return;
  throw new WorkspaceError("This action requires " + testPlans[minimum].label +
    " in the plan simulator. The owner can change or exit it under Household.", 403);
}

export function checkPlanCommand(plan: AccessPlan | undefined, type: string, propertyCount: number) {
  if ((type === "addProperty" && propertyCount > 0) || type === "createSensor" || type === "addRequest") {
    requirePlan(plan, "pro");
  }
}
