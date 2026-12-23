import os from "os";
import { statfs } from "fs/promises";

export const dynamic = "force-dynamic";

type CpuSnap = { idle: number; total: number };

function snap(): CpuSnap {
  let idle = 0;
  let total = 0;
  for (const c of os.cpus()) {
    const t = c.times;
    idle += t.idle;
    total += t.user + t.nice + t.sys + t.idle + t.irq;
  }
  return { idle, total };
}

export async function GET() {
  const a = snap();
  await new Promise((r) => setTimeout(r, 250));
  const b = snap();
  const dTotal = b.total - a.total;
  const cpuPct = dTotal > 0 ? Math.round((1 - (b.idle - a.idle) / dTotal) * 1000) / 10 : null;

  let disk: { total: number; free: number } | null = null;
  try {
    const s = await statfs(process.cwd());
    disk = { total: Number(s.blocks) * Number(s.bsize), free: Number(s.bavail) * Number(s.bsize) };
  } catch {
    disk = null;
  }
  const mem = process.memoryUsage();
  return Response.json({
    scope: "host running the JARVIS server",
    cpu: { usagePct: cpuPct, cores: os.cpus().length, model: os.cpus()[0]?.model ?? "unknown", load1: os.loadavg()[0] },
    memory: { total: os.totalmem(), free: os.freemem() },
    disk,
    platform: `${os.platform()} ${os.release()} (${os.arch()})`,
    hostname: os.hostname(),
    uptimeSec: os.uptime(),
    process: { rss: mem.rss, heapUsed: mem.heapUsed, uptimeSec: process.uptime(), node: process.version },
    time: Date.now(),
  });
}
