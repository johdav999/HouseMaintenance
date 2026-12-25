import { randomUUID } from "node:crypto";
import {
  buildFinanceReport, defaultFinanceSettings, financeHorizons, financeMaxInflationBps, financeMaxMinor, financeMinInflationBps,
  financeProjectStatuses, financeScenarios, sameFinanceSettings, type FinanceComparisonInput, type FinanceProject,
  type FinanceProjectValues, type FinanceSettingsValues,
} from "../domain/finance";
import type { Property, Workspace } from "../domain/workspace";
import { currentDate, dateField, numberField, object, optionalText, requiredText, WorkspaceError } from "./workspace-validation";

function projectFields(input: Record<string, unknown>): FinanceProjectValues {
  const status = financeProjectStatuses.find(value => value === input.status);
  if (!status) throw new WorkspaceError("Choose a valid renovation status.");
  return {
    name: requiredText(input, "name", 120),
    plannedOn: dateField(input, "plannedOn"),
    estimateMinor: numberField(input, "estimateMinor", 0, financeMaxMinor),
    status,
    notes: optionalText(input, "notes", 1_000),
  };
}

function normalizedName(name: string) {
  return name.normalize("NFC").toLowerCase().replace(/\s+/gu, " ");
}

function sameProjectFields(project: FinanceProject, fields: FinanceProjectValues) {
  return project.name === fields.name && project.plannedOn === fields.plannedOn &&
    project.estimateMinor === fields.estimateMinor && project.status === fields.status && project.notes === fields.notes;
}

function settingsFields(input: Record<string, unknown>): FinanceSettingsValues {
  const lowInflationBps = numberField(input, "lowInflationBps", financeMinInflationBps, financeMaxInflationBps);
  const baseInflationBps = numberField(input, "baseInflationBps", financeMinInflationBps, financeMaxInflationBps);
  const highInflationBps = numberField(input, "highInflationBps", financeMinInflationBps, financeMaxInflationBps);
  if (lowInflationBps > baseInflationBps || baseInflationBps > highInflationBps) {
    throw new WorkspaceError("Set the inflation rates in order from low to high.");
  }
  return {
    lowInflationBps, baseInflationBps, highInflationBps,
    openingReserveMinor: numberField(input, "openingReserveMinor", 0, financeMaxMinor),
    annualSavingsMinor: numberField(input, "annualSavingsMinor", 0, financeMaxMinor),
  };
}

function projectFor(workspace: Workspace, propertyId: string, projectId: string) {
  const project = workspace.financeProjects.find(item => item.propertyId === propertyId && item.id === projectId);
  if (!project) throw new WorkspaceError("Renovation project was not found for this property.", 404);
  return project;
}

