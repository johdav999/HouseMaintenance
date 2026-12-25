import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, readdir, rmdir, unlink } from "node:fs/promises";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { pdfFixture, pdfTextPage } from "./test-pdf-workflow.mjs";

const sourceRoot = new URL("../src/", import.meta.url).href;
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.startsWith(sourceRoot) && specifier.startsWith(".") && !extname(specifier)) {
      const file = new URL(specifier + ".ts", context.parentURL);
      if (existsSync(file)) return next(file.href, context);
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url.startsWith(sourceRoot) && url.endsWith(".ts")) {
      return {
        shortCircuit: true,
        format: "module",
        source: ts.transpileModule(readFileSync(fileURLToPath(url), "utf8"), {
          compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, verbatimModuleSyntax: true },
        }).outputText,
      };
    }
    return next(url, context);
  },
});

const storage = await mkdtemp(join(tmpdir(), "house-maintenance-intelligence-"));
process.env.HOUSEMAINTENANCE_DB_PATH = join(storage, "workspace.sqlite");
process.env.HOUSEMAINTENANCE_DEMO = "0";
process.env.HOUSEMAINTENANCE_DATABASE_URL = "";
process.env.HOUSEMAINTENANCE_PUBLIC_ORIGIN = "";
process.env.HOUSEMAINTENANCE_ACCESS_TOKEN = "private-local-test-token";
process.env.OPENAI_API_KEY = "test-key-not-sent";
process.env.OPENAI_EVIDENCE_MODEL = "mock-evidence-model";
process.env.OPENAI_ASSISTANT_MODEL = "mock-assistant-model";

const app = "http://127.0.0.1:3000";
const authorization = "Bearer private-local-test-token";
function request(path, data, authenticated = true) {
  const headers = new Headers(authenticated ? { Authorization: authorization } : {});
  if (data) {
    headers.set("Content-Type", "application/json");
    headers.set("Origin", app);
  }
  return new Request(app + path, { method: data ? "POST" : "GET", headers, body: data ? JSON.stringify(data) : undefined });
}

async function body(response, code = 200) {
  const data = await response.json();
  assert.equal(response.status, code, JSON.stringify(data));
  assert.equal(response.headers.get("cache-control"), "no-store");
  return data;
}

const originalFetch = globalThis.fetch;
const providerCalls = [];
let providerExample = {};
globalThis.fetch = async (target, init) => {
  assert.equal(target, "https://api.openai.com/v1/responses");
  assert.equal(init.redirect, "error");
  const data = JSON.parse(init.body);
  assert.equal(data.store, false);
  providerCalls.push(data);
  return Response.json({ output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(providerExample) }] }] });
};

