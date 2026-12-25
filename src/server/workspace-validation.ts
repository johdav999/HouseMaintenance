export class WorkspaceError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new WorkspaceError("Expected a JSON object.");
  }
  return value as Record<string, unknown>;
}

export function requiredText(input: Record<string, unknown>, key: string, max = 160): string {
  const value = input[key];
  if (typeof value !== "string" || !value.trim() || value.length > max) {
    throw new WorkspaceError(`${key} must contain 1 to ${max} characters.`);
  }
  return value.trim();
}

export function optionalText(input: Record<string, unknown>, key: string, max = 160) {
  return input[key] === undefined || input[key] === "" ? undefined : requiredText(input, key, max);
}

export function numberField(input: Record<string, unknown>, key: string, min: number, max: number, integer = true) {
  const value = input[key];
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) {
    throw new WorkspaceError(`${key} must be ${integer ? "an integer" : "a number"} between ${min} and ${max}.`);
  }
  return value;
}

export function optionalInteger(input: Record<string, unknown>, key: string, min: number, max: number) {
  return input[key] === undefined ? undefined : numberField(input, key, min, max);
}

export function dateField(input: Record<string, unknown>, key: string) {
  const value = requiredText(input, key, 10);
  const parsed = new Date(value + "T00:00:00.000Z");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number(value.slice(0, 4)) < 1 ||
    Number(value.slice(0, 4)) > 9000 || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new WorkspaceError(`${key} must be a valid YYYY-MM-DD date.`);
  }
  return value;
}

export function optionalDate(input: Record<string, unknown>, key: string) {
  return input[key] === undefined || input[key] === "" ? undefined : dateField(input, key);
}

export function currentDate(timeZone: string) {
  const parts = new Intl.DateTimeFormat("en", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" })
    .formatToParts(new Date());
  const field = (type: string) => parts.find((part) => part.type === type)?.value;
  return `${field("year")}-${field("month")}-${field("day")}`;
}

export function plusMonths(date: string, months: number) {
  const cursor = new Date(date + "T00:00:00.000Z");
  const originalDay = cursor.getUTCDate();
  cursor.setUTCDate(1);
  cursor.setUTCMonth(cursor.getUTCMonth() + months + 1);
  cursor.setUTCDate(0);
  cursor.setUTCDate(Math.min(originalDay, cursor.getUTCDate()));
  return cursor.toISOString().slice(0, 10);
}

export function timestamp(input: Record<string, unknown>, key: string) {
  const value = requiredText(input, key, 35);
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})(\.\d{1,3})?Z$/.exec(value);
  if (!match || Number(match[2]) > 23 || Number(match[3]) > 59 || Number(match[4]) > 59) {
    throw new WorkspaceError(`${key} must be an ISO 8601 UTC timestamp.`);
  }
  dateField({ [key]: match[1] }, key);
  return new Date(value).toISOString();
}