export function applyFinanceCommand(workspace: Workspace, input: Record<string, unknown>, property: Property): boolean {
  const propertyId = property.id;
  switch (input.type) {
    case "setFinanceSettings": {
      const fields = settingsFields(input);
      const existing = workspace.financeSettings.find(item => item.propertyId === propertyId);
      if (input.expectedSettings !== undefined) {
        const expected = settingsFields(object(input.expectedSettings));
        const saved = existing ?? defaultFinanceSettings;
        if (!sameFinanceSettings(saved, expected) && !sameFinanceSettings(saved, fields)) {
          throw new WorkspaceError("Plan settings changed while you were editing. Load the saved settings and reapply your edits.", 409);
        }
      }
      if (existing) Object.assign(existing, fields);
      else workspace.financeSettings.push({ id: randomUUID(), propertyId, ...fields });
      return true;
    }
    case "setFinanceBudget":
    case "removeFinanceBudget": {
      const year = numberField(input, "year", 1, 9000);
      const index = workspace.financeBudgets.findIndex(item => item.propertyId === propertyId && item.year === year);
      if (input.type === "removeFinanceBudget") {
        if (index >= 0) workspace.financeBudgets.splice(index, 1);
        return true;
      }
      const budgetMinor = numberField(input, "budgetMinor", 0, financeMaxMinor);
      if (index >= 0) workspace.financeBudgets[index].budgetMinor = budgetMinor;
      else workspace.financeBudgets.push({ id: randomUUID(), propertyId, year, budgetMinor });
      return true;
    }
    case "addFinanceProject":
    case "updateFinanceProject": {
      const fields = projectFields(input);
      const existing = input.type === "updateFinanceProject"
        ? projectFor(workspace, propertyId, requiredText(input, "projectId")) : undefined;
      const requestId = existing ? undefined : optionalText(input, "requestId", 36)?.toLowerCase();
      if (requestId && !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(requestId)) {
        throw new WorkspaceError("requestId must be a UUID.");
      }
      const retryId = requestId ? `${propertyId}:${requestId}` : undefined;
      const duplicate = workspace.financeProjects.find(item => item.propertyId === propertyId && item.id !== existing?.id &&
        (item.id === retryId || (item.plannedOn === fields.plannedOn && normalizedName(item.name) === normalizedName(fields.name))));
      if (duplicate) {
        if (!existing && sameProjectFields(duplicate, fields)) return true;
        throw new WorkspaceError("A renovation project with this name and date or request ID already exists.", 409);
      }
      if (existing) Object.assign(existing, fields);
      else workspace.financeProjects.push({ id: retryId ?? randomUUID(), propertyId, expenseIds: [], ...fields });
      return true;
    }
    case "removeFinanceProject": {
      const project = projectFor(workspace, propertyId, requiredText(input, "projectId"));
      workspace.financeProjects = workspace.financeProjects.filter(item => item !== project);
      return true;
    }
    case "setFinanceExpenseLink": {
      const project = projectFor(workspace, propertyId, requiredText(input, "projectId"));
      const expenseId = requiredText(input, "expenseId");
      if (typeof input.linked !== "boolean") throw new WorkspaceError("linked must be a boolean.");
      const expense = workspace.expenses.find(item => item.propertyId === propertyId && item.id === expenseId);
      if (!expense) throw new WorkspaceError("Expense was not found for this property.", 404);
      if (!input.linked) {
        project.expenseIds = project.expenseIds.filter(id => id !== expenseId);
        return true;
      }
      if (expense.currency !== property.currency) throw new WorkspaceError("Expense currency differs from the property.", 409);
      if (workspace.financeProjects.some(item => item.propertyId === propertyId && item.id !== project.id &&
        item.expenseIds.includes(expense.id))) {
        throw new WorkspaceError("This expense is already linked to another renovation project.", 409);
      }
      if (!project.expenseIds.includes(expense.id)) project.expenseIds.push(expense.id);
      return true;
    }
    default:
      return false;
  }
}

export const comparisonParameterNames = [
  "repairCostMinor", "replacementCostMinor", "repairUseYears", "annualRepairMinor", "annualReplacementMinor",
] as const satisfies readonly (keyof FinanceComparisonInput)[];

function queryInteger(params: URLSearchParams, key: string, min: number, max: number) {
  const raw = params.get(key);
  if (!raw || !/^\d+$/.test(raw)) throw new WorkspaceError(`${key} must be an integer between ${min} and ${max}.`);
  return numberField({ [key]: Number(raw) }, key, min, max);
}

export function financeReportFor(workspace: Workspace, params: URLSearchParams) {
  const propertyId = requiredText({ propertyId: params.get("propertyId") }, "propertyId");
  const property = workspace.properties.find(item => item.id === propertyId);
  if (!property) throw new WorkspaceError("Property was not found.", 404);
  const horizon = financeHorizons.find(value => String(value) === (params.get("horizon") ?? "5"));
  const scenario = financeScenarios.find(value => value === (params.get("scenario") ?? "base"));
  if (!horizon) throw new WorkspaceError("Choose a 5-, 10- or 20-year forecast.");
  if (!scenario) throw new WorkspaceError("Choose a low, base or high inflation scenario.");
  const budgetYear = params.has("budgetYear") ? queryInteger(params, "budgetYear", 1, 9_000) : undefined;
  const comparison: FinanceComparisonInput | undefined = comparisonParameterNames.some(key => params.has(key)) ? {
    repairCostMinor: queryInteger(params, "repairCostMinor", 0, financeMaxMinor),
    replacementCostMinor: queryInteger(params, "replacementCostMinor", 0, financeMaxMinor),
    repairUseYears: queryInteger(params, "repairUseYears", 1, 100),
    annualRepairMinor: queryInteger(params, "annualRepairMinor", 0, financeMaxMinor),
    annualReplacementMinor: queryInteger(params, "annualReplacementMinor", 0, financeMaxMinor),
  } : undefined;
  return buildFinanceReport(workspace, property, {
    asOf: currentDate(property.timeZone), horizon, scenario, budgetYear, comparison,
  });
}
