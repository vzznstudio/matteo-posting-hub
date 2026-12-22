import Link from "next/link";
import { Shell } from "@/components/Shell";
import { PageHeader } from "@/components/ui";
import { db } from "@/lib/db";
import { jobTitles, minutes, stamp } from "@/lib/chatView";

export const dynamic = "force-dynamic";

const PAGE = 100;
const KINDS = [["", "Everything"], ["research", "Research"], ["generate", "Videos"], ["caption", "Captions"], ["carousel", "Carousels"]] as const;
const STATUS: Record<string, string> = { done: "text-ok", review: "text-ok", failed: "text-danger", running: "text-accent", deferred: "text-warn" };

/** Every Claude chat of a job, newest first, also of jobs cleared from the Pipeline tab. */
export default async function ChatsPage({ searchParams }: { searchParams: Promise<{ kind?: string; before?: string }> }) {
  const q = await searchParams;
  const kind = KINDS.find(([k]) => k && k === q.kind)?.[0];
  const before = q.before ? new Date(q.before) : null;
  const ids = kind ? (await db.job.findMany({ where: { kind }, select: { id: true } })).map((j) => j.id) : null;
  const rows = await db.jobChat.findMany({
    where: { ...(ids ? { jobId: { in: ids } } : {}), ...(before && !Number.isNaN(before.getTime()) ? { startedAt: { lt: before } } : {}) },
    orderBy: { startedAt: { sort: "desc", nulls: "last" } }, take: PAGE + 1,
  });
  const list = rows.slice(0, PAGE);
  const jobs = await jobTitles(list.map((r) => r.jobId));
  const href = (o: Record<string, string | undefined>) => {
    const s = new URLSearchParams(Object.entries(o).filter(([, v]) => v) as [string, string][]).toString();
    return `/research/chats${s ? `?${s}` : ""}`;
  };
  return (
    <Shell>
      <div className="mx-auto max-w-[960px] px-4 py-8 md:px-10 md:py-12">
        <PageHeader title="Claude chats" sub="What Claude did in each job, step by step. Times in UTC." actions={<Link href="/research?tab=pipeline" className="text-[13px] text-muted hover:text-ink">Back to Pipeline</Link>} />
        <div className="mb-6 flex flex-wrap gap-1.5">
          {KINDS.map(([k, label]) => (
            <Link key={k} href={href({ kind: k })} className={`rounded-full border px-3 py-1.5 text-[12.5px] font-medium ${(kind ?? "") === k ? "border-accent bg-accent/15 text-ink" : "border-line text-muted hover:text-ink"}`}>{label}</Link>
          ))}
        </div>
        {list.length === 0 ? (
          <p className="rounded-2xl border border-line px-6 py-14 text-center text-muted">No chats yet. Each one appears when its job ends.</p>
        ) : (
          <ol className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
            {list.map((r) => {
              const j = jobs.get(r.jobId);
              return (
                <li key={r.id}>
                  <Link href={`/research/chats/${r.jobId}?run=${r.sessionId}`} className="block px-5 py-3.5 hover:bg-elev/60">
                    <span className="flex flex-wrap items-center gap-x-2 text-[14px]">
                      <span className="font-semibold">{j?.kind ?? "Job"}</span>
                      {j?.group && <span className="text-muted">· {j.group}</span>}
                      {j && <span className={`text-[12.5px] font-medium capitalize ${STATUS[j.status] ?? "text-muted"}`}>{j.status}</span>}
                    </span>
                    {j?.label && <span className="mt-0.5 block truncate text-[13px] text-muted">{j.label}</span>}
                    <span className="tabular mt-0.5 block text-[12.5px] text-faint">{stamp(r.startedAt)}{minutes(r.startedAt, r.endedAt)} · {r.messages} messages</span>
                  </Link>
                </li>
              );
            })}
          </ol>
        )}
        {rows.length > PAGE && list[list.length - 1].startedAt && (
          <div className="mt-4 flex justify-center">
            <Link href={href({ kind, before: list[list.length - 1].startedAt!.toISOString() })} className="rounded-lg bg-elev px-4 py-2 text-[13px] font-medium hover:bg-elev2">Older chats</Link>
          </div>
        )}
      </div>
    </Shell>
  );
}
