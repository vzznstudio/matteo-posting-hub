import { db } from "./db";
import { researchLabel } from "./queries";
import { refId } from "./ids";

const KIND: Record<string, string> = { research: "Research", brief: "Watch & brief", generate: "Video", caption: "Caption", carousel: "Carousel", collect: "Carousel references" };

/** What each job was about, for the chat pages. */
export async function jobTitles(ids: string[]) {
  const jobs = await db.job.findMany({ where: { id: { in: [...new Set(ids)] } }, include: { reference: { select: { num: true, summary: true, handle: true } } } });
  const groups = new Map((await db.group.findMany({ select: { id: true, name: true } })).map((g) => [g.id, g.name]));
  return new Map(jobs.map((j) => [j.id, {
    kind: KIND[j.kind] ?? j.kind, status: j.status, note: j.note, error: j.error,
    group: j.groupId ? groups.get(j.groupId) ?? "Deleted group" : null,
    label: j.reference ? `${refId(j.reference.num)} · ${j.reference.summary.slice(0, 120) || (j.reference.handle ? `@${j.reference.handle}` : "")}` : j.kind === "research" ? researchLabel(j.payload, j.result) : null,
  }]));
}

export const stamp = (d: Date | null) => (d ? `${d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })}, ${d.toISOString().slice(11, 16)}` : "");
export const minutes = (a: Date | null, b: Date | null) => (a && b ? ` · ${Math.max(1, Math.round((b.getTime() - a.getTime()) / 60_000))} min` : "");
