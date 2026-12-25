"use client";

import { useMemo, useState, type KeyboardEvent } from "react";
import {
  buildFinanceReport, comparisonAssumption, financeHorizons, financeInflation, financeProjectLabels,
  financeScenarioLabels, financeScenarios, type FinanceComparisonInput, type FinanceHorizon,
  type FinanceReport, type FinanceScenario, type FinanceYear,
} from "../domain/finance";
import { FinanceBudgetPanel, FinanceComparisonPanel, FinanceProjectsPanel, FinanceSettingsEditor } from "./finance-editors";
import { displayDate, localDay, messageOf, money, readResult, type ViewProps } from "./workspace-controls";
import "./finance.css";

const series = [
  { key: "actualMinor", label: "Paid" },
  { key: "committedMinor", label: "Committed" },
  { key: "maintenanceMinor", label: "Maintenance" },
  { key: "replacementMinor", label: "Replacements" },
  { key: "renovationMinor", label: "Renovations" },
] as const satisfies readonly { key: keyof FinanceYear; label: string }[];

function FinanceChart({ report, selectedYear, selectYear }: {
  report: FinanceReport;
  selectedYear: FinanceYear;
  selectYear: (year: number) => void;
}) {
  const maximum = Math.max(...report.years.map(year => year.totalMinor), 1);
  const visibleSeries = series.filter(item => report.years.some(year => year[item.key] > 0));
  function moveYear(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const last = report.years.length - 1;
    const next = {
      ArrowLeft: Math.max(0, index - 1), ArrowRight: Math.min(last, index + 1), Home: 0, End: last,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    const year = report.years[next].year;
    selectYear(year);
    event.currentTarget.parentElement?.querySelector<HTMLButtonElement>(`[data-year="${year}"]`)?.focus();
  }
  return <div className="finance-chart-block">
    <div className="section-heading">
      <h3>Spending by year</h3>
      <p className="muted small">{report.currency} · {financeScenarioLabels[report.scenario]} inflation {report.inflationBps / 100}%</p>
    </div>
    <div className="finance-chart-scroll">
      <div className="finance-chart" role="group" aria-label="Forecast spending by year"
        style={{ gridTemplateColumns: `repeat(${report.horizon}, minmax(34px, 1fr))` }}>
        {report.years.map((year, index) => {
          const selected = year.year === selectedYear.year;
          return <button type="button" className="finance-chart-year" key={year.year} data-year={year.year}
            tabIndex={selected ? 0 : -1} aria-pressed={selected}
            aria-label={`${year.year}, ${money(year.totalMinor, report.currency)} total`}
            onClick={() => selectYear(year.year)} onKeyDown={event => moveYear(event, index)}>
            <span className="finance-chart-track" aria-hidden="true">
              <span className="finance-chart-bar" style={{ height: `${100 * year.totalMinor / maximum}%` }}>
                {visibleSeries.map(item => year[item.key] > 0 && <span key={item.key}
                  className={`finance-series-${item.key}`} style={{ flexGrow: year[item.key] / year.totalMinor }} />)}
              </span>
            </span>
            <span className="finance-chart-label">{year.year}</span>
          </button>;
        })}
      </div>
    </div>
    {!!visibleSeries.length && <ul className="finance-chart-legend" aria-label="Cost categories">
      {visibleSeries.map(item => <li key={item.key}><span className={`finance-series-${item.key}`} />{item.label}</li>)}
    </ul>}
    <div className="finance-year-breakdown">
      <div className="section-heading">
        <h3>{selectedYear.year} breakdown</h3>
        <strong className="finance-numeric">{money(selectedYear.totalMinor, report.currency)}</strong>
      </div>
      <dl className="finance-year-metrics">
        {series.map(item => <div key={item.key}><dt>{item.label}</dt><dd>{money(selectedYear[item.key], report.currency)}</dd></div>)}
        <div><dt>Closing reserve</dt><dd className={selectedYear.closingReserveMinor < 0 ? "finance-negative" : undefined}>
          {money(selectedYear.closingReserveMinor, report.currency)}</dd></div>
      </dl>
      {!!selectedYear.assumptions.length && <details className="finance-editor" key={selectedYear.year}>
        <summary>What drives this year’s estimates</summary>
        <ul className="compact-list muted small">{selectedYear.assumptions.map((item, index) => <li key={index}>{item}</li>)}</ul>
      </details>}
    </div>
  </div>;
}

function ForecastTable({ report }: { report: FinanceReport }) {
  return <table className="finance-table">
    <caption className="finance-sr-only">Annual forecast in {report.currency}</caption>
    <thead><tr>
      <th scope="col">Year</th>
      {series.map(item => <th scope="col" key={item.key}>{item.label}</th>)}
      <th scope="col">Total</th><th scope="col">Savings</th><th scope="col">Closing reserve</th>
    </tr></thead>
    <tbody>{report.years.map(year => <tr key={year.year}>
      <th scope="row">{year.year}</th>
      {series.map(item => <td key={item.key}>{money(year[item.key], report.currency)}</td>)}
      <td>{money(year.totalMinor, report.currency)}</td>
      <td>{money(year.savingsMinor, report.currency)}</td>
      <td className={year.closingReserveMinor < 0 ? "finance-negative" : undefined}>{money(year.closingReserveMinor, report.currency)}</td>
    </tr>)}</tbody>
  </table>;
}

function FinancePrintView({ report }: { report: FinanceReport }) {
  const { currency, budget, comparison } = report;
  return <article className="finance-print">
    <header>
      <h1>Property financial plan</h1>
      <p>{report.propertyName} · {displayDate(report.asOf)} · {report.horizon} years · {financeScenarioLabels[report.scenario]} inflation {report.inflationBps / 100}% · {currency}</p>
    </header>
    <section>
      <h2>Forecast and reserves</h2>
      <p>Future costs {money(report.remainingCostsMinor, currency)} · Reserve today {money(report.settings.openingReserveMinor, currency)}
        {" · "}Annual savings {money(report.settings.annualSavingsMinor, currency)} · Suggested monthly savings {money(report.suggestedMonthlySavingsMinor, currency)}</p>
      <ForecastTable report={report} />
    </section>
    <section>
      <h2>Budget vs actual for {budget.year}</h2>
      <p>Budget {budget.budgetMinor === undefined ? "unbudgeted" : money(budget.budgetMinor, currency)}
        {" · "}Paid {money(budget.actualMinor, currency)} · Committed {money(budget.committedMinor, currency)}
        {budget.varianceMinor !== undefined && ` · Budget less paid ${money(budget.varianceMinor, currency)}`}</p>
    </section>
    <section>
      <h2>Renovations</h2>
      {report.projects.length ? <table className="finance-table">
        <thead><tr><th scope="col">Project</th><th scope="col">Date and status</th><th scope="col">Estimate</th>
          <th scope="col">Paid</th><th scope="col">Committed</th><th scope="col">Remaining estimate</th></tr></thead>
        <tbody>{report.projects.map(project => <tr key={project.id}>
          <th scope="row">{project.name}{project.notes && <small className="finance-print-note">{project.notes}</small>}</th>
          <td>{displayDate(project.plannedOn)} · {financeProjectLabels[project.status]}</td>
          <td>{money(project.estimateMinor, currency)}</td><td>{money(project.actualMinor, currency)}</td>
          <td>{money(project.committedMinor, currency)}</td><td>{money(project.remainingMinor, currency)}</td>
        </tr>)}</tbody>
      </table> : <p>No renovation projects recorded.</p>}
    </section>
    {comparison && <section>
      <h2>Repair or replace</h2>
      <p>Repair first {money(comparison.repairTotalMinor, currency)} · Replace now {money(comparison.replacementTotalMinor, currency)}
        {" · "}Replacement after repair in {comparison.input.repairUseYears} years</p>
      <p>Repair upfront {money(comparison.input.repairCostMinor, currency)}, annual running cost {money(comparison.input.annualRepairMinor, currency)}
        {" · "}Replace upfront {money(comparison.input.replacementCostMinor, currency)}, annual running cost {money(comparison.input.annualReplacementMinor, currency)}</p>
      <p>{comparisonAssumption}</p>
      <table className="finance-table">
        <thead><tr><th scope="col">Year</th><th scope="col">Repair first</th><th scope="col">Replace now</th></tr></thead>
        <tbody>{comparison.years.map(year => <tr key={year.year}><th scope="row">{year.year}</th>
          <td>{money(year.repairMinor, currency)}</td><td>{money(year.replacementMinor, currency)}</td></tr>)}</tbody>
      </table>
    </section>}
    <section>
      <h2>Assumptions</h2>
      <p>{report.timeZone} · Low inflation {report.settings.lowInflationBps / 100}% · Base {report.settings.baseInflationBps / 100}% · High {report.settings.highInflationBps / 100}%</p>
      <ul className="compact-list">{report.assumptions.map(item => <li key={item}>{item}</li>)}</ul>
      {report.years.filter(year => year.assumptions.length).map(year => <div key={year.year} className="finance-print-year">
        <h3>{year.year}</h3>
        <ul className="compact-list">{year.assumptions.map((item, index) => <li key={index}>{item}</li>)}</ul>
      </div>)}
    </section>
  </article>;
}

export function FinanceView(props: ViewProps) {
  const { property, workspace, pending, navigateSource } = props;
  const [horizon, setHorizon] = useState<FinanceHorizon>(5);
  const [scenario, setScenario] = useState<FinanceScenario>("base");
  const [budgetYear, setBudgetYear] = useState<number>();
  const [year, setYear] = useState<number>();
  const [comparison, setComparison] = useState<FinanceComparisonInput>();
  const [exporting, setExporting] = useState<"xlsx" | "pdf">();
  const [exportError, setExportError] = useState("");
  const today = localDay(property.timeZone);
  const report = useMemo(() => buildFinanceReport(workspace, property, {
    asOf: today, horizon, scenario, budgetYear, comparison,
  }), [workspace, property, today, horizon, scenario, budgetYear, comparison]);
  const selectedYear = report.years.find(item => item.year === year) ?? report.years[0];
  const finalYear = report.years.at(-1)!;
  const currency = property.currency;
  const hasForecast = report.remainingCostsMinor > 0;
  const settings = report.settings;

  async function download(format: "xlsx" | "pdf") {
    setExportError("");
    setExporting(format);
    try {
      const params = new URLSearchParams({ propertyId: property.id, horizon: String(horizon),
        scenario, budgetYear: String(report.budget.year), format });
      if (comparison) {
        for (const [key, value] of Object.entries(comparison)) params.set(key, String(value));
      }
      const response = await fetch(`/api/finance?${params}`, { cache: "no-store" });
      if (!response.ok) await readResult<never>(response);
      const href = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = href;
      link.download = `house-maintenance-plan-${report.asOf}.${format}`;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(href), 1_000);
    } catch (error) {
      setExportError(messageOf(error));
    } finally {
      setExporting(undefined);
    }
  }

  return <div className="finance-view stack">
    <section className="panel finance-main" id="finance-forecast">
      <div className="finance-heading">
        <div>
          <h2>Financial plan</h2>
          <p className="muted small">Plan equipment costs, renovations and the money to set aside.</p>
        </div>
        <div className="actions finance-export" aria-busy={!!exporting}>
          <button type="button" className="button" disabled={!!exporting || pending} onClick={() => void download("xlsx")}>
            {exporting === "xlsx" ? "Preparing Excel…" : "Download Excel"}
          </button>
          <button type="button" className="button" disabled={!!exporting || pending} onClick={() => void download("pdf")}>
            {exporting === "pdf" ? "Preparing PDF…" : "Download PDF"}
          </button>
          <button type="button" className="text-button" onClick={() => window.print()}>Print</button>
        </div>
      </div>
      {exportError && <p className="notice error" role="alert">{exportError}</p>}
      <div className="finance-controls">
        <fieldset>
          <legend>Forecast horizon</legend>
          <div className="finance-options">
            {financeHorizons.map(value => <button type="button" key={value} aria-pressed={horizon === value}
              onClick={() => setHorizon(value)}>{value} years</button>)}
          </div>
        </fieldset>
        <fieldset>
          <legend>Inflation scenario</legend>
          <div className="finance-options">
            {financeScenarios.map(value => <button type="button" key={value} aria-pressed={scenario === value}
              onClick={() => setScenario(value)}>{financeScenarioLabels[value]} {financeInflation(settings, value) / 100}%</button>)}
          </div>
        </fieldset>
      </div>
      <dl className="finance-overview">
        <div><dt>Costs still ahead</dt><dd>{money(report.remainingCostsMinor, currency)}</dd><small>Through {finalYear.year}</small></div>
        <div><dt>Suggested monthly savings</dt><dd>{money(report.suggestedMonthlySavingsMinor, currency)}</dd><small>To cover year-end costs</small></div>
        <div><dt>Closing reserve in {finalYear.year}</dt><dd className={finalYear.closingReserveMinor < 0 ? "finance-negative" : undefined}>
          {money(finalYear.closingReserveMinor, currency)}</dd><small>{report.firstShortfallYear === undefined ? "No year-end shortfall" : `First shortfall in ${report.firstShortfallYear}`}</small></div>
      </dl>
      <div className="finance-reserve-line small">
        <span>Reserve today <strong>{money(settings.openingReserveMinor, currency)}</strong></span>
        <span>Annual savings <strong>{money(settings.annualSavingsMinor, currency)}</strong></span>
      </div>
      {workspace.access?.role === "owner" && <FinanceSettingsEditor {...props} report={report} />}
      {!hasForecast && <div className="finance-empty">
        <p>Set service or replacement costs on equipment or add a renovation estimate to project future spending.</p>
        {navigateSource && <button className="text-button" type="button" onClick={() => navigateSource("Property")}>Review equipment</button>}
      </div>}
      <FinanceChart report={report} selectedYear={selectedYear} selectYear={setYear} />
      <details className="finance-editor">
        <summary>Full forecast table</summary>
        <div className="finance-table-scroll" tabIndex={0} role="region" aria-label="Scrollable forecast table">
          <ForecastTable report={report} />
        </div>
      </details>
      <details className="finance-editor">
        <summary>Forecast assumptions</summary>
        <ul className="compact-list muted small">{report.assumptions.map(item => <li key={item}>{item}</li>)}</ul>
      </details>
    </section>
    <div className="finance-split">
      <FinanceBudgetPanel {...props} report={report} setBudgetYear={setBudgetYear} />
      <FinanceProjectsPanel {...props} report={report} />
    </div>
    <FinanceComparisonPanel {...props} report={report} onCompare={setComparison} />
    <FinancePrintView report={report} />
  </div>;
}
