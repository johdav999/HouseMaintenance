import { buildFinanceReport, financeHorizons, financeScenarioLabels, type FinanceScenario } from "../domain/finance";
import type { AssistantAnswer } from "../domain/intelligence";
import type { Property, Workspace } from "../domain/workspace";
import { currentDate } from "./workspace-validation";

const yearWords: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30,
};

function requestedYears(question: string) {
  if (/\b(?:next|coming|over a) decade\b/i.test(question)) return 10;
  const term = /\b(\d{1,4}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty)[\s\-‐‑–]+years?\b/i.exec(question)?.[1];
  if (!term) return undefined;
  return yearWords[term.toLowerCase()] ?? Number(term);
}

function requestedScenario(question: string): FinanceScenario | undefined {
  const term = /\b(low|base|high)\s+(?:inflation|scenario|case)\b/i.exec(question)?.[1] ??
    /\b(?:inflation|scenario)(?:\s+is)?\s+(low|base|high)\b/i.exec(question)?.[1];
  if (!term) return undefined;
  return term.toLowerCase() as FinanceScenario;
}

export function isFinanceForecastQuestion(question: string): boolean {
  const financial = /\b(?:budget(?:s|ing)?|costs?|save|savings?|reserves?|spend(?:ing)?|expenses?|set aside|financial plan|financial forecast)\b/i.test(question);
  if (!financial) return false;
  const years = requestedYears(question);
  if (years === undefined && /\b(?:this|next|last|current)\s+(?:week|month|year)\b/i.test(question)) return false;
  const forward = /\b(?:forecast|projection|projected|future)\b/i.test(question) ||
    /\b(?:next|coming)\b.{0,30}\b(?:years|decade)\b/i.test(question);
  const historical = /\b(?:spent|paid|recorded (?:expenses|costs)|last|past|previous)\b/i.test(question);
  if (historical && !forward) return false;
  return forward || years !== undefined || requestedScenario(question) !== undefined ||
    /\bshould\s+(?:i|we)\s+(?:save|budget|set aside)\b/i.test(question) ||
    /\bneed to\s+(?:save|budget|set aside)\b/i.test(question);
}

export function financeForecastContext(answer: AssistantAnswer) {
  const source = answer.sources.find(item => item.id.startsWith("finance-forecast:"));
  const settings = source && /:(5|10|20):(low|base|high)$/.exec(source.id);
  return settings ? `${settings[1]} years, ${settings[2]} inflation` : undefined;
}

export function buildFinanceAnswer(
  workspace: Workspace, property: Property, question: string, previousQuestion?: string,
): AssistantAnswer {
  const previous = previousQuestion ?? "";
  const years = requestedYears(question) ?? requestedYears(previous) ?? 5;
  const scenario = requestedScenario(question) ?? requestedScenario(previous) ?? "base";
  const horizon = financeHorizons.find(value => value === years);
  const id = `finance-forecast:${property.id}${horizon ? `:${horizon}:${scenario}` : ""}`;
  const source = { id, label: "Property financial plan", section: "Costs" } as const;
  if (!horizon) return {
    method: "local", sources: [source],
    text: `The financial plan for ${property.name} supports 5-, 10- and 20-year forecasts. Choose one of those horizons to see estimated costs and savings.`,
  };
  if (/\b(?:electricity|utility bills?|utilities|energy bills?|energy costs?|costs? of energy|water bills?|gas bills?)\b/i.test(question)) {
    return {
      method: "local", sources: [source],
      text: `The financial plan for ${property.name} estimates equipment maintenance, replacements, renovation balances and recorded commitments. An energy cost forecast needs a separate estimate of consumption and tariffs.`,
    };
  }

  const report = buildFinanceReport(workspace, property, { asOf: currentDate(property.timeZone), horizon, scenario });
  const period = `${report.years[0].year}–${report.years.at(-1)!.year}`;
  const inflation = `${financeScenarioLabels[scenario].toLowerCase()} inflation of ${report.inflationBps / 100}% a year`;
  const formatter = new Intl.NumberFormat("en", { style: "currency", currency: property.currency, currencyDisplay: "code" });
  const scale = 10 ** (formatter.resolvedOptions().maximumFractionDigits ?? 2);
  const money = (minor: number) => formatter.format(minor / scale);
  const costSources = [{ ...source, detail: `${horizon} calendar years (${period}) · ${inflation} · as of ${report.asOf}.` }];
  if (report.remainingCostsMinor === 0) return {
    method: "local", sources: costSources,
    text: `The ${horizon}-year financial plan for ${property.name} (${period}) currently has no projected costs under ${inflation}. The estimates depend on recorded service and replacement costs, renovation estimates and future-dated expenses.`,
  };

  const components = [
    { key: "maintenanceMinor", label: "Scheduled maintenance" },
    { key: "replacementMinor", label: "Equipment replacements" },
    { key: "renovationMinor", label: "Renovation balances" },
    { key: "committedMinor", label: "Future-dated expenses" },
  ] as const;
  const breakdown = components.map(({ key, label }) => ({ label, amount: report.years.reduce((sum, year) => sum + year[key], 0) }));
  const maintenance = breakdown[0].amount;
  const parts = [
    `The ${horizon}-year plan for ${property.name} (${period}) estimates ${money(report.remainingCostsMinor)} in costs still ahead, using ${inflation}.`,
    maintenance > 0
      ? `Scheduled maintenance accounts for ${money(maintenance)} of that estimate.`
      : "This forecast has no scheduled maintenance costs. Maintenance estimates depend on service intervals and costs recorded on equipment.",
    ...breakdown.slice(1).filter(item => item.amount > 0).map(item => `${item.label} account for ${money(item.amount)}.`),
    `With a starting reserve of ${money(report.settings.openingReserveMinor)}, the plan estimates monthly savings of ${money(report.suggestedMonthlySavingsMinor)} to cover costs at each year end.`,
  ];
  return {
    text: parts.join(" "),
    sources: costSources,
    method: "local",
  };
}
