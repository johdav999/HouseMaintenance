"use client";

import { useState } from "react";
import {
  comparisonAssumption, financeMaxInflationBps, financeMaxMinor, financeMinInflationBps,
  financeProjectLabels, financeProjectStatuses, sameFinanceSettings, type FinanceComparisonInput, type FinanceProjectResult,
  type FinanceProjectValues, type FinanceReport, type FinanceSettingsValues,
} from "../domain/finance";
import {
  currencyScale, displayDate, Editor, Field, minorUnits, money, optionalValue, valueOf, type ViewProps,
} from "./workspace-controls";

function MoneyField({ label, name, currency, amount, optional = false }: {
  label: string;
  name: string;
  currency: string;
  amount?: number;
  optional?: boolean;
}) {
  const scale = currencyScale(currency);
  return <Field label={`${label} (${currency})`}>
    <input name={name} type="number" inputMode="decimal" min={0} max={financeMaxMinor / scale}
      step={1 / scale} defaultValue={amount === undefined ? undefined : amount / scale} required={!optional} />
  </Field>;
}

export function FinanceSettingsEditor({ property, pending, submit, report }: ViewProps & { report: FinanceReport }) {
  const settings = report.settings;
  const [editing, setEditing] = useState<FinanceSettingsValues>();
  const stale = editing !== undefined && !sameFinanceSettings(editing, settings);
  return <details className="finance-editor" onToggle={event => {
    setEditing(event.currentTarget.open ? settings : undefined);
  }}>
    <summary>Edit reserve, savings and scenarios</summary>
    {stale && <div>
      <p className="notice warning" role="status">Saved settings changed while this form was open. Load them before reapplying your edits.</p>
      <button className="text-button" type="button" onClick={() => setEditing(settings)}>Load saved settings</button>
    </div>}
    {editing && <Editor key={JSON.stringify(editing)} label="Save plan settings" pending={pending || stale} reset={false} onSave={async data => {
      const fields: FinanceSettingsValues = {
        openingReserveMinor: minorUnits(data, "openingReserve", property.currency) ?? 0,
        annualSavingsMinor: minorUnits(data, "annualSavings", property.currency) ?? 0,
        lowInflationBps: Math.round(Number(valueOf(data, "lowInflation")) * 100),
        baseInflationBps: Math.round(Number(valueOf(data, "baseInflation")) * 100),
        highInflationBps: Math.round(Number(valueOf(data, "highInflation")) * 100),
      };
      const saved = await submit({
        type: "setFinanceSettings", propertyId: property.id, expectedSettings: editing, ...fields,
      }, "Financial plan settings saved.");
      if (saved) setEditing(fields);
      return saved;
    }}>
      <div className="field-grid">
        <MoneyField label="Reserve today" name="openingReserve" currency={property.currency} amount={editing.openingReserveMinor} />
        <MoneyField label="Annual savings" name="annualSavings" currency={property.currency} amount={editing.annualSavingsMinor} />
      </div>
      <div className="finance-rate-fields">
        {([
          ["Low inflation (%)", "lowInflation", editing.lowInflationBps],
          ["Base inflation (%)", "baseInflation", editing.baseInflationBps],
          ["High inflation (%)", "highInflation", editing.highInflationBps],
        ] as const).map(([label, name, bps]) =>
          <Field key={name} label={label}>
            <input name={name} type="number" inputMode="decimal" min={financeMinInflationBps / 100}
              max={financeMaxInflationBps / 100} step={0.01} defaultValue={bps / 100} required />
          </Field>)}
      </div>
    </Editor>}
  </details>;
}