try {
  const { readWorkspace, writeWorkspace } = await import("../src/server/workspace-store.ts");
  const { saveAttachment } = await import("../src/server/workspace-attachments.ts");
  const { extractDocumentFields } = await import("../src/server/intelligence-documents.ts");
  const { answerConversation } = await import("../src/server/intelligence.ts");
  const documents = await import("../src/app/api/intelligence/documents/route.ts");
  const assistant = await import("../src/app/api/intelligence/assistant/route.ts");
  const workspaceApi = await import("../src/app/api/workspace/route.ts");

  const first = await writeWorkspace({ type: "addProperty", name: "Main house", location: "Stockholm", currency: "SEK", timeZone: "Europe/Stockholm" });
  const property = first.properties[0];
  const propertyId = property.id;
  const second = await writeWorkspace({ type: "addProperty", name: "Workshop", location: "Lund", currency: "SEK", timeZone: "Europe/Stockholm" });
  const otherProperty = second.properties.at(-1);
  const setup = await writeWorkspace({ type: "addAsset", propertyId, name: "Utility pump", category: "Water", location: "Basement" });
  const asset = setup.assets[0];
  const scope = { propertyId, assetId: asset.id };
  const next = await writeWorkspace({ type: "addAsset", propertyId, name: "Sump monitor", category: "Water", location: "Garage" });
  const secondAsset = next.assets.at(-1);
  const other = await writeWorkspace({ type: "addAsset", propertyId: otherProperty.id, name: "Other ref", category: "Water", location: "Hallway" });
  await saveAttachment({ propertyId: otherProperty.id, assetId: other.assets.at(-1).id }, "manual", "Other manual.txt",
    Buffer.from("Other property confidential detail"));

  const invoiceText = [
    "Supplier: Pump Service", "Invoice number: PS-23", "Invoice date: 2026-03-16",
    "Description: Pump service visit", "Total: 1 235,75 SEK", "Manufacturer: Fountain",
    "Model: AP-11", "The pump carries factory serial FX-802", "Maintenance task: Inspect accessible pump inlet",
    "Maintenance instruction: Record debris visible around the inlet.",
    "Next service: 2027-03-16", "Maintenance interval: 12 months",
  ].join("\n");
  const invoice = await saveAttachment(scope, "invoice", "Service invoice.txt", Buffer.from(invoiceText));
  const duplicate = await saveAttachment(scope, "other", "Renamed invoice.txt", Buffer.from(invoiceText));
  assert.equal(duplicate.duplicate, true);
  assert.equal(duplicate.id, invoice.id);
  await saveAttachment({ propertyId, assetId: secondAsset.id }, "manual", "Monitor notes.txt",
    Buffer.from("Inspection marker: reed switch. Other notes."));
  const manual = await saveAttachment(scope, "manual", "Pump manual.txt", Buffer.from(
    "Lint shield: look through the clear inspection window. The AP-11 uses a removable filter basket.",
  ));
  const listPath = `/api/intelligence/documents?propertyId=${propertyId}`;
  const detailPath = listPath + `&id=${invoice.id}&assetId=${asset.id}`;
  await body(await documents.GET(request(listPath, undefined, false)), 401);
  assert.equal((await body(await documents.GET(request(listPath)))).documents.length, 3);
  const search = await body(await documents.GET(request(listPath + "&q=reed%20switch")));
  assert.equal(search.documents.length, 1);
  assert.match(search.documents[0].excerpt, /reed switch/);
  assert.equal((await body(await documents.GET(request(listPath + "&q=confidential")))).documents.length, 0);

  const reviewed = await body(await documents.GET(request(detailPath)));
  assert.equal(providerCalls.length, 0);
  assert.equal(reviewed.proposals.find((proposal) => proposal.kind === "expense").fields.amount.value, "1235.75");
  assert.match(reviewed.proposals.find((proposal) => proposal.kind === "expense").fields.amount.excerpt, /SEK/);
  assert.equal(reviewed.proposals.length, 3);
  assert.equal((await readWorkspace()).expenses.length, 0);
  assert.equal(extractDocumentFields("Total: 12 USD", "invoice", "SEK").length, 0);
  assert.equal(extractDocumentFields("Model: XX\nModel: YY", "manual", "SEK").length, 0);

  const action = { ...scope, id: invoice.id, action: "apply" };
  await body(await documents.POST(request("/api/intelligence/documents", { ...action, kind: "equipment" })), 400);
  const applied = async (kind, fields, code = 201, document = invoice) =>
    body(await documents.POST(request("/api/intelligence/documents", {
      ...action, id: document.id, assetId: document.assetId, kind, fields, confirmed: true,
    })), code);
  await applied("equipment", { manufacturer: "Fountain", model: "AP-11" });
  await applied("maintenance", { title: "Inspect pump inlet", reason: "Confirm the area is clear.", dueOn: "2027-03-16", intervalMonths: "12" });
  const expense = { description: "Pump service visit", amount: "1235.75", date: "2026-03-16", supplier: "Pump Service", invoiceNumber: "PS-23" };
  await applied("expense", expense);
  await applied("expense", expense, 409);
  const mistaken = (await readWorkspace()).expenses[0];
  const removed = await writeWorkspace({ type: "removeExpense", propertyId, expenseId: mistaken.id });
  assert.equal(removed.expenses.length, 0);
  assert.equal(removed.documentApplications.length, 2, "Retain equipment and task applications");
  await applied("expense", expense);
  assert.notEqual((await readWorkspace()).expenses[0].id, mistaken.id);
  const scannedCopy = await saveAttachment({ propertyId, assetId: secondAsset.id }, "invoice", "Second scan.txt", Buffer.from(invoiceText + "\nSecond scan"));
  await applied("expense", { ...expense, invoiceNumber: "ps 23" }, 409, scannedCopy);
  const finalWorkspace = await readWorkspace();
  assert.equal(finalWorkspace.assets.find((item) => item.id === asset.id).location, "Basement");
  assert.equal(finalWorkspace.assets.find((item) => item.id === asset.id).model, "AP-11");
  assert.equal(finalWorkspace.expenses[0].amountMinor, 123575);
  assert.equal(finalWorkspace.expenses[0].sourceAttachmentId, invoice.id);
  assert.equal(finalWorkspace.documentApplications.length, 3);
  assert.equal(finalWorkspace.tasks.find((item) => item.title === "Inspect pump inlet").source, "manual");

  const send = async (data, code = 201) => body(await assistant.POST(request("/api/intelligence/assistant", {
    propertyId, turnId: randomUUID(), ...data,
  })), code);
  const turnId = randomUUID();
  const question = "What maintenance is due for the Utility pump?";
  const firstTurn = (await send({ turnId, question })).conversation;
  assert.match(firstTurn.turns[0].answer.text, /Inspect pump inlet/);
  assert.equal(firstTurn.turns[0].answer.sources[0].section, "Maintenance");
  assert.equal((await send({ turnId, question }, 200)).conversation.id, firstTurn.id);
  const followUp = (await send({ conversationId: firstTurn.id, question: "How much did I spend on it in 2026?" })).conversation;
  assert.match(followUp.turns.at(-1).answer.text, /Utility pump.+1,235\.75/s);
  await send({ propertyId: otherProperty.id, conversationId: followUp.id, question: "Is there a manual?" }, 404);
  const hazard = (await send({ question: "I smell gas in the basement", online: true })).conversation.turns[0].answer;
  assert.equal(hazard.urgency, "emergency");
  assert.equal((await send({ question: "There is smoke in the utility room. Is maintenance due?", online: true }))
    .conversation.turns[0].answer.urgency, "emergency");
  assert.equal(providerCalls.length, 0);
  const manualWorkspace = await readWorkspace();
  const manualAnswer = await answerConversation(manualWorkspace, property,
    "Find the Utility pump manual for the lint shield", undefined, { online: true, shareExcerpts: false });
  assert.equal(manualAnswer.method, "local");
  assert.equal(manualAnswer.sources[0].document.id, manual.id);
  assert.match(manualAnswer.sources[0].detail, /clear inspection window/);
  assert.equal(providerCalls.length, 0);
  providerExample = { answer: "The manual mentions a clear inspection window.", sourceIds: [`document:${manual.id}`] };
  const onlineAnswer = await answerConversation(manualWorkspace, property,
    "Find the Utility pump manual for the lint shield", undefined, { online: true, shareExcerpts: true });
  assert.equal(onlineAnswer.method, "openai");
  assert.match(providerCalls.at(-1).input[0].content[0].text, /clear inspection window/);
  providerExample = { answer: "Fabricated answer", sourceIds: ["unknown"] };
  const fallback = await answerConversation(manualWorkspace, property, question, undefined, { online: true, shareExcerpts: false });
  assert.equal(fallback.method, "local");
  assert.match(fallback.warning, /grounded answer/);
  providerExample = { answer: "The inlet inspection is due on 2027-03-19.", sourceIds: [firstTurn.turns[0].answer.sources[0].id] };
  assert.equal((await answerConversation(manualWorkspace, property, question, undefined,
    { online: true, shareExcerpts: false })).method, "local");
  const count = providerCalls.length;
  await body(await documents.POST(request("/api/intelligence/documents", { ...action, action: "extract", allowOnline: false })));
  assert.equal(providerCalls.length, count);
  providerExample = {
    equipment: {
      manufacturer: null, model: null, serialNumber: { value: "FX-802", excerpt: "The pump carries factory serial FX-802" },
      installedOn: null, warrantyExpiresOn: null, serviceIntervalMonths: null,
    },
    expense: { description: null, amount: null, date: null, supplier: null, invoiceNumber: null },
    maintenance: {
      title: null, reason: null, dueOn: { value: "2027-03-18", excerpt: "Next service: 2027-03-16" }, intervalMonths: null,
    },
  };
  const extracted = await body(await documents.POST(request("/api/intelligence/documents", { ...action, action: "extract", allowOnline: true })));
  assert.equal(extracted.method, "openai");
  assert.equal(extracted.proposals.find((proposal) => proposal.kind === "equipment").fields.serialNumber.value, "FX-802");
  assert.equal(extracted.proposals.find((proposal) => proposal.kind === "maintenance").fields.dueOn.value, "2027-03-16");
  assert.equal(providerCalls.length, count + 1);

  assert.equal((await readWorkspace()).conversations.find((item) => item.id === followUp.id).turns.length, 2);
  await body(await workspaceApi.POST(request("/api/workspace", {
    type: "deleteConversation", propertyId, conversationId: followUp.id, confirmed: true,
  })));
  assert.equal((await readWorkspace()).conversations.some((item) => item.id === followUp.id), false);

  const localPdf = await saveAttachment(scope, "invoice", "Pump invoice.pdf", pdfFixture([
    pdfTextPage(["Pump annual inspection", "Invoice number PDF-100", "Invoice date 2027-01-08", "Supplier: Water Services"]),
    pdfTextPage(["Total incl. VAT 240,50 SEK", "Description: Pump annual inspection"]),
  ]));
  const pdfReviewPath = listPath + `&id=${localPdf.id}&assetId=${asset.id}`;
  const pdfReview = await body(await documents.GET(request(pdfReviewPath)));
  const pdfExpense = pdfReview.proposals.find((proposal) => proposal.kind === "expense");
  assert.equal(pdfExpense.fields.date.value, "2027-01-08");
  assert.equal(pdfExpense.fields.date.page, 1);
  assert.equal(pdfExpense.fields.amount.value, "240.50");
  assert.equal(pdfExpense.fields.amount.page, 2);
  assert.equal(pdfReview.previewPages.length, 2);
  assert.equal((await readWorkspace()).expenses.length, 1);
  const pdfManual = await saveAttachment(scope, "manual", "Pump field guide.pdf", pdfFixture([
    pdfTextPage(["AP-11 field guide", "Access panel identification"]),
    pdfTextPage(["Balancing wedge is marked with blue paint."]),
  ]));
  const pdfSearch = await body(await documents.GET(request(listPath + "&q=balancing%20wedge")));
  assert.equal(pdfSearch.documents[0].id, pdfManual.id);
  assert.equal(pdfSearch.documents[0].excerptPage, 2);
  const pdfAnswer = (await send({ question: "Find the Utility pump manual mentioning the balancing wedge" })).conversation.turns[0].answer;
  assert.equal(pdfAnswer.sources[0].document.id, pdfManual.id);
  assert.match(pdfAnswer.sources[0].detail, /Page 2.+blue paint/i);

  const malformed = await saveAttachment(scope, "invoice", "Broken.pdf", Buffer.from("%PDF-1.4\nMissing document objects\n%%EOF"));
  const malformedReview = await body(await documents.GET(request(listPath + `&id=${malformed.id}&assetId=${asset.id}`)));
  assert.equal(malformedReview.proposals.length, 0);
  assert.match(malformedReview.localNote, /text could not be read|local limits/);
  const imageOnly = await saveAttachment(scope, "other", "Scanned.pdf", pdfFixture([
    "q 175 0 0 175 45 450 cm BI /W 1 /H 1 /CS /RGB /BPC 8 /F /AHx ID ff0000> EI Q",
  ]));
  const imageReview = await body(await documents.GET(request(listPath + `&id=${imageOnly.id}&assetId=${asset.id}`)));
  assert.equal(imageReview.proposals.length, 0);
  assert.match(imageReview.localNote, /no selectable text/i);
  const extended = await saveAttachment(scope, "manual", "Extended manual.pdf", pdfFixture([
    ...Array.from({ length: 15 }, (_, index) => pdfTextPage([`Pump documentation page ${index + 1}`])),
    pdfTextPage(["hidden after page limit"]),
  ]));
  const capped = await body(await documents.GET(request(listPath + `&id=${extended.id}&assetId=${asset.id}`)));
  assert.equal(capped.previewPages.length, 15);
  assert.equal(capped.truncated, true);
  const cappedSearch = await body(await documents.GET(request(listPath + "&q=hidden%20after%20page%20limit")));
  assert.equal(cappedSearch.documents.length, 0);
  assert.equal(cappedSearch.pdfSearchLimited, true);
  assert.equal(providerCalls.length, count + 1);
  const planning = await import("../src/app/api/planning/route.ts");
  await writeWorkspace({ type: "addAsset", propertyId, name: "Outdoor water pipe", category: "Water", location: "Garden" });
  const suggestionsPath = "/api/planning?propertyId=" + propertyId;
  const suggestions = (await body(await planning.GET(request(suggestionsPath)))).suggestions;
  const pipe = suggestions.find(item => item.title.includes("Outdoor water pipe"));
  assert.ok(pipe);
  const before = await readWorkspace();
  const weatherApi = globalThis.fetch;
  let weatherCalls = 0;
  let offline = false;
  globalThis.fetch = async (target, init) => {
    if (typeof target === "string") return weatherApi(target, init);
    weatherCalls++;
    if (offline) throw new Error("Offline");
    if (target.host === "geocoding-api.open-meteo.com") {
      assert.equal(target.searchParams.get("name"), "Uppsala");
      return Response.json({ results: [{ name: "Uppsala", latitude: 59.86, longitude: 17.64 }] });
    }
    assert.equal(target.host, "api.open-meteo.com");
    return Response.json({ daily: { time: ["2027-01-08", "2027-01-09", "2027-01-10"], temperature_2m_min: [2, -4, 0] } });
  };
  const plan = async (ai, fields = {}, code = 200) =>
    body(await planning.POST(request("/api/planning", { city: "Uppsala", propertyId, ai, ...fields })), code);
  await plan(false, { city: "12 Example St" }, 400);
  await plan(false, { propertyId: "unknown-property" }, 404);
  assert.equal(weatherCalls, 0);
  const forecast = await plan(false);
  assert.equal(forecast.freezeRisk, true);
  assert.ok(forecast.priorities.includes(pipe.key));
  assert.equal(providerCalls.length, count + 1);
  providerExample = { indexes: [0] };
  const ranked = await plan(true);
  assert.equal(ranked.warnings.length, 0);
  const payload = JSON.stringify(providerCalls.at(-1));
  for (const secret of [propertyId, "Other ref", "Other property confidential detail", "Stockholm", "Basement", asset.id]) {
    assert.ok(!payload.includes(secret), "Do not send property identifiers, other properties, saved addresses, locations or files.");
  }
  assert.ok(payload.includes("Outdoor water pipe"));
  assert.ok(ranked.priorities.every(key => suggestions.some(item => item.key === key)));
  for (const indexes of [[99], [-1], [0, 0], ["0"], [0, 1, 2, 3]]) {
    providerExample = { indexes };
    const invalid = await plan(true);
    assert.match(invalid.warnings.join(" "), /ranking failed/);
    assert.deepEqual(invalid.priorities, forecast.priorities);
  }
  offline = true;
  process.env.OPENAI_API_KEY = "";
  const unavailable = await plan(true);
  assert.equal(unavailable.warnings.length, 2);
  assert.deepEqual((await body(await planning.GET(request(suggestionsPath)))).suggestions, suggestions);
  assert.deepEqual((await readWorkspace()).tasks, before.tasks);
  console.log("Scoped, consent-based weather and ranking checks passed with local provider fixtures.");
  console.log("Document review, duplicate handling, assistant grounding, provider consent, and persisted conversation checks passed.");
} finally {
  globalThis.fetch = originalFetch;
  hooks.deregister();
  for (const name of await readdir(storage)) await unlink(join(storage, name));
  await rmdir(storage);
}
