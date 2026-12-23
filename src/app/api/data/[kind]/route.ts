import { db } from "@/db";
import { contacts, notes, tasks, reminders, messages } from "@/db/schema";
import { desc, eq, asc } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";

export const dynamic = "force-dynamic";

type Kind = "contacts" | "notes" | "tasks" | "reminders" | "messages";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const tables: Record<Kind, { t: any; allowed: string[] }> = {
  contacts: { t: contacts, allowed: ["name", "relation", "phone", "email", "notes"] },
  notes: { t: notes, allowed: ["title", "body"] },
  tasks: { t: tasks, allowed: ["title", "done"] },
  reminders: { t: reminders, allowed: ["title", "dueAt", "fired"] },
  messages: { t: messages, allowed: ["role", "content", "meta"] },
};

function pick(kind: Kind, body: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  for (const k of tables[kind].allowed) {
    if (body[k] !== undefined) out[k] = k === "dueAt" ? new Date(String(body[k])) : body[k];
  }
  return out;
}

async function resolve(params: Promise<{ kind: string }>): Promise<Kind | null> {
  const { kind } = await params;
  return kind in tables ? (kind as Kind) : null;
}

export async function GET(_req: Request, ctx: { params: Promise<{ kind: string }> }) {
  const kind = await resolve(ctx.params);
  if (!kind) return Response.json({ error: "unknown collection" }, { status: 404 });
  const t = tables[kind].t as PgTable & { id: never; createdAt: never; dueAt: never; name: never };
  try {
    let rows;
    if (kind === "reminders") rows = await db.select().from(t).orderBy(asc(tables.reminders.t.dueAt));
    else if (kind === "contacts") rows = await db.select().from(t).orderBy(asc(tables.contacts.t.name));
    else if (kind === "messages") rows = await db.select().from(t).orderBy(desc(tables.messages.t.id)).limit(60);
    else rows = await db.select().from(t).orderBy(desc(tables[kind].t.id));
    if (kind === "messages") rows = rows.reverse();
    return Response.json({ items: rows });
  } catch (e) {
    return Response.json({ error: String(e) }, { status: 500 });
  }
}

export async function POST(req: Request, ctx: { params: Promise<{ kind: string }> }) {
  const kind = await resolve(ctx.params);
  if (!kind) return Response.json({ error: "unknown collection" }, { status: 404 });
  try {
    const body = (await req.json()) as Record<string, unknown>;
    const values = pick(kind, body);
    const [row] = (await db.insert(tables[kind].t).values(values).returning()) as unknown[];
    return Response.json({ item: row });
  } catch (e) {
    return Response.json({ error: String(e) }, { status: 400 });
  }
}

export async function PATCH(req: Request, ctx: { params: Promise<{ kind: string }> }) {
  const kind = await resolve(ctx.params);
  if (!kind) return Response.json({ error: "unknown collection" }, { status: 404 });
  try {
    const body = (await req.json()) as Record<string, unknown>;
    const id = Number(body.id);
    const [row] = (await db.update(tables[kind].t).set(pick(kind, body)).where(eq(tables[kind].t.id, id)).returning()) as unknown[];
    return Response.json({ item: row });
  } catch (e) {
    return Response.json({ error: String(e) }, { status: 400 });
  }
}

export async function DELETE(req: Request, ctx: { params: Promise<{ kind: string }> }) {
  const kind = await resolve(ctx.params);
  if (!kind) return Response.json({ error: "unknown collection" }, { status: 404 });
  const url = new URL(req.url);
  const id = Number(url.searchParams.get("id"));
  try {
    if (kind === "messages" && !id) {
      await db.delete(messages);
    } else {
      await db.delete(tables[kind].t).where(eq(tables[kind].t.id, id));
    }
    return Response.json({ ok: true });
  } catch (e) {
    return Response.json({ error: String(e) }, { status: 400 });
  }
}
