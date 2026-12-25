import type { Asset, Property, ScopedRecord, Task, Workspace } from "./workspace";

export const financeHorizons = [5, 10, 20] as const;
export const financeScenarios = ["low", "base", "high"] as const;
export const financeProjectStatuses = ["planned", "inProgress", "completed", "cancelled"] as const;
export type FinanceHorizon = typeof financeHorizons[number];
export type FinanceScenario = typeof financeScenarios[number];
export type FinanceProjectStatus = typeof financeProjectStatuses[number];

export const financeScenarioLabels: Record<FinanceScenario, string> = { low: "Low", base: "Base", high: "High" };
export const financeProjectLabels: Record<FinanceProjectStatus, string> = {
  planned: "Planned", inProgress: "In progress", completed: "Completed", cancelled: "Cancelled",
};

export const financeMaxMinor = 100_000_000_000;
export const financeMinInflationBps = -1_000;
export const financeMaxInflationBps = 3_000;

export interface FinanceSettingsValues {
  lowInflationBps: number;
  baseInflationBps: number;
  highInflationBps: number;
  openingReserveMinor: number;
  annualSavingsMinor: number;
}

export const defaultFinanceSettings: FinanceSettingsValues = {
  lowInflationBps: 100, baseInflationBps: 250, highInflationBps: 500,
  openingReserveMinor: 0, annualSavingsMinor: 0,
};

export function sameFinanceSettings(left: FinanceSettingsValues, right: FinanceSettingsValues) {
  return left.lowInflationBps === right.lowInflationBps && left.baseInflationBps === right.baseInflationBps &&
    left.highInflationBps === right.highInflationBps && left.openingReserveMinor === right.openingReserveMinor &&
    left.annualSavingsMinor === right.annualSavingsMinor;
}

export interface FinanceSettings extends ScopedRecord, FinanceSettingsValues {}
export interface FinanceBudget extends ScopedRecord {
  year: number;
  budgetMinor: number;
}
export interface FinanceProjectValues {
  name: string;
  plannedOn: string;
  estimateMinor: number;
  status: FinanceProjectStatus;
  notes?: string;
}
export interface FinanceProject extends ScopedRecord, FinanceProjectValues {
  expenseIds: string[];
}

type PropertyCommand = { propertyId: string };
export type FinanceCommand = PropertyCommand & (
  | ({ type: "setFinanceSettings"; expectedSettings?: FinanceSettingsValues } & FinanceSettingsValues)
  | { type: "setFinanceBudget"; year: number; budgetMinor: number }
  | { type: "removeFinanceBudget"; year: number }
  | ({ type: "addFinanceProject"; requestId?: string } & FinanceProjectValues)
  | ({ type: "updateFinanceProject"; projectId: string } & FinanceProjectValues)
  | { type: "removeFinanceProject"; projectId: string }
  | { type: "setFinanceExpenseLink"; projectId: string; expenseId: string; linked: boolean }
);

export interface FinanceYear {
  year: number;
  actualMinor: number;
  committedMinor: number;
  maintenanceMinor: number;
  replacementMinor: number;
  renovationMinor: number;
  totalMinor: number;
  savingsMinor: number;
  closingReserveMinor: number;
  assumptions: string[];
}

export interface FinanceBudgetResult {
  year: number;
  budgetMinor?: number;
  actualMinor: number;
  committedMinor: number;
  varianceMinor?: number;
}

export interface FinanceProjectResult extends FinanceProject {
  actualMinor: number;
  committedMinor: number;
  remainingMinor: number;
}

export interface FinanceComparisonInput {
  repairCostMinor: number;
  replacementCostMinor: number;
  repairUseYears: number;
  annualRepairMinor: number;
  annualReplacementMinor: number;
}

export interface FinanceComparisonYear {
  year: number;
  repairMinor: number;
  replacementMinor: number;
}

