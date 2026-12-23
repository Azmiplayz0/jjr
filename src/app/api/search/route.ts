export const dynamic = "force-dynamic";

type Result = { title: string; snippet: string; url: string };

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams.get("q")?.trim();
  if (!q) return Response.json({ error: "Missing query" }, { status: 400 });
  const results: Result[] = [];
  const sources: string[] = [];
  try {
    const ddg = await fetch(
      `https://api.duckduckgo.com/?q=${encodeURIComponent(q)}&format=json&no_html=1&skip_disambig=1`,
      { signal: AbortSignal.timeout(6000) },
    );
    if (ddg.ok) {
      const d = await ddg.json();
      if (d.AbstractText) {
        results.push({ title: d.Heading || q, snippet: d.AbstractText, url: d.AbstractURL || "" });
        sources.push("DuckDuckGo");
      }
    }
  } catch {
    /* fall through */
  }
  try {
    const w = await fetch(
      `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(q)}&format=json&srlimit=4&origin=*`,
      { signal: AbortSignal.timeout(6000), headers: { "User-Agent": "JARVIS-Mark85/1.0" } },
    );
    if (w.ok) {
      const d = await w.json();
      for (const r of d?.query?.search ?? []) {
        results.push({
          title: r.title,
          snippet: String(r.snippet).replace(/<[^>]+>/g, "").replace(/&quot;/g, '"').replace(/&amp;/g, "&"),
          url: `https://en.wikipedia.org/wiki/${encodeURIComponent(String(r.title).replace(/ /g, "_"))}`,
        });
      }
      sources.push("Wikipedia");
    }
  } catch {
    /* ignore */
  }
  if (!results.length) {
    return Response.json({ error: "Search providers unreachable or returned nothing.", results: [] }, { status: 502 });
  }
  return Response.json({ query: q, sources, results });
}
