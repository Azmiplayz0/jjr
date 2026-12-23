export const dynamic = "force-dynamic";

const CODES: Record<number, string> = {
  0: "clear sky", 1: "mainly clear", 2: "partly cloudy", 3: "overcast", 45: "fog", 48: "rime fog",
  51: "light drizzle", 53: "drizzle", 55: "heavy drizzle", 61: "light rain", 63: "rain", 65: "heavy rain",
  71: "light snow", 73: "snow", 75: "heavy snow", 80: "rain showers", 81: "rain showers", 82: "violent rain showers",
  95: "thunderstorm", 96: "thunderstorm with hail", 99: "severe thunderstorm with hail",
};

export async function GET(req: Request) {
  const u = new URL(req.url);
  const city = u.searchParams.get("city")?.trim();
  let lat = u.searchParams.get("lat");
  let lon = u.searchParams.get("lon");
  let place = city || "your location";
  try {
    if (city) {
      const g = await fetch(
        `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1`,
        { signal: AbortSignal.timeout(6000) },
      );
      const gd = await g.json();
      const r = gd?.results?.[0];
      if (!r) return Response.json({ error: `Could not find a location named "${city}"` }, { status: 404 });
      lat = String(r.latitude);
      lon = String(r.longitude);
      place = `${r.name}${r.country ? ", " + r.country : ""}`;
    }
    if (!lat || !lon) return Response.json({ error: "Provide a city, or grant location access." }, { status: 400 });
    const w = await fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=3`,
      { signal: AbortSignal.timeout(6000) },
    );
    const d = await w.json();
    const c = d.current;
    return Response.json({
      place,
      temperatureC: c.temperature_2m,
      feelsLikeC: c.apparent_temperature,
      humidity: c.relative_humidity_2m,
      windKmh: c.wind_speed_10m,
      condition: CODES[c.weather_code] ?? `code ${c.weather_code}`,
      forecast: d.daily.time.map((t: string, i: number) => ({
        date: t,
        maxC: d.daily.temperature_2m_max[i],
        minC: d.daily.temperature_2m_min[i],
        rainPct: d.daily.precipitation_probability_max[i],
      })),
      source: "Open-Meteo",
    });
  } catch (e) {
    return Response.json({ error: `Weather service unreachable: ${String(e)}` }, { status: 502 });
  }
}