export interface FinanceComparison {
  input: FinanceComparisonInput;
  repairTotalMinor: number;
  replacementTotalMinor: number;
  differenceMinor: number;
  years: FinanceComparisonYear[];
}

export interface FinanceReport {
  propertyId: string;
  propertyName: string;
  currency: string;
  timeZone: string;
  asOf: string;
  horizon: FinanceHorizon;
  scenario: FinanceScenario;
  inflationBps: number;
  settings: FinanceSettingsValues;
  years: FinanceYear[];
  totalMinor: number;
  remainingCostsMinor: number;
  suggestedMonthlySavingsMinor: number;
  firstShortfallYear?: number;
  budget: FinanceBudgetResult;
  projects: FinanceProjectResult[];
  assumptions: string[];
  comparison?: FinanceComparison;
}

export interface FinanceReportOptions {
  asOf: string;
  horizon?: FinanceHorizon;
  scenario?: FinanceScenario;
  budgetYear?: number;
  comparison?: FinanceComparisonInput;
}

export function financeInflation(settings: FinanceSettingsValues, scenario: FinanceScenario) {
  return {
    low: settings.lowInflationBps, base: settings.baseInflationBps, high: settings.highInflationBps,
  }[scenario];
}

function inflated(amountMinor: number, bps: number, years: number) {
  const scale = BigInt(10_000);
  const exponent = BigInt(years);
  const divisor = scale ** exponent;
  const numerator = BigInt(amountMinor) * (scale + BigInt(bps)) ** exponent;
  // Round exact half minor units up.
  return Number((numerator + divisor / BigInt(2)) / divisor);
}

function yearOf(day: string) {
  return Number(day.slice(0, 4));
}

function monthOf(day: string) {
  return Number(day.slice(5, 7));
}

function addMonths(day: string, months: number) {
  const date = new Date(`${day}T00:00:00Z`);
  const originalDay = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months + 1);
  date.setUTCDate(0);
  date.setUTCDate(Math.min(originalDay, date.getUTCDate()));
  return date.toISOString().slice(0, 10);
}

function addMaintenance(asset: Asset, dueOn: string | undefined, asOf: string, rows: Map<number, FinanceYear>, rate: number) {
  const interval = asset.serviceIntervalMonths;
  const cost = asset.serviceCostMinor;
  if (!interval || cost === undefined) return;
  const firstOn = [asOf, dueOn ?? addMonths(asset.installedOn ?? asOf, interval)].sort().at(-1)!;
  const maxYear = yearOf(asOf) + rows.size - 1;
  const visits = new Map<number, number>();
  for (let offset = 0; ; offset += interval) {
    const year = yearOf(addMonths(firstOn, offset));
    if (year > maxYear) break;
    const row = rows.get(year);
    if (!row) continue;
    row.maintenanceMinor += inflated(cost, rate, year - yearOf(asOf));
    visits.set(year, (visits.get(year) ?? 0) + 1);
  }
  for (const [year, count] of visits) {
    rows.get(year)!.assumptions.push(`${asset.name}: ${count} service ${count === 1 ? "visit" : "visits"}, every ${interval} months.`);
  }
}

function addReplacements(asset: Asset, asOf: string, rows: Map<number, FinanceYear>, rate: number) {
  const { installedOn, replacementCostMinor: cost, lifespanYears: lifespan } = asset;
  if (!installedOn || !lifespan || cost === undefined) return;
  const currentYear = yearOf(asOf);
  const firstYear = Math.max(currentYear, yearOf(installedOn) + lifespan);
  for (let year = firstYear; year < currentYear + rows.size; year += lifespan) {
    const row = rows.get(year)!;
    row.replacementMinor += inflated(cost, rate, year - currentYear);
    row.assumptions.push(`${asset.name}: replacement based on the ${lifespan}-year recorded lifespan.`);
  }
}