export function FinanceBudgetPanel({ property, workspace, pending, submit, report, setBudgetYear }: ViewProps & {
  report: FinanceReport;
  setBudgetYear: (year: number) => void;
}) {
  const { budget } = report;
  const owner = workspace.access?.role === "owner";
  const variance = budget.varianceMinor;
  return <section className="panel finance-secondary" id="finance-budget">
    <h3>Budget vs actual</h3>
    <form className="finance-year-filter" onSubmit={event => {
      event.preventDefault();
      const year = Number(valueOf(new FormData(event.currentTarget), "year"));
      setBudgetYear(year);
    }}>
      <Field label="Budget year">
        <input key={budget.year} name="year" type="number" min={1} max={9000} step={1} defaultValue={budget.year} required />
      </Field>
      <button type="submit" className="button">View year</button>
    </form>
    <dl className="finance-ledger" aria-label={`Budget for ${budget.year}`}>
      <div><dt>Annual budget</dt><dd>{budget.budgetMinor === undefined ? "Unbudgeted" : money(budget.budgetMinor, property.currency)}</dd></div>
      <div><dt>Paid expenses</dt><dd>{money(budget.actualMinor, property.currency)}</dd></div>
      {budget.committedMinor > 0 && <div><dt>Future-dated expenses</dt><dd>{money(budget.committedMinor, property.currency)}</dd></div>}
      {variance !== undefined && <div className={variance < 0 ? "finance-negative" : undefined}>
        <dt>{variance < 0 ? "Over budget" : "Budget remaining"}</dt><dd>{money(Math.abs(variance), property.currency)}</dd>
      </div>}
    </dl>
    {budget.budgetMinor !== undefined && budget.budgetMinor > 0 && <progress className="finance-progress"
      aria-label="Share of budget spent" max={budget.budgetMinor} value={Math.min(budget.budgetMinor, budget.actualMinor)} />}
    {owner && <details className="finance-editor" key={budget.year}>
      <summary>{budget.budgetMinor === undefined ? `Set the ${budget.year} budget` : `Edit the ${budget.year} budget`}</summary>
      <Editor label="Save budget" pending={pending} reset={false} onSave={data => submit({
        type: "setFinanceBudget", propertyId: property.id, year: budget.year,
        budgetMinor: minorUnits(data, "budget", property.currency) ?? 0,
      }, "Annual budget saved.")}>
        <MoneyField key={budget.budgetMinor} label="Annual budget" name="budget" currency={property.currency} amount={budget.budgetMinor} />
      </Editor>
      {budget.budgetMinor !== undefined && <button type="button" className="text-button danger" disabled={pending}
        onClick={() => {
          if (window.confirm(`Remove the ${budget.year} budget?`)) {
            void submit({ type: "removeFinanceBudget", propertyId: property.id, year: budget.year }, "Annual budget removed.");
          }
        }}>Remove budget</button>}
    </details>}
  </section>;
}

function FinanceProjectForm({ property, pending, submit, project, today }: ViewProps & {
  project?: FinanceProjectResult;
  today: string;
}) {
  return <Editor label={project ? "Save project" : "Add project"} pending={pending} reset={!project} onSave={data => {
    const fields: FinanceProjectValues = {
      name: valueOf(data, "name"), plannedOn: valueOf(data, "plannedOn"),
      estimateMinor: minorUnits(data, "estimate", property.currency) ?? 0,
      status: financeProjectStatuses.find(status => status === valueOf(data, "status")) ?? "planned",
      notes: optionalValue(data, "notes"),
    };
    return project
      ? submit({ type: "updateFinanceProject", propertyId: property.id, projectId: project.id, ...fields }, "Renovation project saved.")
      : submit({ type: "addFinanceProject", propertyId: property.id, ...fields }, "Renovation project added.");
  }}>
    <Field label="Project name"><input name="name" required maxLength={120} defaultValue={project?.name} /></Field>
    <div className="field-grid">
      <Field label="Planned date"><input name="plannedOn" type="date" defaultValue={project?.plannedOn ?? today} required /></Field>
      <MoneyField label="Total estimate" name="estimate" currency={property.currency} amount={project?.estimateMinor} />
    </div>
    <Field label="Status">
      <select name="status" defaultValue={project?.status ?? "planned"}>
        {financeProjectStatuses.map(status => <option value={status} key={status}>{financeProjectLabels[status]}</option>)}
      </select>
    </Field>
    <Field label="Notes"><textarea name="notes" maxLength={1_000} rows={2} defaultValue={project?.notes} /></Field>
  </Editor>;
}

