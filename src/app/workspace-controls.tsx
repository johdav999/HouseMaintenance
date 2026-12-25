"use client";

import type { FormEvent, ReactNode } from "react";
import type { Asset, Property, Workspace, WorkspaceCommand } from "../domain/workspace";

export interface ViewProps {
  refresh: () => Promise<void>;
  navigateSource?: (section: "Property" | "Maintenance" | "Costs" | "Service" | "Prevention" | "Rooms", assetId?: string) => void;
  property: Property;
  workspace: Workspace;
  pending: boolean;
  submit: (command: WorkspaceCommand, message: string) => Promise<boolean>;
}

// A same-origin storage event signals a cookie change to the other tabs.
// It contains no account details or authentication material.
export const sessionChangeKey = "housemaintenance:session-change";
export function notifySessionChange() {
  try {
    localStorage.setItem(sessionChangeKey, String(Date.now()));
  } catch {
    // When storage is unavailable, tabs still revalidate on visibility changes.
  }
}

export class RequestError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
  }
}

export async function readResult<T>(response: Response): Promise<T> {
  const body: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    const message = body && typeof body === "object" && "error" in body && typeof body.error === "string"
      ? body.error
      : "The request could not be completed. Try again.";
    throw new RequestError(response.status, message);
  }
  return body as T;
}

export function messageOf(error: unknown) {
  return error instanceof Error ? error.message : "The request could not be completed.";
}

export function valueOf(data: FormData, key: string) {
  return String(data.get(key) ?? "").trim();
}

export function optionalValue(data: FormData, key: string) {
  return valueOf(data, key) || undefined;
}

export function optionalNumber(data: FormData, key: string) {
  const value = optionalValue(data, key);
  return value === undefined ? undefined : Number(value);
}

export function minorUnits(data: FormData, key: string, currency: string) {
  const amount = optionalNumber(data, key);
  return amount === undefined ? undefined : Math.round(amount * currencyScale(currency));
}

export function currencyScale(currency: string) {
  const digits = new Intl.NumberFormat(undefined, { style: "currency", currency })
    .resolvedOptions().maximumFractionDigits ?? 2;
  return 10 ** digits;
}

export function money(value: number, currency: string) {
  return new Intl.NumberFormat(undefined, { style: "currency", currency })
    .format(value / currencyScale(currency));
}

export function displayDate(value: string) {
  const day = value.slice(0, 10);
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" })
    .format(new Date(`${day}T12:00:00Z`));
}

export function displayTimestamp(value: string, timeZone: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short", timeZone })
    .format(new Date(value));
}

export function localDay(timeZone: string) {
  const parts = new Intl.DateTimeFormat("en", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone,
  }).formatToParts(new Date());
  return ["year", "month", "day"]
    .map((type) => parts.find((part) => part.type === type)?.value)
    .join("-");
}

export function forProperty<T extends { propertyId: string }>(records: T[], id: string) {
  return records.filter((record) => record.propertyId === id);
}

export function sortTasks<T extends { dueOn: string }>(records: T[]) {
  return [...records].sort((a, b) => a.dueOn.localeCompare(b.dueOn));
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="field">{label}{children}</label>;
}

export function AssetField({ assets }: { assets: Asset[] }) {
  return (
    <Field label="Equipment">
      <select name="assetId">
        <option value="">Entire property</option>
        {assets.filter((asset) => !asset.retiredOn).map((asset) => (
          <option key={asset.id} value={asset.id}>{asset.name}</option>
        ))}
      </select>
    </Field>
  );
}

export function Editor({
  pending,
  label,
  onSave,
  children,
  reset = true,
}: {
  pending?: boolean;
  label: string;
  onSave: (data: FormData) => Promise<boolean>;
  children: ReactNode;
  reset?: boolean;
}) {
  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    if (await onSave(new FormData(form)) && reset) form.reset();
  }

  return (
    <form className="form-layout" onSubmit={(event) => void handleSubmit(event)}>
      <fieldset disabled={pending}>
        {children}
        <div><button className="button primary" type="submit">{label}</button></div>
      </fieldset>
    </form>
  );
}