export function compareFinanceOptions(
  input: FinanceComparisonInput, horizon: FinanceHorizon, inflationBps: number, startYear: number,
): FinanceComparison {
  const years = Array.from({ length: horizon }, (_, index) => {
    const repairCosts = (index === 0 ? input.repairCostMinor : 0) +
      (index === input.repairUseYears ? input.replacementCostMinor : 0) +
      (index < input.repairUseYears ? input.annualRepairMinor : input.annualReplacementMinor);
    const replacementCosts = (index === 0 ? input.replacementCostMinor : 0) + input.annualReplacementMinor;
    return {
      year: startYear + index,
      repairMinor: inflated(repairCosts, inflationBps, index),
      replacementMinor: inflated(replacementCosts, inflationBps, index),
    };
  });
  const repairTotalMinor = years.reduce((sum, year) => sum + year.repairMinor, 0);
  const replacementTotalMinor = years.reduce((sum, year) => sum + year.replacementMinor, 0);
  return { input, years, repairTotalMinor, replacementTotalMinor, differenceMinor: repairTotalMinor - replacementTotalMinor };
}

export const comparisonAssumption = "Each comparison year represents a full year from today. The repair choice switches to replacement running costs when the equipment is replaced after the stated extension. Each choice includes at most one replacement, with no financing or resale value.";

