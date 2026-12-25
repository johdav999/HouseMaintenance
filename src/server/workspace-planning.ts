import { randomUUID } from "node:crypto";
import type { Alert, Asset, Diagnosis, ForecastYear, Reading, Workspace } from "../domain/workspace";
import { currentDate, plusMonths } from "./workspace-validation";

export function planAsset(workspace: Workspace, asset: Asset, timeZone: string, previous?: Asset) {
  const priorTasks = workspace.tasks.filter((task) =>
    task.assetId === asset.id && task.status === "open" && task.source !== "manual");
  workspace.tasks = workspace.tasks.filter((task) => !priorTasks.includes(task));
  const history = workspace.history
    .filter((entry) => entry.assetId === asset.id &&
      workspace.tasks.some((task) => task.id === entry.taskId && task.source === "service"))
    .map((entry) => entry.completedOn)
    .sort();
  const measuredFrom = history.at(-1) ?? asset.installedOn ?? currentDate(timeZone);
  if (asset.serviceIntervalMonths) {
    const prior = priorTasks.find(task => task.source === "service");
    const keepDueDate = prior && previous?.serviceIntervalMonths === asset.serviceIntervalMonths &&
      previous.installedOn === asset.installedOn;
    workspace.tasks.push({
      ...prior,
      id: prior?.id ?? randomUUID(),
      propertyId: asset.propertyId, assetId: asset.id,
      title: `Service ${asset.name}`,
      dueOn: keepDueDate ? prior.dueOn : plusMonths(measuredFrom, asset.serviceIntervalMonths),
      reason: `Recorded service interval of ${asset.serviceIntervalMonths} months.`,
      status: "open", intervalMonths: asset.serviceIntervalMonths, source: "service",
    });
  }
  if (asset.warrantyExpiresOn && !workspace.tasks.some((task) =>
    task.assetId === asset.id && task.source === "warranty" && task.status === "completed" &&
    task.dueOn === asset.warrantyExpiresOn)) {
    const prior = priorTasks.find(task => task.source === "warranty");
    workspace.tasks.push({
      ...prior,
      id: prior?.id ?? randomUUID(),
      propertyId: asset.propertyId, assetId: asset.id,
      title: `Review ${asset.name} warranty`,
      dueOn: prior && previous?.warrantyExpiresOn === asset.warrantyExpiresOn ? prior.dueOn : asset.warrantyExpiresOn,
      reason: "Recorded warranty expiration. Review coverage before the deadline.",
      status: "open", source: "warranty",
    });
  }
}

export function assessDiagnosis(propertyId: string, asset: Asset | undefined, symptoms: string): Diagnosis {
  const base = {
    id: randomUUID(), propertyId, assetId: asset?.id, symptoms,
    createdAt: new Date().toISOString(),
    sources: asset ? [`Workspace inventory: ${asset.name}`] : [],
  };
  const immediateHazard = /gas\s+leak|(?:smell|odor|odour)\b.{0,30}\bgas\b|carbon monoxide|\bco alarm\b|rotten eggs?|\b(?:smoke|fire|sparks?|burning|collapse)\b|electric shock|gaslukt|gasläcka|kolmonoxid|röklukt|\bbrand\b/i;
  if (immediateHazard.test(symptoms)) {
    return {
      ...base, urgency: "emergency",
      summary: "This description may indicate an immediate hazard. Move to a safe place and contact the appropriate local emergency service.",
      checks: [], questions: [],
    };
  }
  if (/\bgas\b|electri|wiring|mains|breaker|high voltage|structural|load.bearing|refrigerant|asbestos|mold|mould|flood|elcentral|mögel|översväm/i.test(symptoms)) {
    return {
      ...base, urgency: "professional",
      summary: "Arrange an assessment by a qualified professional for the affected system.",
      checks: [], questions: ["Which area or equipment is affected?"],
    };
  }
  if (/radiator|centralvärme/i.test(symptoms) && /cold|not (?:heating|warm)|kall/i.test(symptoms)) {
    return {
      ...base, urgency: "routine",
      summary: "Check whether the change affects one radiator or several. That helps distinguish a local problem from a property-wide heating issue.",
      checks: ["Record which rooms are affected and whether the thermostat is calling for heat."],
      questions: ["Are other radiators warm?", "Does this radiator feel colder at the top or the bottom?"],
    };
  }
  return {
    ...base, urgency: "routine",
    summary: "Record the visible symptoms and consult the equipment manual or a qualified service provider if the issue persists.",
    checks: ["Record any displayed error code without opening equipment.", "Check the workspace for recent service or warranty information."],
    questions: ["When did the symptom begin?", "Does it occur continuously or during a particular operating cycle?"],
  };
}

