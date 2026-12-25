import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, rmdir, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crc32, inflateRawSync } from "node:zlib";
import { getDocumentProxy } from "unpdf";
import { hooks } from "./register-typescript.mjs";

const storage = await mkdtemp(join(tmpdir(), "house-maintenance-finance-"));
process.env.HOUSEMAINTENANCE_DB_PATH = join(storage, "workspace.sqlite");
process.env.HOUSEMAINTENANCE_DEMO = "0";
process.env.HOUSEMAINTENANCE_DATABASE_URL = "";
process.env.HOUSEMAINTENANCE_PUBLIC_ORIGIN = "";
process.env.HOUSEMAINTENANCE_ACCESS_TOKEN = "private-local-finance-token";

const app = "http://127.0.0.1:3000";
const bearer = { Authorization: "Bearer private-local-finance-token" };
function request(path, data, access = bearer) {
  const headers = new Headers(access);
  if (data) headers.set("Content-Type", "application/json");
  return new Request(app + path, { method: data ? "POST" : "GET", headers, body: data ? JSON.stringify(data) : undefined });
}

async function json(response, status = 200) {
  const value = await response.json();
  assert.equal(response.status, status, JSON.stringify(value));
  assert.equal(response.headers.get("cache-control"), "no-store");
  return value;
}

function unzipSpreadsheet(buffer) {
  const entries = new Map();
  let offset = 0;
  while (buffer.readUInt32LE(offset) === 0x04034b50) {
    const header = offset;
    const size = buffer.readUInt32LE(header + 18);
    const length = buffer.readUInt16LE(header + 26);
    const filename = buffer.toString("utf8", header + 30, header + 30 + length);
    const start = header + 30 + length + buffer.readUInt16LE(header + 28);
    const bytes = inflateRawSync(buffer.subarray(start, start + size));
    assert.equal(crc32(bytes), buffer.readUInt32LE(header + 14));
    assert.equal(bytes.length, buffer.readUInt32LE(header + 22));
    entries.set(filename, bytes.toString("utf8"));
    offset = start + size;
  }
  assert.equal(buffer.readUInt32LE(offset), 0x02014b50);
  assert.equal(buffer.readUInt32LE(buffer.length - 22), 0x06054b50);
  assert.equal(buffer.readUInt32LE(buffer.length - 6), offset);
  return entries;
}