export function FinanceProjectsPanel(props: ViewProps & { report: FinanceReport }) {
  const { property, workspace, pending, submit, report } = props;
  const canEdit = workspace.access?.role !== "viewer";
  const canRemove = workspace.access?.role === "owner";
  const linkIds = new Set(report.projects.flatMap(project => project.expenseIds));
  const expenses = workspace.expenses.filter(item => item.propertyId === property.id && item.currency === property.currency)
    .sort((a, b) => b.date.localeCompare(a.date) || a.description.localeCompare(b.description));
  const linkedById = new Map(expenses.map(expense => [expense.id, expense]));
  const available = expenses.filter(item => !linkIds.has(item.id));
  return <section className="panel finance-secondary" id="finance-renovations">
    <h3>Renovation projects</h3>
    <p className="muted small">Link expenses to a project so they count against its estimate.</p>
    {!report.projects.length && <p className="muted">No renovation projects yet.</p>}
    <ul className="record-list finance-project-list">
      {report.projects.map(project => {
        const linked = [...new Set(project.expenseIds)].flatMap(id => {
          const expense = linkedById.get(id);
          return expense ? [expense] : [];
        });
        const overdue = project.plannedOn < report.asOf && (project.status === "inProgress" || project.status === "planned");
        return <li key={project.id}>
          <details className="finance-project">
            <summary>
              <span><strong>{project.name}</strong><small>{displayDate(project.plannedOn)} · {financeProjectLabels[project.status]}{overdue ? " · Overdue" : ""}</small></span>
              <strong>{money(project.estimateMinor, property.currency)}</strong>
            </summary>
            <div className="stack">
              <dl className="finance-ledger">
                <div><dt>Paid</dt><dd>{money(project.actualMinor, property.currency)}</dd></div>
                {project.committedMinor > 0 && <div><dt>Committed</dt><dd>{money(project.committedMinor, property.currency)}</dd></div>}
                <div><dt>Remaining estimate</dt><dd>{money(project.remainingMinor, property.currency)}</dd></div>
              </dl>
              {project.notes && <p className="finance-project-notes muted small">{project.notes}</p>}
              {!!linked.length && <ul className="record-list finance-linked-list" aria-label="Linked expenses">
                {linked.map(expense => <li className="record-row" key={expense.id}>
                  <div><p>{expense.description}</p><small className="muted">{displayDate(expense.date)} · {money(expense.amountMinor, expense.currency)}</small></div>
                  {canEdit && <button type="button" className="text-button" disabled={pending}
                    aria-label={`Unlink ${expense.description}`} onClick={() => void submit({
                      type: "setFinanceExpenseLink", propertyId: property.id, projectId: project.id,
                      expenseId: expense.id, linked: false,
                    }, "Expense unlinked.")}>Unlink</button>}
                </li>)}
              </ul>}
              {canEdit && <div className="stack">
                {available.length ? <Editor label="Link expense" pending={pending} onSave={data => submit({
                  type: "setFinanceExpenseLink", propertyId: property.id, projectId: project.id,
                  expenseId: valueOf(data, "expenseId"), linked: true,
                }, "Expense linked.")}>
                  <Field label="Expense to link"><select name="expenseId" required defaultValue="">
                    <option value="">Choose a recorded expense</option>
                    {available.map(expense => <option key={expense.id} value={expense.id}>
                      {expense.description} · {displayDate(expense.date)} · {money(expense.amountMinor, expense.currency)}
                    </option>)}
                  </select></Field>
                </Editor> : <p className="muted small">Record a new expense to link it here.</p>}
                <details className="finance-editor">
                  <summary>Edit project</summary>
                  <FinanceProjectForm {...props} project={project} today={report.asOf} />
                </details>
              </div>}
              {canRemove && <button type="button" className="text-button danger" disabled={pending} onClick={() => {
                if (window.confirm(`Remove “${project.name}” from the renovation plan? Its expenses stay in Costs.`)) {
                  void submit({ type: "removeFinanceProject", propertyId: property.id, projectId: project.id }, "Renovation project removed.");
                }
              }}>Remove project</button>}
            </div>
          </details>
        </li>;
      })}
    </ul>
    {canEdit && <details className="finance-editor">
      <summary>New renovation project</summary>
      <FinanceProjectForm {...props} today={report.asOf} />
    </details>}
  </section>;
}

