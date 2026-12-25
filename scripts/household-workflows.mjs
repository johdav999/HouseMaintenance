import { testAdministration } from "./administration-workflows.mjs";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";

const sessionPath = "/api/workspace/session";
const api = "/api/workspace";
const accountPath = "/api/household";
const password = () => randomBytes(22).toString("base64url");
const cookieOf = response => ({ Cookie: response.headers.get("set-cookie").split(";")[0] });
const json = (headers, body) => ({
  method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify(body),
});

export async function testHouseholdWorkflows({ request, authorization, bootstrap, propertyId, assetId, documentId }) {
  const snapshot = async headers => (await request(api, { headers })).json();
  const post = async (path, headers, body, status = 200) =>
    (await request(path, json(headers, body), status)).json();
  const member = (headers, body, status = 204) => request(accountPath, json(headers, body), status);
  const command = (headers, body, status) => post(api, headers, { propertyId, ...body }, status);
  const signIn = async (username, password) => cookieOf(await request(sessionPath, json({}, { username, password }), 204));
  await request("/api/administration", { headers: authorization }, 403);
  const ownerPassword = password();
  const editorPassword = password();
  const credentials = { username: "test.owner", name: "Test Owner", password: ownerPassword };
  const initialAccess = { Cookie: bootstrap };
  await member({}, { action: "claim", ...credentials, confirmed: true }, 401);
  await member(initialAccess, { action: "claim", ...credentials }, 400);
  const owner = cookieOf(await member(initialAccess, { action: "claim", ...credentials, confirmed: true }));
  const ownerAccess = (await snapshot(owner)).access;
  assert.equal(ownerAccess.role, "owner");
  await member(owner, { action: "setRole", role: "viewer", userId: ownerAccess.userId, confirmed: true }, 409);
  await member(owner, { action: "removeMember", userId: ownerAccess.userId, confirmed: true }, 409);
  await request(api, { headers: authorization }, 401);
  await request(sessionPath, { method: "POST", headers: authorization }, 401);
  await request(api, { headers: initialAccess }, 401);
  await request(sessionPath, json({}, { ...credentials, password: password() }), 401);
  await member(owner, { action: "claim", ...credentials, confirmed: true }, 409);
  await member(owner, { action: "addMember", name: "Assistant", username: "test.member", role: "owner", password: editorPassword }, 400);
  await member(owner, { action: "addMember", name: "Assistant", username: "test.member", role: "viewer", password: editorPassword });
  await member(owner, { action: "addMember", name: "Taken", username: "TEST.MEMBER", role: "viewer", password: password() }, 409);
  const viewer = await signIn("TEST.MEMBER", editorPassword);
  await request("/api/administration", { headers: viewer }, 403);
  const first = await snapshot(viewer);
  assert.equal(first.access.role, "viewer");
  assert.equal(first.properties[0].id, propertyId);
  assert.ok(!JSON.stringify(first).includes("scrypt-v1"));
  assert.equal(first.access.members.find(person => person.role === "owner").username, undefined);
  const userId = first.access.userId;
  await command(viewer, { type: "addTask", title: "Test" }, 403);
  await member(viewer, { action: "setRole", role: "editor", userId, confirmed: true }, 403);
  const qs = new URLSearchParams({ propertyId, assetId });
  const docPath = "/api/attachments/" + documentId + "?" + qs;
  await request(docPath, { headers: viewer });
  await request(docPath, { ...json(viewer, { confirmed: true }), method: "DELETE" }, 403);
  for (const path of ["/api/attachments", "/api/evidence", "/api/intelligence/assistant", "/api/intelligence/documents"]) {
    await request(path, json(viewer, { propertyId }), 403);
  }
  await request(api, { headers: { ...viewer, Origin: "https://another.example" } }, 403);
  const device = await (await member(viewer, { action: "issueDevice", currentPassword: editorPassword }, 200)).json();
  const phone = { Authorization: "Bearer " + device.deviceToken };
  assert.equal((await snapshot(phone)).access.role, "viewer");
  await command(phone, { type: "addProperty" }, 403);
  await member(owner, { action: "setRole", userId, role: "editor", confirmed: true });
  await request(api, { headers: viewer }, 401);
  await request(api, { headers: phone }, 401);
  const editor = await signIn("test.member", editorPassword);
  await testAdministration({ request, owner, editor, post, command, snapshot, propertyId, assetId, documentId });
  for (const type of ["setFinanceSettings", "setFinanceBudget", "removeFinanceBudget", "removeFinanceProject",
    "setSensorIngestion", "createSensor", "updateSensor"]) await command(editor, { type }, 403);
  await command(editor, { type: "addProperty" }, 403);
  await command(editor, { type: "  approveQuote  " }, 403);
  await command(editor, { type: "removeExpense", expenseId: first.expenses[0].id }, 403);
  await member(editor, { action: "removeMember", userId, confirmed: true }, 403);
  const other = (await command(owner, {
    type: "addProperty", name: "Second property", currency: "SEK", timeZone: "Europe/Stockholm", location: "Gothenburg",
  })).properties.at(-1).id;
  const room = (await command(editor, { type: "addRoom", name: "Boiler room", floor: "Basement" })).rooms.at(-1);
  await command(editor, { type: "updateRoom", roomId: room.id, name: "Utility", floor: "Ground" });
  await command(editor, { type: "addRoom", name: "Utility", floor: "ground" }, 409);
  await command(editor, { type: "placeAsset", propertyId: other, roomId: room.id, assetId }, 404);
  await command(editor, { type: "addAsset", propertyId: other, roomId: room.id,
    name: "Other", location: "Kitchen", category: "HVAC" }, 404);
  const asset = first.assets.find(item => item.id === assetId);
  const updated = await command(editor, { ...asset, type: "updateAsset", roomId: room.id, condition: "fair", assetId });
  assert.equal(updated.assets[0].roomId, room.id);
  assert.equal(updated.assets[0].condition, "fair");
  const task = updated.tasks.find(item => item.source === "service" && item.status === "open");
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Stockholm" }).format(new Date());
  const later = new Date(Date.parse(today) + 2 * 86400000).toISOString().slice(0, 10);
  const changes = { type: "updateTaskPlan", taskId: task.id, dueOn: later, appointmentOn: later, snoozedUntil: later };
  await command(editor, { ...changes, assigneeId: "unknown" }, 404);
  const planned = (await command(editor, { ...changes, assigneeId: userId })).tasks.find(item => item.id === task.id);
  assert.equal(planned.assigneeId, userId);
  assert.equal(planned.snoozedUntil, later);
  const resumed = (await command(editor, { type: "updateTaskPlan", taskId: task.id, snoozedUntil: "" }))
    .tasks.find(item => item.id === task.id);
  assert.equal(resumed.assigneeId, userId);
  assert.equal(resumed.dueOn, later);
  assert.equal(resumed.appointmentOn, later);
  assert.equal(resumed.snoozedUntil, undefined);
  await command(editor, { type: "updateTaskPlan", taskId: task.id, snoozedUntil: later });
  const moved = await command(editor, { ...updated.assets[0], type: "updateAsset", assetId, condition: "good" });
  assert.equal(moved.tasks.find(item => item.id === task.id).dueOn, later);
  const placed = await command(editor, { type: "placeAsset", roomId: room.id, assetId, condition: "fair" });
  assert.equal(placed.tasks.find(item => item.id === task.id).dueOn, later);
  assert.equal(placed.assets.find(item => item.id === assetId).serviceCostMinor, asset.serviceCostMinor);
  await command(editor, { type: "addAsset", name: "Roof drainage", location: "Garage", category: "Gutters", condition: "poor" });
  const garage = (await command(editor, { type: "addRoom", name: "Garage", floor: "Ground" })).rooms.at(-1);
  const roof = (await snapshot(editor)).assets.at(-1);
  await command(editor, { type: "placeAsset", roomId: garage.id, assetId: roof.id });
  const shifted = await command(editor, { type: "placeAsset", roomId: room.id, assetId: roof.id });
  assert.equal(shifted.assets.at(-1).location, "Utility");
  const renamed = await command(editor, { type: "updateRoom", roomId: room.id, name: "Utility space", floor: "Ground" });
  assert.equal(renamed.assets.at(-1).location, "Utility space");
  assert.equal(renamed.assets[0].location, "Utility room");
  await command(owner, { type: "removeRoom", roomId: garage.id });
  await command(editor, { type: "addAsset", name: "Supply pipe", category: "Water", location: "Garage" });
  const planPath = "/api/planning?propertyId=" + propertyId;
  const context = await (await request(planPath, { headers: editor })).json();
  const dismissedKey = context.suggestions.find(item => item.title.includes("Supply pipe")).key;
  const dismiss = { type: "dismissSuggestion", key: dismissedKey };
  await command(editor, dismiss);
  assert.equal((await command(editor, dismiss)).dismissedSuggestions.filter(item => item.key === dismissedKey).length, 1);
  await command(owner, { type: "approveSuggestion", key: dismissedKey }, 409);
  const updatedPlan = await (await request(planPath, { headers: owner })).json();
  assert.ok(!updatedPlan.suggestions.some(item => item.key === dismissedKey));
  const candidate = context.suggestions.find(item => item.title.includes("Roof drainage"));
  assert.ok(candidate);
  assert.equal(candidate.dueOn, today);
  const suggestion = candidate.key;
  await command(editor, { type: "approveSuggestion", key: suggestion });
  const retry = await command(editor, { type: "approveSuggestion", key: suggestion });
  assert.equal(retry.tasks.filter(item => item.suggestionKey === suggestion).length, 1);
  await command(editor, { type: "approveSuggestion", propertyId: other, key: suggestion }, 404);
  await command(editor, { type: "removeRoom", roomId: room.id }, 403);

  const attachment = new FormData();
  attachment.set("propertyId", propertyId);
  attachment.set("assetId", assetId);
  attachment.set("type", "invoice");
  attachment.set("file", new File([
    "Supplier: Test Plumbing\nInvoice number: TEST-23\nInvoice date: " + today +
    "\nDescription: Heat pump service\nTotal: 1 235,75 SEK",
  ], "invoice.txt", { type: "text/plain" }));
  const invoice = (await (await request("/api/attachments", { method: "POST", headers: editor, body: attachment }, 201)).json()).attachment;
  const documents = "/api/intelligence/documents";
  const detail = await (await request(documents + "?" + qs + "&id=" + invoice.id, { headers: editor })).json();
  assert.equal(detail.proposals.find(item => item.kind === "expense").fields.amount.value, "1235.75");
  const apply = {
    action: "apply", propertyId, assetId, id: invoice.id, kind: "expense",
    fields: { description: "Heat pump service", amount: "1235.75", date: today, supplier: "Test Plumbing", invoiceNumber: "TEST-23" },
  };
  await post(documents, editor, apply, 400);
  const expense = (await post(documents, editor, { ...apply, confirmed: true }, 201)).application;
  await post(documents, editor, { ...apply, confirmed: true }, 409);
  const ask = (body, status = 201) => post("/api/intelligence/assistant", editor, { propertyId, turnId: randomUUID(), ...body }, status);
  const conversation = (await ask({ question: "What maintenance is due for the heat pump?" })).conversation;
  const followup = (await ask({ conversationId: conversation.id, question: "How much have I spent on it?" })).conversation;
  assert.equal(followup.turns.length, 2);
  assert.ok(followup.turns.at(-1).answer.sources.length);
  assert.equal((await ask({ question: "I smell a gas leak." })).conversation.turns[0].answer.urgency, "emergency");
  await ask({ propertyId: other, conversationId: conversation.id, question: "Anything else?" }, 404);
  await command(editor, { type: "deleteConversation", conversationId: conversation.id, confirmed: true }, 403);

  const contractor = (await command(editor, {
    type: "addContractor", name: "Test Plumbing", trade: "Heating", rating: 4, email: "hello@plumbing.example",
  })).contractors.at(-1);
  await command(editor, { type: "updateContractor", name: "Test", contractorId: contractor.id, trade: "Heating",
    email: "bad\r\naddress" }, 400);
  const draft = { type: "addRequest", assetId, taskId: task.id, description: "Heat pump repair" };
  const requestId = (await command(editor, draft)).requests.at(-1).id;
  await command(editor, draft, 409);
  await command(editor, { type: "completeTask", taskId: task.id }, 409);
  const service = (body, status) => command(owner, { requestId, ...body }, status);
  const terms = { type: "addQuote", scope: "Inspection", amountMinor: 125000, appointmentOn: today, contractorId: contractor.id, time: "09:30" };
  await service(terms, 409);
  await service({ type: "authorizeRequest" }, 400);
  await command(editor, { type: "authorizeRequest", requestId, approved: true }, 403);
  await service({ type: "authorizeRequest", approved: true });
  await service({ type: "recordContact", contractorId: contractor.id, confirmed: true });
  const firstQuote = (await service(terms)).requests.at(-1).quotes[0];
  const approve = { type: "approveQuote", quoteId: firstQuote.id, approved: true };
  await command(editor, { requestId, ...approve }, 403);
  await service(approve);
  await service({ type: "completeRequest" }, 409);
  const booking = { type: "confirmBooking", reference: "Fixture confirmation", quoteId: firstQuote.id, confirmed: true };
  await service({ ...booking, quoteId: "other" }, 409);
  await service(booking);
  const reopened = (await service({ type: "reopenRequest", reason: "Changed terms", confirmed: true })).requests.at(-1);
  assert.equal(reopened.booking, undefined);
  assert.equal(reopened.approval, undefined);
  assert.ok(reopened.quotes[0].supersededAt);
  await service(approve, 404);
  const quote = (await service({ ...terms, amountMinor: 123575 })).requests.at(-1).quotes.at(-1);
  await service({ ...approve, quoteId: quote.id });
  const booked = await service({ ...booking, quoteId: quote.id });
  assert.equal(booked.requests.at(-1).status, "booked");
  const finish = { type: "completeRequest", expenseId: expense.recordId, notes: "Repair and inspection" };
  await service({ ...finish, amountMinor: 100 }, 400);
  const done = await service(finish);
  assert.equal(done.requests.at(-1).completion.amountMinor, 123575);
  assert.equal(done.expenses.length, booked.expenses.length);
  assert.equal(done.expenses.find(item => item.id === expense.recordId).serviceRequestId, requestId);
  assert.equal(done.history.filter(item => item.taskId === task.id).length, 1);
  const next = done.tasks.find(item => item.status === "open" && item.source === "service");
  assert.ok(next && next.id !== task.id);
  assert.equal(next.snoozedUntil, undefined);
  assert.equal(next.appointmentOn, undefined);
  await service(finish, 409);
  await command(owner, { type: "removeExpense", expenseId: expense.recordId }, 409);
  const password2 = password();
  const renewed = cookieOf(await member(editor, { action: "changePassword", currentPassword: editorPassword, password: password2 }));
  await request(api, { headers: editor }, 401);
  assert.equal((await snapshot(renewed)).access.role, "editor");
  for (let attempt = 0; attempt < 6; attempt++) {
    await request(sessionPath, json({}, { username: "test.member", password: password() }), 401);
  }
  await request(sessionPath, json({}, { username: "test.member", password: password2 }), 429);
  const replacement = password();
  await member(owner, { action: "resetPassword", userId, password: replacement, confirmed: true });
  await request(api, { headers: renewed }, 401);
  const afterReset = await signIn("test.member", replacement);
  await member(owner, { action: "removeMember", userId, confirmed: true });
  await request(api, { headers: afterReset }, 401);
  await request(sessionPath, { method: "DELETE", headers: owner }, 204);
  await request(api, { headers: owner }, 401);
  const finalOwner = await signIn(credentials.username, ownerPassword);
  const latest = await snapshot(finalOwner);
  assert.equal(latest.access.members.length, 1);
  assert.equal(latest.tasks.find(item => item.id === next.id).assigneeId, undefined);
  assert.equal(latest.conversations[0].turns.length, 2);
  return { headers: finalOwner, requestId, expenseId: expense.recordId, roomId: room.id };
}
