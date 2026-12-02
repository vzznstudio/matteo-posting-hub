import Link from "next/link";
import { Shell } from "@/components/Shell";
import { PageHeader } from "@/components/ui";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

const PAGE = 200;
const LEVEL = { info: "bg-[#30d158]", warn: "bg-warn", error: "bg-danger" } as Record<string, string>;

type Search = Promise<{ level?: string; area?: string; before?: string }>;

/** Everything the hub did when publishing, newest first. Kept forever. */
export default async function LogsPage({ searchParams }: { searchParams: Search }) {
  const q = await searchParams;
  const before = q.before ? new Date(q.before) : null;
  const where = {
    ...(q.level === "error" ? { level: "error" } : q.level === "problems" ? { level: { in: ["warn", "error"] } } : {}),
    ...(q.area ? { area: q.area } : {}),
    ...(before && !Number.isNaN(before.getTime()) ? { at: { lt: before } } : {}),
  };
  const [rows, areas] = await Promise.all([
    db.log.findMany({ where, orderBy: { at: "desc" }, take: PAGE + 1 }),
    db.log.findMany({ distinct: ["area"], select: { area: true }, orderBy: { area: "asc" } }),
  ]);
  const more = rows.length > PAGE;
  const list = rows.slice(0, PAGE);
  const posts = new Map(
    (await db.post.findMany({ where: { id: { in: [...new Set(list.map((r) => r.postId).filter(Boolean) as string[])] } }, select: { id: true, caption: true, group: { select: { name: true } } } }))
      .map((p) => [p.id, `${p.group?.name ?? "No group"} · ${p.caption.split("\n")[0].slice(0, 60) || "No caption"}`]),
  );
  const href = (o: Record<string, string | undefined>) => {
    const s = new URLSearchParams(Object.entries({ level: q.level, area: q.area, ...o }).filter(([, v]) => v) as [string, string][]).toString();
    return `/settings/logs${s ? `?${s}` : ""}`;
  };
  const chip = (on: boolean) => `rounded-full border px-3 py-1.5 text-[12.5px] font-medium ${on ? "border-accent bg-accent/15 text-ink" : "border-line text-muted hover:text-ink"}`;
  const day = (d: Date) => d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

  return (
    <Shell>
      <div className="mx-auto max-w-[960px] px-4 py-8 md:px-10 md:py-12">
        <PageHeader
          title="Logs"
          sub="What the hub sent to each platform, file conversions, sound baking, retries and status changes. Times in UTC. Kept forever."
          actions={<Link href="/settings" className="text-[13px] text-muted hover:text-ink">Back to Settings</Link>}
        />
        <div className="mb-3 flex flex-wrap gap-1.5">
          <Link className={chip(!q.level)} href={href({ level: undefined, before: undefined })}>Everything</Link>
          <Link className={chip(q.level === "problems")} href={href({ level: "problems", before: undefined })}>Warnings + errors</Link>
          <Link className={chip(q.level === "error")} href={href({ level: "error", before: undefined })}>Errors</Link>
        </div>
        <div className="mb-6 flex flex-wrap gap-1.5">
          <Link className={chip(!q.area)} href={href({ area: undefined, before: undefined })}>All areas</Link>
          {areas.map(({ area }) => (
            <Link key={area} className={chip(q.area === area)} href={href({ area, before: undefined })}>{area}</Link>
          ))}
        </div>

        {list.length === 0 ? (
          <p className="rounded-2xl border border-line px-6 py-14 text-center text-muted">Nothing logged yet. Entries appear as posts are sent, converted and published.</p>
        ) : (
          <ol className="overflow-hidden rounded-2xl border border-line bg-surface">
            {list.map((r, i) => (
              <li key={r.id}>
                {(i === 0 || day(list[i - 1].at) !== day(r.at)) && (
                  <div className="border-b border-line bg-elev/60 px-4 py-1.5 text-[11.5px] font-semibold text-muted">{day(r.at)}</div>
                )}
                <div className="flex gap-3 border-b border-line/60 px-4 py-2.5 text-[13px] last:border-b-0">
                  <span className="tabular w-[62px] shrink-0 pt-px text-faint">{r.at.toISOString().slice(11, 19)}</span>
                  <span className={`mt-1.5 size-2 shrink-0 rounded-full ${LEVEL[r.level] ?? "bg-faint"}`} title={r.level} />
                  <span className="w-[74px] shrink-0 truncate pt-px text-[12px] font-medium text-muted">{r.area}</span>
                  <span className="min-w-0 flex-1">
                    <span className={`block break-words ${r.level === "error" ? "text-danger" : ""}`}>{r.message}</span>
                    {r.postId && <span className="mt-0.5 block truncate text-[11.5px] text-faint">{posts.get(r.postId) ?? "Post removed from the hub"}</span>}
                  </span>
                </div>
              </li>
            ))}
          </ol>
        )}
        {more && (
          <div className="mt-4 flex justify-center">
            <Link href={href({ before: list[list.length - 1].at.toISOString() })} className="rounded-lg bg-elev px-4 py-2 text-[13px] font-medium hover:bg-elev2">Older entries</Link>
          </div>
        )}
      </div>
    </Shell>
  );
}
