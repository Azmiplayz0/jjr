import { db } from "@/db";
import { models } from "@/db/schema";
import { eq } from "drizzle-orm";
import { readFile, unlink } from "fs/promises";
import path from "path";

export const dynamic = "force-dynamic";

const MODEL_DIR = path.join(process.cwd(), "data", "models");

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const [row] = await db.select().from(models).where(eq(models.id, Number(id)));
  if (!row) return new Response("Not found", { status: 404 });
  try {
    const buf = await readFile(path.join(MODEL_DIR, row.filename));
    return new Response(new Uint8Array(buf), {
      headers: {
        "Content-Type": row.ext === "glb" ? "model/gltf-binary" : "model/gltf+json",
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch {
    return new Response("File missing on disk", { status: 410 });
  }
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const [row] = await db.select().from(models).where(eq(models.id, Number(id)));
  if (row) {
    await unlink(path.join(MODEL_DIR, row.filename)).catch(() => {});
    await db.delete(models).where(eq(models.id, row.id));
  }
  return Response.json({ ok: true });
}