export function buildFinanceReport(workspace: Workspace, property: Property, options: FinanceReportOptions): FinanceReport {
  const { asOf, horizon = 5, scenario = "base" } = options;
  const startYear = yearOf(asOf);
  const budgetYear = options.budgetYear ?? startYear;
  const stored = workspace.financeSettings?.find(item => item.propertyId === property.id);
  const settings: FinanceSettingsValues = stored ? {
    lowInflationBps: stored.lowInflationBps, baseInflationBps: stored.baseInflationBps,
    highInflationBps: stored.highInflationBps, openingReserveMinor: stored.openingReserveMinor,
    annualSavingsMinor: stored.annualSavingsMinor,
  } : { ...defaultFinanceSettings };
  const inflationBps = financeInflation(settings, scenario);
  const years: FinanceYear[] = Array.from({ length: horizon }, (_, index) => ({
    year: startYear + index, actualMinor: 0, committedMinor: 0, maintenanceMinor: 0,
    replacementMinor: 0, renovationMinor: 0, totalMinor: 0, savingsMinor: 0, closingReserveMinor: 0,
    assumptions: [],
  }));
  const rows = new Map(years.map(year => [year.year, year]));
  const expenses = new Map(workspace.expenses
    .filter(item => item.propertyId === property.id && item.currency === property.currency)
    .map(item => [item.id, item]));
  const budget: FinanceBudgetResult = {
    year: budgetYear,
    budgetMinor: workspace.financeBudgets?.find(item => item.propertyId === property.id && item.year === budgetYear)?.budgetMinor,
    actualMinor: 0, committedMinor: 0,
  };
  for (const expense of expenses.values()) {
    const year = yearOf(expense.date);
    const key = expense.date <= asOf ? "actualMinor" : "committedMinor";
    const row = rows.get(year);
    if (row) row[key] += expense.amountMinor;
    if (year === budgetYear) budget[key] += expense.amountMinor;
  }
  if (budget.budgetMinor !== undefined) budget.varianceMinor = budget.budgetMinor - budget.actualMinor;

  const assets = workspace.assets.filter(asset => asset.propertyId === property.id && !asset.retiredOn);
  const installedDates = new Map(assets.map(asset => [asset.id, asset.installedOn]));
  const nextServices = new Map<string, Task>();
  for (const task of workspace.tasks) {
    if (task.propertyId !== property.id || task.status !== "open" || task.source !== "service" ||
        !task.assetId || !installedDates.has(task.assetId)) continue;
    const installedOn = installedDates.get(task.assetId);
    if (installedOn && task.dueOn < installedOn) continue;
    const existing = nextServices.get(task.assetId);
    if (!existing || task.dueOn < existing.dueOn) nextServices.set(task.assetId, task);
  }
  for (const asset of assets) {
    addMaintenance(asset, nextServices.get(asset.id)?.dueOn, asOf, rows, inflationBps);
    addReplacements(asset, asOf, rows, inflationBps);
  }

  const projects = (workspace.financeProjects ?? []).filter(item => item.propertyId === property.id)
    .sort((a, b) => a.plannedOn.localeCompare(b.plannedOn) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
    .map(project => {
      let actualMinor = 0;
      let committedMinor = 0;
      for (const id of new Set(project.expenseIds)) {
        const expense = expenses.get(id);
        if (!expense) continue;
        if (expense.date <= asOf) actualMinor += expense.amountMinor;
        else committedMinor += expense.amountMinor;
      }
      const active = project.status === "planned" || project.status === "inProgress";
      const remainingMinor = active ? Math.max(0, project.estimateMinor - actualMinor - committedMinor) : 0;
      const year = Math.max(startYear, yearOf(project.plannedOn));
      const row = rows.get(year);
      if (row && remainingMinor > 0) {
        row.renovationMinor += inflated(remainingMinor, inflationBps, year - startYear);
        row.assumptions.push(`${project.name}: estimate remaining after linked expenses${project.plannedOn < asOf ? ", carried forward" : ""}.`);
      }
      return { ...project, actualMinor, committedMinor, remainingMinor };
    });

  let totalMinor = 0;
  let remainingCostsMinor = 0;
  let savingsMinor = 0;
  let savingsMonths = 0;
  let suggestedMonthlySavingsMinor = 0;
  let firstShortfallYear: number | undefined;
  for (const row of years) {
    const remaining = row.committedMinor + row.maintenanceMinor + row.replacementMinor + row.renovationMinor;
    const months = row.year === startYear ? 13 - monthOf(asOf) : 12;
    row.savingsMinor = Math.round(settings.annualSavingsMinor * months / 12);
    savingsMonths += months;
    savingsMinor += row.savingsMinor;
    remainingCostsMinor += remaining;
    row.totalMinor = row.actualMinor + remaining;
    totalMinor += row.totalMinor;
    row.closingReserveMinor = settings.openingReserveMinor + savingsMinor - remainingCostsMinor;
    suggestedMonthlySavingsMinor = Math.max(suggestedMonthlySavingsMinor,
      Math.ceil((remainingCostsMinor - settings.openingReserveMinor) / savingsMonths));
    if (row.closingReserveMinor < 0 && firstShortfallYear === undefined) firstShortfallYear = row.year;
  }

  return {
    propertyId: property.id, propertyName: property.name, currency: property.currency, timeZone: property.timeZone,
    asOf, horizon, scenario, inflationBps, settings, years, totalMinor, remainingCostsMinor,
    suggestedMonthlySavingsMinor, firstShortfallYear, budget, projects,
    assumptions: [
      "Years follow the property calendar. The current year includes recorded spending through the report date and forecasts costs still ahead. Future-dated expenses are commitments.",
      "Service uses the next scheduled visit on or after installation and the equipment service interval. When the current equipment has no scheduled visit, service starts one interval after installation or, if installation is unknown, the report date. Overdue service and replacements carry into the current year.",
      "Equipment estimates appear when the cost and timing are recorded. After replacement, the forecast uses the same service schedule and lifespan for the new equipment.",
      "Inflation compounds annually on estimates after the current year. Expenses keep their recorded amounts. A renovation forecasts its unpaid estimate in the planned year, or this year if overdue. Completed and cancelled projects cease forecasting.",
      "The opening reserve is today's balance. Future costs reduce it and savings increase it, starting with this month. The monthly savings estimate targets nonnegative year-end balances and may miss shortfalls earlier in a year.",
      "Link renovation expenses to credit them against the estimate. Record equipment maintenance and replacement completions to keep those schedules current. The annual budget is compared with paid expenses.",
    ],
    comparison: options.comparison && compareFinanceOptions(options.comparison, horizon, inflationBps, startYear),
  };
}
