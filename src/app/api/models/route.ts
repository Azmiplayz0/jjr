import { db } from "@/db";
import { models } from "@/db/schema";
import { desc } from "drizzle-orm";
import { mkdir, writeFile } from "fs/promises";
import path from "path";
import { randomUUID } from "crypto";

export const dynamic = "force-dynamic";

const MODEL_DIR = path.join(process.cwd(), "data", "models");

export async function GET() {
  try {
    const rows = await db.select().from(models).orderBy(desc(models.id));
    return Response.json({ items: rows });
  } catch (e) {
    return Response.json({ error: String(e) }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) return Response.json({ error: "No file supplied" }, { status: 400 });
    const ext = (file.name.split(".").pop() || "").toLowerCase();
    if (ext !== "glb" && ext !== "gltf") {
      return Response.json({ error: "Unsupported format. A loader is implemented for GLB and GLTF only." }, { status: 400 });
    }
    if (file.size > 150 * 1024 * 1024) return Response.json({ error: "File exceeds 150 MB limit" }, { status: 400 });
    await mkdir(MODEL_DIR, { recursive: true });
    const filename = `${randomUUID()}.${ext}`;
    await writeFile(path.join(MODEL_DIR, filename), Buffer.from(await file.arrayBuffer()));
    const [row] = await db
      .insert(models)
      .values({ name: file.name.replace(/\.[^.]+$/, ""), filename, ext, size: file.size })
      .returning();
    return Response.json({ item: row });
  } catch (e) {
    return Response.json({ error: String(e) }, { status: 500 });
  }
}