try {
  const { buildFinanceReport, compareFinanceOptions } = await import("../src/domain/finance.ts");
  const { financePdf, financeWorkbook } = await import("../src/server/finance-exports.ts");
  const { buildFinanceAnswer, financeForecastContext, isFinanceForecastQuestion } = await import("../src/server/intelligence-finance.ts");
  const { currentDate } = await import("../src/server/workspace-validation.ts");
  const { emptyWorkspace } = await import("../src/server/workspace-seed.ts");
  const finance = await import("../src/app/api/finance/route.ts");
  const workspaceApi = await import("../src/app/api/workspace/route.ts");
  const household = await import("../src/app/api/household/route.ts");
  const session = await import("../src/app/api/workspace/session/route.ts");
  const property = { id: "p", name: "Åkern (renovation) \\ test", currency: "SEK", timeZone: "Europe/Stockholm", location: "Example" };
  const settings = { lowInflationBps: -300, baseInflationBps: 250, highInflationBps: 550,
    openingReserveMinor: 20_000, annualSavingsMinor: 12_000 };
  const renovation = {
    name: '=Budget <Roof> & "Étude"', plannedOn: "2027-04-04", estimateMinor: 80_000,
    status: "inProgress", notes: "Include the downpipe.",
  };
  const workspace = emptyWorkspace();
  workspace.properties.push(property);
  workspace.financeSettings.push({ id: "s", propertyId: property.id, ...settings });
  workspace.financeBudgets.push({ id: "b", propertyId: property.id, year: 2026, budgetMinor: 5_000 });
  workspace.assets.push({
    id: "a", propertyId: property.id, name: "Gutters", category: "Exterior", location: "Roof",
    installedOn: "2024-06-08", replacementCostMinor: 30_000, lifespanYears: 3,
    serviceIntervalMonths: 3, serviceCostMinor: 1_000,
  });
  workspace.assets.push({ ...workspace.assets[0], id: "retired", retiredOn: "2026-03-01" });
  workspace.assets.push({ ...workspace.assets[0], id: "otherAsset", propertyId: "other" });
  workspace.tasks.push({ id: "t", propertyId: property.id, assetId: "a", source: "service", title: "Clean gutters",
    reason: "Scheduled maintenance", dueOn: "2026-08-31", status: "open" });
  for (const [id, date, amountMinor] of [
    ["priorInvoice", "2025-12-30", 10_000], ["currentInvoice", "2026-07-07", 5_000], ["committedInvoice", "2026-08-25", 7_000], ["unlinked", "2026-04-07", 900],
  ]) {
    workspace.expenses.push({ id, propertyId: property.id, currency: property.currency, date, amountMinor, description: id });
  }
  workspace.expenses.push({ ...workspace.expenses[0], id: "otherExpense", propertyId: "other", date: "2026-01-01" });
  workspace.financeProjects.push({
    id: "r", propertyId: property.id, expenseIds: ["priorInvoice", "currentInvoice", "committedInvoice", "currentInvoice", "otherExpense", "missing"],
    ...renovation,
  });
  const asOf = "2026-07-07";
  const report = buildFinanceReport(workspace, property, { asOf, horizon: 20 });
  assert.equal(report.years.length, 20);
  assert.equal(report.years.at(-1).year, 2045);
  assert.deepEqual(report.budget, { year: 2026, budgetMinor: 5000, actualMinor: 5900, committedMinor: 7000, varianceMinor: -900 });
  assert.equal(report.projects[0].actualMinor, 15_000);
  assert.equal(report.projects[0].remainingMinor, 58_000);
  assert.equal(report.years[0].totalMinor, 14_900);
  assert.equal(report.years[0].maintenanceMinor, 2_000);
  assert.equal(report.years[0].closingReserveMinor, 17_000);
  assert.equal(report.years[1].maintenanceMinor, 4_100);
  assert.equal(report.years[1].replacementMinor, 30_750);
  assert.equal(report.years[1].renovationMinor, 59_450);
  assert.equal(report.years[1].closingReserveMinor, -65_300);
  assert.equal(report.years[4].replacementMinor, Math.round(30_000 * 1.025 ** 4));
  assert.equal(report.firstShortfallYear, 2027);
  const low = buildFinanceReport(workspace, property, { asOf, horizon: 10, scenario: "low" });
  assert.equal(low.years.length, 10);
  assert.ok(low.years[1].totalMinor < report.years[1].totalMinor);
  assert.equal(low.years[0].totalMinor, report.years[0].totalMinor);
  assert.equal(buildFinanceReport(workspace, property, { asOf, budgetYear: 2025 }).budget.actualMinor, 10_000);
  workspace.financeProjects[0].status = "completed";
  assert.equal(buildFinanceReport(workspace, property, { asOf }).years[1].renovationMinor, 0);
  workspace.financeProjects[0].status = "cancelled";
  const cancelled = buildFinanceReport(workspace, property, { asOf });
  assert.equal(cancelled.years[1].renovationMinor, 0);
  assert.equal(cancelled.years[0].actualMinor, 5_900);
  assert.equal(cancelled.years[0].committedMinor, 7_000);
  workspace.financeProjects[0].status = "planned";
  workspace.financeProjects[0].plannedOn = "2026-01-01";
  assert.equal(buildFinanceReport(workspace, property, { asOf }).years[0].renovationMinor, 58_000);

  const zeroWorkspace = emptyWorkspace();
  zeroWorkspace.financeProjects.push({ id: "z", propertyId: property.id, name: "Siding", plannedOn: "2026-12-31",
    estimateMinor: 1_001, status: "planned", expenseIds: [] });
  assert.equal(buildFinanceReport(zeroWorkspace, property, { asOf }).suggestedMonthlySavingsMinor, 167);
  zeroWorkspace.financeSettings.push({ id: "z-settings", propertyId: property.id, ...settings,
    openingReserveMinor: 0, annualSavingsMinor: 1_200 });
  const december = buildFinanceReport(zeroWorkspace, property, { asOf: "2026-12-31" });
  assert.equal(december.suggestedMonthlySavingsMinor, 1_001);
  assert.equal(december.years[0].savingsMinor, 100);
  assert.equal(december.years[0].closingReserveMinor, -901);
  assert.equal(december.years[1].savingsMinor, 1_200);

  const replacementWorkspace = emptyWorkspace();
  replacementWorkspace.assets.push({ ...workspace.assets[0], installedOn: asOf, serviceIntervalMonths: 12 });
  replacementWorkspace.tasks.push({ ...workspace.tasks[0], dueOn: "2026-06-01" });
  replacementWorkspace.expenses.push({ id: "equipment-replacement", propertyId: property.id, assetId: workspace.assets[0].id,
    date: asOf, amountMinor: 30_000, description: "Installed new gutters", currency: property.currency });
  const replacement = buildFinanceReport(replacementWorkspace, property, { asOf });
  assert.equal(replacement.years[0].totalMinor, 30_000);
  assert.equal(replacement.years[0].maintenanceMinor, 0);
  assert.equal(replacement.years[1].maintenanceMinor, 1_025);
  assert.equal(replacement.years[3].replacementMinor, 32_307);

  const compared = { repairCostMinor: 10_000, replacementCostMinor: 50_000, annualRepairMinor: 2_000,
    annualReplacementMinor: 1_000, repairUseYears: 2 };
  const comparison = compareFinanceOptions(compared, 5, 0, 2026);
  assert.equal(comparison.repairTotalMinor, 67_000);
  assert.equal(comparison.replacementTotalMinor, 55_000);
  assert.equal(comparison.differenceMinor, 12_000);
  assert.equal(compareFinanceOptions({ ...compared, repairUseYears: 5 }, 5, 0, 2026).repairTotalMinor, 20_000);
  const midpoint = compareFinanceOptions({ ...compared, annualRepairMinor: 100 }, 5, 50, 2026);
  assert.equal(midpoint.years[1].repairMinor, 101);

  const question = "How much should I budget for maintenance over the next ten years?";
  assert.equal(isFinanceForecastQuestion(question), true);
  assert.equal(isFinanceForecastQuestion("What did I spend in the last five years?"), false);
  assert.equal(isFinanceForecastQuestion("How much have I spent this year?"), false);
  assert.equal(isFinanceForecastQuestion("What are the recorded payments for next month?"), false);
  assert.equal(isFinanceForecastQuestion("How much should I save for maintenance?"), true);
  assert.equal(isFinanceForecastQuestion("Show the humidity forecast."), false);
  const grounded = buildFinanceAnswer(workspace, property, question);
  const displayedForecast = buildFinanceReport(workspace, property, { asOf: currentDate(property.timeZone), horizon: 10 });
  const formatter = new Intl.NumberFormat("en", { style: "currency", currency: "SEK", currencyDisplay: "code" });
  assert.match(grounded.text, /10-year plan/);
  assert.ok(grounded.text.includes(formatter.format(displayedForecast.remainingCostsMinor / 100)));
  assert.ok(grounded.text.includes(formatter.format(displayedForecast.years.reduce((sum, item) => sum + item.maintenanceMinor, 0) / 100)));
  assert.equal(grounded.method, "local");
  assert.deepEqual(grounded.sources.map(item => [item.id, item.section]), [["finance-forecast:p:10:base", "Costs"]]);
  const high = buildFinanceAnswer(workspace, property, "What about the high inflation scenario?", question);
  assert.match(high.text, /10-year plan.*high inflation of 5\.5%/);
  const lowAgain = buildFinanceAnswer(workspace, property, "And low inflation?", financeForecastContext(high));
  assert.match(lowAgain.text, /10-year plan.*low inflation of -3%/);
  assert.match(buildFinanceAnswer(workspace, property, "How about twenty years?", question).text, /20-year plan/);
  assert.match(buildFinanceAnswer(workspace, property, "How much should I budget for ten years of electricity?").text, /consumption and tariffs/);
  assert.match(buildFinanceAnswer(workspace, property, "Show me a cost forecast for 12 years.").text, /5-, 10- and 20-year forecasts/);
  assert.match(buildFinanceAnswer(emptyWorkspace(), property, question).text, /no projected costs/);

  const exportReport = { ...report, comparison };
  const spreadsheet = unzipSpreadsheet(financeWorkbook(exportReport));
  assert.equal(spreadsheet.size, 11);
  assert.match(spreadsheet.get("xl/workbook.xml"), /Repair or replace/);
  assert.match(spreadsheet.get("xl/styles.xml"), /formatCode="#,##0.00"/);
  assert.match(spreadsheet.get("xl/worksheets/sheet1.xml"), /<c r="B2" s="2"><v>59<\/v><\/c>/);
  assert.match(spreadsheet.get("xl/worksheets/sheet3.xml"), /t="inlineStr"><is><t xml:space="preserve">=Budget &lt;Roof&gt; &amp; &quot;Étude&quot;/);
  assert.doesNotMatch(spreadsheet.get("xl/worksheets/sheet3.xml"), /<f>/);
  const pdf = await getDocumentProxy(new Uint8Array(financePdf(exportReport)), { isEvalSupported: false });
  try {
    assert.ok(pdf.numPages > 1);
    const pages = [];
    for (let index = 1; index <= pdf.numPages; index++) {
      const page = await pdf.getPage(index);
      pages.push((await page.getTextContent()).items.map(item => item.str).join(" "));
    }
    assert.match(pages[0], /Åkern \(renovation\) \\ test/);
    assert.match(pages.join(" "), /Equipment and project estimates by year/);
    assert.match(pages.join(" "), /=Budget <Roof> & "Étude"/);
  } finally {
    await pdf.loadingTask.destroy();
  }

  const save = async (value, status, access) => json(await workspaceApi.POST(request("/api/workspace", value, access)), status);
  const setup = { type: "addProperty", name: "First property", currency: "SEK", timeZone: "Europe/Stockholm", location: "Example" };
  const { id: propertyId } = (await save(setup)).properties[0];
  const { id: secondId } = (await save({ ...setup, name: "Second property" })).properties[1];
  const command = (value, status, access) => save({ propertyId, ...value }, status, access);
  const reportPath = `/api/finance?propertyId=${propertyId}`;
  const get = async (query = "", status, access) => json(await finance.GET(request(reportPath + query, undefined, access)), status);
  await get("", 401, {});
  await get("", 403, { ...bearer, Origin: "https://other.example" });
  await get("&horizon=11", 400);
  await get("&scenario=experimental", 400);
  await get("&budgetYear=2027.5", 400);
  await get("&repairCostMinor=100", 400);
  await get("&format=csv", 400);
  await command({ type: "setFinanceSettings", ...settings, lowInflationBps: 600 }, 400);
  await command({ type: "setFinanceSettings", ...settings, annualSavingsMinor: 1.5 }, 400);
  const expectedDefaults = (await get()).settings;
  const initialSettings = (await command({ type: "setFinanceSettings", ...settings, expectedSettings: expectedDefaults })).financeSettings;
  const updatedSettings = (await command({ type: "setFinanceSettings", ...settings, annualSavingsMinor: 1_300 })).financeSettings;
  assert.equal(initialSettings[0].id, updatedSettings[0].id);
  assert.equal(updatedSettings.length, 1);
  const conflict = await command({
    type: "setFinanceSettings", ...settings, openingReserveMinor: 21_000, expectedSettings: settings,
  }, 409);
  assert.match(conflict.error, /Load the saved settings and reapply your edits/);
  const expectedSettings = (await get()).settings;
  assert.deepEqual(expectedSettings, { ...settings, annualSavingsMinor: 1_300 });
  await command({ type: "setFinanceSettings", ...settings, propertyId: secondId, annualSavingsMinor: 2_500 });
  await command({ type: "setFinanceBudget", year: 2027, budgetMinor: -1 }, 400);
  await command({ type: "setFinanceBudget", year: 2027, budgetMinor: 0 });
  assert.equal((await get("&budgetYear=2027")).budget.budgetMinor, 0);
  await command({ type: "setFinanceBudget", year: 2027, budgetMinor: 5200 });
  await command({ type: "setFinanceBudget", year: 2026, budgetMinor: 4500 });
  await command({ type: "removeFinanceBudget", year: 2026 });
  const savedSettings = { type: "setFinanceSettings", ...expectedSettings, openingReserveMinor: 21_000, expectedSettings };
  await command(savedSettings);
  await command(savedSettings);
  assert.equal((await get()).settings.openingReserveMinor, 21_000);
  const otherReport = await json(await finance.GET(request(`/api/finance?propertyId=${secondId}`)));
  assert.equal(otherReport.settings.annualSavingsMinor, 2_500);
  const newProject = { type: "addFinanceProject", requestId: randomUUID(), ...renovation };
  const projectId = (await command(newProject)).financeProjects[0].id;
  assert.equal((await command(newProject)).financeProjects.length, 1);
  await command({ ...newProject, name: "Different project" }, 409);
  await command({ ...newProject, requestId: randomUUID(), name: renovation.name.toLowerCase() }, 409);
  await command({ ...newProject, requestId: randomUUID(), plannedOn: "2027-02-29" }, 400);
  const otherProject = (await command({ ...newProject, name: "Bathroom", requestId: randomUUID() })).financeProjects[1].id;
  const expense = { type: "addExpense", description: "Scope deposit", amountMinor: 30_000, date: "2024-02-29" };
  const expenseId = (await command(expense)).expenses[0].id;
  const foreignExpense = (await command({ ...expense, propertyId: secondId })).expenses[1].id;
  const link = { type: "setFinanceExpenseLink", projectId, expenseId, linked: true };
  await command({ ...link, linked: "true" }, 400);
  await command({ ...link, expenseId: foreignExpense }, 404);
  await command({ ...link, expenseId: foreignExpense, linked: false }, 404);
  await command(link);
  assert.deepEqual((await command(link)).financeProjects[0].expenseIds, [expenseId]);
  await command({ ...link, projectId: otherProject }, 409);
  await command({ ...link, propertyId: secondId }, 404);
  await command({ type: "updateFinanceProject", projectId, ...renovation, estimateMinor: 90_000 });
  const persisted = await get("&budgetYear=2027&horizon=10&scenario=high");
  assert.equal(persisted.years.length, 10);
  assert.equal(persisted.inflationBps, 550);
  assert.equal(persisted.budget.budgetMinor, 5200);
  assert.equal(persisted.projects.find(item => item.id === projectId).remainingMinor, 60_000);
  const queriedComparison = await get("&repairCostMinor=10000&replacementCostMinor=50000&repairUseYears=2&annualRepairMinor=2000&annualReplacementMinor=1000");
  assert.equal(queriedComparison.comparison.input.repairUseYears, 2);
  await command({ ...setup, type: "updateProperty", currency: "USD" }, 409);
  assert.equal((await command({ type: "removeExpense", expenseId })).financeProjects[0].expenseIds.length, 0);
  const snapshot = await json(await workspaceApi.GET(request("/api/workspace")));
  assert.equal(snapshot.forecast.filter(item => item.propertyId === propertyId).length, 5);
  await command({ type: "removeFinanceProject", projectId: otherProject });
  assert.equal((await get()).projects.length, 1);

  const anonymousSignIn = await session.POST(request("/api/workspace/session", {}));
  assert.equal(anonymousSignIn.status, 204);
  const bootstrap = { Cookie: anonymousSignIn.headers.get("set-cookie").split(";")[0] };
  const claim = await household.POST(request("/api/household", { action: "claim", confirmed: true, username: "test.owner",
    name: "Finance owner", password: "Disposable finance password 136" }, bootstrap));
  assert.equal(claim.status, 204);
  const ownerCookie = { Cookie: claim.headers.get("set-cookie").split(";")[0] };
  for (const role of ["viewer", "editor"]) {
    const member = { username: `test.${role}`, password: "Disposable finance password 227" };
    const created = await household.POST(request("/api/household", { action: "addMember", name: `Test ${role}`, role, ...member }, ownerCookie));
    assert.equal(created.status, 204);
    const signedIn = await session.POST(request("/api/workspace/session", member, {}));
    assert.equal(signedIn.status, 204);
    const access = { Cookie: signedIn.headers.get("set-cookie").split(";")[0] };
    assert.equal((await get("", 200, access)).currency, "SEK");
    const response = await finance.GET(request(reportPath + "&format=xlsx", undefined, access));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.match(response.headers.get("content-disposition"), /attachment;.*\.xlsx/);
    assert.match(response.headers.get("content-type"), /spreadsheetml\.sheet/);
    assert.ok(unzipSpreadsheet(Buffer.from(await response.arrayBuffer())).has("xl/worksheets/sheet1.xml"));
    await command({ type: "setFinanceBudget", year: 2027, budgetMinor: 1 }, 403, access);
    await command({ type: "removeFinanceProject", projectId }, 403, access);
    await command({ ...newProject, name: "Paint", requestId: randomUUID() }, role === "viewer" ? 403 : 200, access);
  }
  const pdfResponse = await finance.GET(request(reportPath + "&format=pdf", undefined, ownerCookie));
  assert.equal(pdfResponse.status, 200);
  assert.equal(pdfResponse.headers.get("content-type"), "application/pdf");
  assert.match(Buffer.from(await pdfResponse.arrayBuffer()).toString("ascii", 0, 8), /^%PDF-1\.4/);
  console.log("Financial planning, property scope, roles, SQLite persistence, Excel and PDF checks passed.");
} finally {
  hooks.deregister();
  for (const name of await readdir(storage)) await unlink(join(storage, name));
  await rmdir(storage);
}
