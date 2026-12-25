export const weatherSource = "Open-Meteo";

type Place = {
  name: string;
  admin1?: string;
  country?: string;
  latitude: number;
  longitude: number;
};

type DailyForecast = {
  time?: unknown;
  temperature_2m_min?: unknown;
};

async function fetchWeather<T>(endpoint: string, parameters: Record<string, string>, signal: AbortSignal): Promise<T> {
  const url = new URL(endpoint);
  url.search = new URLSearchParams(parameters).toString();
  const response = await fetch(url, { signal, redirect: "error", cache: "no-store" });
  if (!response.ok) throw new Error("Weather provider unavailable.");
  return response.json() as Promise<T>;
}

export async function lowestCityForecast(city: string) {
  const signal = AbortSignal.timeout(8_000);
  const geocoding = await fetchWeather<{ results?: Place[] }>(
    "https://geocoding-api.open-meteo.com/v1/search",
    { name: city, count: "1", language: "en", format: "json" },
    signal,
  );
  const place = geocoding.results?.[0];
  if (!place) return null;
  if (typeof place.name !== "string" || !Number.isFinite(place.latitude) || !Number.isFinite(place.longitude)) {
    throw new Error("Invalid geocoding result.");
  }

  const forecast = await fetchWeather<{ daily?: DailyForecast }>(
    "https://api.open-meteo.com/v1/forecast",
    {
      latitude: String(place.latitude),
      longitude: String(place.longitude),
      daily: "temperature_2m_min",
      temperature_unit: "celsius",
      timezone: "auto",
      forecast_days: "3",
    },
    signal,
  );
  const dates = forecast.daily?.time;
  const temperatures = forecast.daily?.temperature_2m_min;
  if (!Array.isArray(dates) || !Array.isArray(temperatures) || dates.length !== 3 || temperatures.length !== 3) {
    throw new Error("Incomplete weather forecast.");
  }
  let coldest: { forecastDate: string; lowC: number } | undefined;
  for (const [index, date] of dates.entries()) {
    const lowC: unknown = temperatures[index];
    if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        typeof lowC !== "number" || !Number.isFinite(lowC)) {
      throw new Error("Invalid weather forecast.");
    }
    if (!coldest || lowC < coldest.lowC) coldest = { forecastDate: date, lowC };
  }
  if (!coldest) throw new Error("Missing weather forecast.");
  const location = Array.from(new Set([place.name, place.admin1, place.country].filter(Boolean))).join(", ");
  return { ...coldest, location };
}
