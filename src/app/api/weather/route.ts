import { lowestCityForecast, weatherSource } from "../../../integrations/weather";
import { authorizeWorkspace } from "../../../server/workspace-auth";
import { readWorkspace } from "../../../server/workspace-store";

function failure(error: string, status: number) {
  return Response.json({ error }, { status });
}

export async function POST(request: Request) {
  const denial = await authorizeWorkspace(request, "read");
  if (denial) return denial;

  let input: { propertyId?: unknown; city?: unknown } | null;
  try {
    input = await request.json();
  } catch {
    return failure("Enter a city to check the forecast.", 400);
  }
  const propertyId = input?.propertyId;
  const city = typeof input?.city === "string" ? input.city.trim() : "";
  if (typeof propertyId !== "string" || !propertyId || city.length < 2 || city.length > 100 ||
      !/^[\p{L}\p{M}][\p{L}\p{M} .,'’()-]*$/u.test(city)) {
    return failure("Select a property and enter a city name. You can include a region or country after a comma.", 400);
  }

  const workspace = await readWorkspace();
  const property = workspace.properties.find((item) => item.id === propertyId);
  if (!property) return failure("The selected property was not found.", 404);

  try {
    const forecast = await lowestCityForecast(city);
    if (!forecast) return failure("Open-Meteo could not find that city. Try including its region or country.", 404);
    const freezeRisk = forecast.lowC <= 0;
    const recommendation = freezeRisk
      ? "Confirm the forecast for " + property.name + " before acting. Check whether outdoor faucets or exposed pipes need winter protection. Follow the equipment instructions or ask a qualified professional if you are unsure."
      : null;
    return Response.json({ ...forecast, freezeRisk, recommendation, source: weatherSource }, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return failure("The forecast is temporarily unavailable. Try again later.", 502);
  }
}
