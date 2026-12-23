import { patch, S, type Contact, type NoteItem, type TaskItem, type ReminderItem } from "@/lib/store";

export async function jget<T>(url: string): Promise<T> {
  const r = await fetch(url, { cache: "no-store" });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((j as { error?: string }).error || `HTTP ${r.status}`);
  return j as T;
}

export async function jsend<T>(url: string, method: string, body?: unknown): Promise<T> {
  const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((j as { error?: string }).error || `HTTP ${r.status}`);
  return j as T;
}

export type Kind = "contacts" | "notes" | "tasks" | "reminders";

export async function refresh(kind: Kind) {
  try {
    const { items } = await jget<{ items: unknown[] }>(`/api/data/${kind}`);
    if (kind === "contacts") patch({ contacts: items as Contact[] });
    if (kind === "notes") patch({ notes: items as NoteItem[] });
    if (kind === "tasks") patch({ tasks: items as TaskItem[] });
    if (kind === "reminders") patch({ reminders: items as ReminderItem[] });
    return items;
  } catch {
    return [];
  }
}

export async function refreshAll() {
  await Promise.all((["contacts", "notes", "tasks", "reminders"] as Kind[]).map(refresh));
}

export async function create(kind: Kind | "messages", body: Record<string, unknown>) {
  const r = await jsend<{ item: Record<string, unknown> }>(`/api/data/${kind}`, "POST", body);
  if (kind !== "messages") await refresh(kind);
  return r.item;
}
export async function update(kind: Kind, body: Record<string, unknown>) {
  await jsend(`/api/data/${kind}`, "PATCH", body);
  await refresh(kind);
}
export async function remove(kind: Kind, id: number) {
  await jsend(`/api/data/${kind}?id=${id}`, "DELETE");
  await refresh(kind);
}

export function findContact(query: string) {
  const q = query.toLowerCase().replace(/[’']s\b/g, "").trim();
  const list = S().contacts;
  return (
    list.find((c) => c.name.toLowerCase() === q) ||
    list.find((c) => `${c.name} ${c.relation}`.toLowerCase().includes(q)) ||
    list.find((c) => q.split(/\s+/).every((w) => `${c.name} ${c.relation}`.toLowerCase().includes(w))) ||
    // "faizan's father" → relation match
    list.find((c) => q.split(/\s+/).some((w) => w.length > 2 && c.relation.toLowerCase() === w))
  );
}