export function FinanceComparisonPanel({ property, workspace, report, onCompare }: ViewProps & {
  report: FinanceReport;
  onCompare: (input?: FinanceComparisonInput) => void;
}) {
  const [assetId, setAssetId] = useState("");
  const assets = workspace.assets.filter(asset => asset.propertyId === property.id && !asset.retiredOn);
  const asset = assets.find(item => item.id === assetId);
  const { comparison } = report;
  const currency = property.currency;
  return <section className="panel" id="finance-repair">
    <div className="section-heading">
      <h3>Repair or replace</h3>
      {comparison && <button type="button" className="text-button" onClick={() => onCompare()}>Clear comparison</button>}
    </div>
    <p className="muted small">Compare the total cost of each choice over {report.horizon} years using the selected inflation scenario.</p>
    <div className="finance-split">
      <Editor label="Compare costs" reset={false} onSave={async data => {
        onCompare({
          repairCostMinor: minorUnits(data, "repairCost", currency) ?? 0,
          replacementCostMinor: minorUnits(data, "replacementCost", currency) ?? 0,
          annualRepairMinor: minorUnits(data, "annualRepair", currency) ?? 0,
          annualReplacementMinor: minorUnits(data, "annualReplacement", currency) ?? 0,
          repairUseYears: Number(valueOf(data, "repairUseYears")),
        });
        return true;
      }}>
        {!!assets.length && <Field label="Equipment for replacement estimate">
          <select value={assetId} onChange={event => setAssetId(event.target.value)}>
            <option value="">Enter an estimate</option>
            {assets.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </Field>}
        <div className="field-grid">
          <MoneyField label="Repair now" name="repairCost" currency={currency} />
          <MoneyField key={assetId} label="Replace now" name="replacementCost" currency={currency} amount={asset?.replacementCostMinor} />
          <MoneyField label="Yearly cost after repair" name="annualRepair" currency={currency} optional />
          <MoneyField label="Yearly cost after replacement" name="annualReplacement" currency={currency} optional />
        </div>
        <Field label="Years a repair would extend use">
          <input name="repairUseYears" type="number" defaultValue={3} min={1} max={100} step={1} required />
        </Field>
      </Editor>
      <div className="finance-comparison-result">
        {comparison ? <>
          <div className="stack" aria-live="polite">
            <dl className="finance-ledger">
              <div><dt>Repair first</dt><dd>{money(comparison.repairTotalMinor, currency)}</dd></div>
              <div><dt>Replace now</dt><dd>{money(comparison.replacementTotalMinor, currency)}</dd></div>
            </dl>
            <p className="record-title">{comparison.differenceMinor === 0 ? "The costs are equal."
              : `${comparison.differenceMinor < 0 ? "Repair first" : "Replace now"} costs ${money(Math.abs(comparison.differenceMinor), currency)} less over ${report.horizon} years.`}</p>
          </div>
          <details className="finance-editor">
            <summary>Annual comparison</summary>
            <table className="finance-table">
              <thead><tr><th scope="col">Year</th><th scope="col">Repair first</th><th scope="col">Replace now</th></tr></thead>
              <tbody>{comparison.years.map(row => <tr key={row.year}>
                <th scope="row">{row.year}</th><td>{money(row.repairMinor, currency)}</td><td>{money(row.replacementMinor, currency)}</td>
              </tr>)}</tbody>
            </table>
          </details>
        </> : <p className="muted">Enter a repair estimate, replacement estimate and expected life after repair.</p>}
        <p className="muted small">{comparisonAssumption}</p>
      </div>
    </div>
  </section>;
}