export function evaluateReading(workspace: Workspace, reading: Reading): Alert | undefined {
  const matching = workspace.readings.filter((entry) =>
    !entry.sensorId && entry.propertyId === reading.propertyId && entry.assetId === reading.assetId &&
    entry.sensor === reading.sensor && entry.metric === reading.metric)
    .sort((left, right) => left.recordedAt.localeCompare(right.recordedAt));
  const recent = matching.slice(-3);
  const gap = Date.parse(recent.at(-1)?.recordedAt ?? "") - Date.parse(recent[0]?.recordedAt ?? "");
  if (recent.length < 3 || recent.at(-1)?.id !== reading.id || gap < 30 * 60_000 || gap > 72 * 3_600_000) return;
  if (workspace.alerts.some((alert) => !alert.sensorId && alert.propertyId === reading.propertyId && alert.assetId === reading.assetId &&
    alert.sensor === reading.sensor && alert.metric === reading.metric && alert.status === "open")) return;
  const baseline = matching.slice(-12, -3);
  const baselineAverage = baseline.reduce((sum, entry) => sum + entry.value, 0) / baseline.length;
  const findings = {
    humidity: ["Sustained high humidity", "All three recent readings reached at least 75% relative humidity.", "Look for visible moisture in accessible areas and contact a qualified professional if conditions persist."],
    temperature: ["Freezing temperatures", "All three recent readings reached 0 °C or lower.", "Review freeze protection for exposed equipment."],
    waterFlow: ["Repeated water flow", "All three recent readings recorded positive flow.", "Check whether scheduled appliances or irrigation explain the readings."],
    energy: ["Energy use above baseline", "Each of the three recent readings exceeded the previous sensor average by 50%.", "Check whether seasonal operation or a change in occupancy explains the readings."],
  };
  const criterion = {
    humidity: (value: number) => value >= 75,
    temperature: (value: number) => value <= 0,
    waterFlow: (value: number) => value > 0,
    energy: (value: number) => baseline.length >= 5 && baselineAverage > 0 && value > baselineAverage * 1.5,
  };
  if (!recent.every((entry) => criterion[reading.metric](entry.value))) return;
  const [title, explanation, recommendation] = findings[reading.metric];
  return { id: randomUUID(), propertyId: reading.propertyId, assetId: reading.assetId,
    sensor: reading.sensor, metric: reading.metric, title, explanation, recommendation,
    createdAt: new Date().toISOString(), readingIds: recent.map((entry) => entry.id), status: "open" };
}

export function projectWorkspace(workspace: Workspace): ForecastYear[] {
  return workspace.properties.flatMap((property) => {
    const currentYear = Number(currentDate(property.timeZone).slice(0, 4));
    const assets = workspace.assets.filter((asset) => asset.propertyId === property.id && !asset.retiredOn);
    return Array.from({ length: 5 }, (_, index) => {
      const year = currentYear + index;
      const assumptions: string[] = [];
      let maintenanceMinor = 0;
      let replacementMinor = 0;
      for (const asset of assets) {
        if (asset.serviceIntervalMonths && asset.serviceCostMinor !== undefined) {
          maintenanceMinor += Math.round(asset.serviceCostMinor * 12 / asset.serviceIntervalMonths);
          assumptions.push(`${asset.name}: recorded service cost annualized over its service interval.`);
        }
        if (asset.installedOn && asset.lifespanYears && asset.replacementCostMinor !== undefined) {
          const replacementYear = Math.max(currentYear, Number(asset.installedOn.slice(0, 4)) + asset.lifespanYears);
          if (year === replacementYear) {
            replacementMinor += asset.replacementCostMinor;
            assumptions.push(`${asset.name}: replacement based on recorded installation date and lifespan.`);
          }
        }
      }
      const actualMinor = workspace.expenses.filter((item) =>
        item.propertyId === property.id && Number(item.date.slice(0, 4)) === year)
        .reduce((sum, item) => sum + item.amountMinor, 0);
      if (!assumptions.length) assumptions.push("Add service or replacement assumptions to active assets to estimate future costs.");
      return { propertyId: property.id, currency: property.currency, year, actualMinor, maintenanceMinor,
        replacementMinor, totalMinor: maintenanceMinor + replacementMinor, assumptions };
    });
  });
}
