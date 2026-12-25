# Financial planning

Open **Costs** and use **Financial plan** to forecast 5, 10 or 20 calendar years for the selected property. The low, base and high inflation scenarios start at 1%, 2.5% and 5%. An owner can save rates between −10% and 30%, a reserve balance as of today and a yearly savings amount. Selecting a scenario recalculates the plan without changing those saved assumptions.

If someone saves plan settings while you have the editor open, use **Load saved settings** before reapplying your edits.

The forecast chart shows paid expenses, future-dated recorded expenses, estimated maintenance, replacements and renovations. Select a year to see the amounts and the equipment or renovation estimate behind them. Use the full table to compare years and projected closing reserves. The monthly savings estimate describes a flat contribution that covers costs at each year end under the selected scenario. Timing within the year can still matter. The current month counts as a savings month, and the opening reserve already reflects spending up to the report date.

The local assistant can summarize the same plan. Ask “How much should I budget for maintenance over the next ten years?” then ask about the high inflation scenario to see how the estimate changes.

An owner can set an annual budget. **Budget vs actual** compares it with paid expenses dated in that calendar year. Use **View year** to check another year. The plan shows future-dated expenses separately as commitments.

Editors can plan renovations, update their dates and status, and link expenses already recorded in Costs. An expense can belong to one renovation. The forecast credits it against the renovation estimate and counts the expense on its recorded date. Closing a project ends its forecast. Owners can remove projects and mistaken expenses from Costs. A removed project leaves its expenses in Costs. Removing an expense clears its project link automatically.

**Repair or replace** compares two sets of estimates using the selected horizon and scenario. Enter the upfront costs, how long a repair would extend use and any annual running costs. To reuse an equipment replacement estimate, select the equipment. The comparison assumes one replacement at most, with no financing, resale or reinvestment. It does not change the main forecast.

Use **Download Excel** for an editable workbook with numeric amounts in the property's currency. It has sheets for the annual forecast, budget, renovations, plan settings and assumptions, with a comparison sheet when a comparison is shown. **Download PDF** prepares a paginated report. Its text uses the standard PDF Western European character set. For names or notes in other scripts, use **Print** and your browser's **Save as PDF** option to retain the text. Viewers can open and export reports.

## API

Read reports using the same session cookie or bearer token as the workspace API. All responses use `Cache-Control: no-store`.

```text
GET /api/finance?propertyId=PROPERTY_ID&horizon=10&scenario=base&budgetYear=2027&format=json
```

Only `propertyId` is required. The default horizon is 5, the default scenario is `base`, and the default budget year is the current year in the property's time zone. `format` accepts `json`, `xlsx` and `pdf`. The current year includes expenses through the report date as paid and future-dated expenses as committed. The JSON result includes yearly totals, reserve balances, budget variance, renovation balances and assumptions. The existing five-year `forecast` on `GET /api/workspace` remains available to earlier clients.

To include a repair comparison in any format, supply all of `repairCostMinor`, `replacementCostMinor`, `repairUseYears`, `annualRepairMinor` and `annualReplacementMinor`. Enter zero for unused annual costs. `repairUseYears` accepts integers from 1 to 100. Amounts in commands and JSON are in minor units. Rates are integer basis points, so 2.5% is 250.

Send updates with `POST /api/workspace` and provide `propertyId` with each command.

| Commands | Fields | Access |
| --- | --- | --- |
| `setFinanceSettings` | `lowInflationBps`, `baseInflationBps`, `highInflationBps`, `openingReserveMinor`, `annualSavingsMinor`. Optionally send the settings read from the report as `expectedSettings`. | Owner |
| `setFinanceBudget`, `removeFinanceBudget` | `year`. Set also requires `budgetMinor`. | Owner |
| `addFinanceProject`, `updateFinanceProject` | `name`, `plannedOn`, `estimateMinor`, `status`, optional `notes`. Add accepts an optional UUID `requestId` for retries. Update requires `projectId`. | Owner or editor |
| `removeFinanceProject` | `projectId` | Owner |
| `setFinanceExpenseLink` | `projectId`, `expenseId`, boolean `linked` | Owner or editor |

Project statuses are `planned`, `inProgress`, `completed` and `cancelled`. Dates are ISO calendar dates in the property time zone. A repeated link succeeds without duplication. Use `linked: false` on the existing project before moving a linked expense to another project.

When supplied, `expectedSettings` guards against concurrent plan-setting edits for the same property. A conflicting save returns HTTP 409. An identical retry succeeds, and changes to other records leave the guard satisfied.

Run `node scripts/test-finance.mjs` on Node.js 24 or the latest Node.js 22 to verify forecasting, expense scope, account roles, SQLite persistence and both report formats using synthetic records.
