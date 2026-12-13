"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { motion } from "motion/react";
import { Check, ChevronDown, ExternalLink, Link2, Plus, RotateCw, Sparkles, Trash2, X } from "lucide-react";
import type { GroupDTO } from "@/lib/types";
import type { JobDTO, ReferenceDTO, ReferenceGroupDTO } from "@/lib/queries";
import { api, Button, formatWhen, PageHeader, useToast } from "./ui";

type Tab = "review" | "pipeline" | "references" | "characters";
type Props = { tab: Tab; references: ReferenceDTO[]; jobs: JobDTO[]; groups: GroupDTO[]; referenceGroups: ReferenceGroupDTO[] };

const compact = (n: number | null) => (n == null ? "–" : Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n));

export function ResearchClient({ tab, references, jobs, groups, referenceGroups }: Props) {
  const router = useRouter();
  // Running work changes on its own: refresh every 30 s while anything is open.
  const live = jobs.some((j) => ["queued", "running", "deferred"].includes(j.status)) || references.some((r) => r.status === "new");
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => router.refresh(), 30_000);
    return () => clearInterval(t);
  }, [live, router]);

  const tabs: { id: Tab; label: string }[] = [
    { id: "review", label: `Review${references.filter((r) => r.status === "pending").length ? ` · ${references.filter((r) => r.status === "pending").length}` : ""}` },
    { id: "pipeline", label: "Pipeline" },
    { id: "references", label: "Reference groups" },
    { id: "characters", label: "Characters" },
  ];
  return (
    <div className="mx-auto max-w-[1120px] px-4 pt-6 pb-16 sm:px-6 md:pt-12">
      <PageHeader
        title="Research"
        sub="Reels that beat their account's normal views. Approve them for your characters: Claude remakes them and schedules them by the Planner."
        actions={
          <div className="flex rounded-full bg-elev p-[3px]">
            {tabs.map((t) => (
              <Link key={t.id} href={`/research?tab=${t.id}`} className={`relative rounded-full px-4 py-1.5 text-[13px] font-medium transition-colors ${tab === t.id ? "text-ink" : "text-muted hover:text-ink"}`}>
                {tab === t.id && <motion.span layoutId="research-tab" className="absolute inset-0 rounded-full bg-[#636366]/60 shadow-[0_2px_8px_rgba(0,0,0,0.4)]" transition={{ type: "spring", stiffness: 500, damping: 40 }} />}
                <span className="relative">{t.label}</span>
              </Link>
            ))}
          </div>
        }
      />
      {tab === "review" && <Review references={references} jobs={jobs} groups={groups} referenceGroups={referenceGroups} />}
      {tab === "pipeline" && <Pipeline jobs={jobs} groups={groups} />}
      {tab === "references" && <ReferenceGroups referenceGroups={referenceGroups} groups={groups} />}
      {tab === "characters" && <Characters groups={groups} referenceGroups={referenceGroups} />}
    </div>
  );
}

/* ---------- review ---------- */

function Review({ references, jobs, groups, referenceGroups }: Omit<Props, "tab">) {
  const router = useRouter();
  const toast = useToast();
  const niches = useMemo(() => referenceGroups.map((r) => r.name), [referenceGroups]);
  const [niche, setNiche] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const shown = references.filter((r) => !niche || r.niche === niche);
  const open = shown.filter((r) => r.status === "pending" || r.status === "new");
  const decided = shown.filter((r) => ["approved", "rejected", "cancelled"].includes(r.status));
  const research = jobs.find((j) => j.kind === "research" && ["queued", "running", "deferred"].includes(j.status));

  async function runResearch() {
    setBusy(true);
    try {
      await api("/api/jobs", { method: "POST" });
      toast("Research queued. Claude picks it up within 5 minutes.");
      router.refresh();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  if (!niches.length) {
    return (
      <div className="rounded-2xl border border-line bg-surface p-6 text-[15px] text-muted">
        No reference group yet. Open <Link href="/research?tab=references" className="text-accent">Reference groups</Link>, create one per niche
        (for example nutrition, cartoon, drama), add the viral accounts to watch, and pick the posting groups that remake them.
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <Chip on={niche === null} onClick={() => setNiche(null)}>All</Chip>
          {niches.map((n) => <Chip key={n} on={niche === n} onClick={() => setNiche(n)}>{n}</Chip>)}
          <div className="ml-auto flex flex-wrap gap-2">
            <Button size="sm" onClick={() => setAdding((v) => !v)} aria-expanded={adding}>
              {adding ? <X className="size-4" /> : <Link2 className="size-4" />} {adding ? "Close" : "Add reel by link"}
            </Button>
            <Button size="sm" variant="primary" loading={busy} disabled={!!research} onClick={runResearch}>
              <Sparkles className="size-4" /> {research ? `Research ${research.status}` : "Run research now"}
            </Button>
          </div>
        </div>
        {adding && (
          <AddReel referenceGroups={referenceGroups} groups={groups} initial={niche ?? niches[0]} onDone={() => { setAdding(false); router.refresh(); }} />
        )}
      </div>

      <section className="space-y-4" aria-labelledby="to-review">
        <h2 id="to-review" className="text-[17px] font-semibold">To review{open.length ? <span className="ml-2 font-normal text-muted tabular">{open.length}</span> : null}</h2>
        {open.length === 0 ? (
          <p className="rounded-2xl border border-line bg-surface p-6 text-[15px] text-muted">
            Nothing to review. Research runs every Sunday at 00:30 on the accounts of your reference groups. Run it now, or add a reel you already know you want.
          </p>
        ) : (
          open.map((r) => <ReferenceCard key={r.id} r={r} groups={groups.filter((g) => g.niche === r.niche)} />)
        )}
      </section>

      {decided.length > 0 && <History decided={decided} jobs={jobs} groups={groups} />}
    </div>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} aria-pressed={on} className={`min-h-9 rounded-full border px-3.5 text-[13.5px] capitalize transition-colors ${on ? "border-accent bg-accent/15 text-ink" : "border-line text-muted hover:border-line-strong hover:text-ink"}`}>
      {children}
    </button>
  );
}

/** A reel Matteo already wants: Claude watches it and writes the brief; picked characters get it without a second review. */
function AddReel({ referenceGroups, groups, initial, onDone }: { referenceGroups: ReferenceGroupDTO[]; groups: GroupDTO[]; initial: string; onDone: () => void }) {
  const toast = useToast();
  const [url, setUrl] = useState("");
  const [niche, setNiche] = useState(initial);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const members = groups.filter((g) => g.niche === niche);
  useEffect(() => setPicked(new Set()), [niche]);
  async function add() {
    setBusy(true);
    try {
      await api("/api/references", { method: "POST", json: { url, niche, groupIds: [...picked] } });
      toast(picked.size
        ? `Added. Claude watches it within a few minutes, then makes it for ${picked.size} character${picked.size > 1 ? "s" : ""}.`
        : "Added. Claude watches it within a few minutes; it then waits here for your approval.");
      onDone();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-4 rounded-2xl border border-line bg-surface p-4 sm:p-5">
      <div className="flex flex-wrap items-end gap-3">
        <label className="block min-w-[240px] flex-1">
          <span className="mb-2 block text-[13px] text-muted">Reel link</span>
          <input className="field w-full" placeholder="https://www.instagram.com/reel/…" value={url} onChange={(e) => setUrl(e.target.value)} autoFocus />
        </label>
        <label className="block">
          <span className="mb-2 block text-[13px] text-muted">Reference group</span>
          <select className="field capitalize" value={niche} onChange={(e) => setNiche(e.target.value)}>
            {referenceGroups.map((r) => <option key={r.id} value={r.name}>{r.name}</option>)}
          </select>
        </label>
      </div>
      <div>
        <div className="mb-2 text-[13px] text-muted">Make it straight away for <span className="text-faint">(optional: none = review it first)</span></div>
        {members.length ? (
          <div className="flex flex-wrap gap-2">
            {members.map((g) => (
              <Chip key={g.id} on={picked.has(g.id)} onClick={() => setPicked((s) => { const n = new Set(s); if (!n.delete(g.id)) n.add(g.id); return n; })}>
                <span className="normal-case">{g.name}</span>{g.persona ? <span className="ml-1 text-faint">· {g.persona}</span> : null}
              </Chip>
            ))}
          </div>
        ) : (
          <p className="text-[13.5px] text-faint">No posting group is in this reference group yet.</p>
        )}
      </div>
      <Button variant="primary" loading={busy} disabled={!url.trim()} onClick={add}>
        <Plus className="size-4" /> {picked.size ? `Add and make for ${picked.size}` : "Add for review"}
      </Button>
    </div>
  );
}

function ReferenceCard({ r, groups }: { r: ReferenceDTO; groups: GroupDTO[] }) {
  const router = useRouter();
  const toast = useToast();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<"approve" | "reject" | null>(null);
  const personas = [...new Set(groups.map((g) => g.persona).filter((p): p is string => !!p))].sort();
  const all = groups.map((g) => g.id);
  const isAll = all.length > 0 && all.every((id) => picked.has(id));
  const setMany = (ids: string[], on: boolean) => setPicked((s) => { const n = new Set(s); ids.forEach((id) => (on ? n.add(id) : n.delete(id))); return n; });
  const personaIds = (p: string) => groups.filter((g) => g.persona === p).map((g) => g.id);

  async function decide(action: "approve" | "reject") {
    setBusy(action);
    try {
      const res = await api<{ made?: { groupId: string; slotAt: string }[] }>(`/api/references/${r.id}`, { method: "POST", json: { action, groupIds: [...picked] } });
      if (action === "approve") {
        const n = res.made?.length ?? 0;
        toast(n ? `Approved for ${n} character${n > 1 ? "s" : ""}. Generation is queued.` : "Approved, but no slot: the group must be in the Planner's posting plan (see Settings > Logs)", n ? "ok" : "error");
      }
      router.refresh();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }

  return (
    <article className="grid gap-4 rounded-2xl border border-line bg-surface p-4 sm:grid-cols-[220px_1fr] sm:p-5">
      <div className="overflow-hidden rounded-xl bg-elev">
        {r.clipUrl ? (
          <video src={r.clipUrl} poster={r.thumbUrl ?? undefined} controls playsInline preload="metadata" className="aspect-[9/16] w-full bg-black object-contain" />
        ) : (
          <div className="flex aspect-[9/16] w-full items-center justify-center p-4 text-center text-[13px] text-faint">
            {r.status === "new" ? "Claude is watching this reel…" : "No clip saved"}
          </div>
        )}
      </div>
      <div className="min-w-0 space-y-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted">
          <span className="rounded-full bg-elev2 px-2.5 py-0.5 capitalize text-ink">{r.niche}</span>
          {r.handle && <span>@{r.handle}</span>}
          <span className="tabular">{compact(r.views)} views</span>
          {r.multiple != null && <span className="tabular font-semibold text-ok">{r.multiple.toFixed(1)}× normal</span>}
          {r.score != null && <span className="tabular">score {Math.round(r.score)}</span>}
          <a href={r.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-accent">Original <ExternalLink className="size-3.5" /></a>
        </div>
        <p className="text-[15px] leading-relaxed text-ink">{r.summary || (r.status === "new" ? "Waiting for Claude's brief." : r.caption.slice(0, 300) || "No summary.")}</p>
        {r.brief && (
          <details className="rounded-xl border border-line bg-elev">
            <summary className="flex cursor-pointer items-center gap-2 px-3 py-2.5 text-[13.5px] text-muted"><ChevronDown className="size-4" /> Full brief</summary>
            <pre className="max-h-[420px] overflow-auto px-3 pb-3 font-sans text-[13px] leading-relaxed whitespace-pre-wrap text-ink/90">{r.brief}</pre>
          </details>
        )}
        {r.status === "new" && (
          <div className="space-y-2">
            {r.approvedFor.length > 0 && (
              <p className="text-[13.5px] text-muted">Made for {r.approvedFor.map((id) => groups.find((g) => g.id === id)?.name ?? "a removed group").join(", ")} as soon as Claude has watched it.</p>
            )}
            <Button size="sm" loading={busy === "reject"} disabled={!!busy} onClick={() => decide("reject")}><X className="size-4" /> Remove</Button>
          </div>
        )}
        {r.status === "pending" && (
          <div className="space-y-3 border-t border-line pt-3">
            <div className="text-[13px] text-muted">Approve for</div>
            {groups.length === 0 ? (
              <p className="text-[13.5px] text-faint">No posting group is in "{r.niche}". Add some in Reference groups.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                <Chip on={isAll} onClick={() => setMany(all, !isAll)}>All {r.niche}</Chip>
                {personas.map((p) => {
                  const ids = personaIds(p);
                  const on = ids.every((id) => picked.has(id));
                  return <Chip key={p} on={on} onClick={() => setMany(ids, !on)}>Only {p}</Chip>;
                })}
                {groups.map((g) => (
                  <Chip key={g.id} on={picked.has(g.id)} onClick={() => setMany([g.id], !picked.has(g.id))}>
                    <span className="normal-case">{g.name}</span>{g.persona ? <span className="ml-1 text-faint">· {g.persona}</span> : null}
                  </Chip>
                ))}
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" loading={busy === "approve"} disabled={!picked.size || !!busy} onClick={() => decide("approve")}>
                <Check className="size-4" /> Approve{picked.size ? ` for ${picked.size}` : ""}
              </Button>
              <Button loading={busy === "reject"} disabled={!!busy} onClick={() => decide("reject")}><X className="size-4" /> Reject</Button>
            </div>
          </div>
        )}
      </div>
    </article>
  );
}

/* ---------- history ---------- */

type Bucket = "approved" | "rejected" | "cancelled";
/** Approved but every one of its videos cancelled counts as cancelled. */
function bucketOf(r: ReferenceDTO, jobs: JobDTO[]): Bucket {
  if (r.status === "rejected") return "rejected";
  if (r.status === "cancelled") return "cancelled";
  const mine = jobs.filter((j) => j.referenceId === r.id && j.kind === "generate");
  return mine.length && mine.every((j) => j.status === "cancelled") ? "cancelled" : "approved";
}
const BUCKETS: { id: Bucket; label: string }[] = [
  { id: "approved", label: "Approved" },
  { id: "rejected", label: "Rejected" },
  { id: "cancelled", label: "Cancelled" },
];
// What a character's video is doing, in Matteo's words.
const VIDEO_STATE: Record<string, { label: string; cls: string }> = {
  queued: { label: "waiting", cls: "text-muted" },
  deferred: { label: "paused", cls: "text-warn" },
  running: { label: "making", cls: "text-accent" },
  done: { label: "scheduled", cls: "text-ok" },
  failed: { label: "failed", cls: "text-danger" },
  cancelled: { label: "cancelled", cls: "text-faint" },
};

function History({ decided, jobs, groups }: { decided: ReferenceDTO[]; jobs: JobDTO[]; groups: GroupDTO[] }) {
  const router = useRouter();
  const toast = useToast();
  const by = useMemo(() => {
    const m: Record<Bucket, ReferenceDTO[]> = { approved: [], rejected: [], cancelled: [] };
    for (const r of decided) m[bucketOf(r, jobs)].push(r);
    for (const k of Object.keys(m) as Bucket[]) m[k].sort((a, b) => (b.decidedAt ?? "").localeCompare(a.decidedAt ?? ""));
    return m;
  }, [decided, jobs]);
  const [tab, setTab] = useState<Bucket>(() => BUCKETS.find((b) => by[b.id].length)?.id ?? "approved");
  const [clearing, setClearing] = useState<string | null>(null);
  const list = by[tab];
  const name = (id: string | null) => groups.find((g) => g.id === id)?.name ?? null;

  async function clear(ids: string[], key: string) {
    setClearing(key);
    try {
      const r = await api<{ cleared: number }>("/api/references/clear", { method: "POST", json: { ids } });
      toast(`Cleared ${r.cleared}. Research still won't pick ${r.cleared > 1 ? "them" : "it"} again.`);
      router.refresh();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setClearing(null);
    }
  }
  async function reopen(id: string) {
    try {
      await api(`/api/references/${id}`, { method: "POST", json: { action: "reopen" } });
      router.refresh();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  return (
    <section className="rounded-2xl border border-line bg-surface" aria-labelledby="history">
      <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3 sm:px-5">
        <h2 id="history" className="mr-1 text-[15px] font-semibold">Last two weeks</h2>
        <div role="tablist" aria-label="Decided reels" className="flex rounded-full bg-elev p-[3px]">
          {BUCKETS.map((b) => (
            <button key={b.id} role="tab" aria-selected={tab === b.id} onClick={() => setTab(b.id)}
              className={`rounded-full px-3 py-1 text-[13px] font-medium transition-colors ${tab === b.id ? "bg-[#636366]/60 text-ink" : "text-muted hover:text-ink"}`}>
              {b.label} <span className="tabular text-faint">{by[b.id].length}</span>
            </button>
          ))}
        </div>
        {list.length > 0 && (
          <Button size="sm" variant="ghost" className="ml-auto" loading={clearing === "all"} onClick={() => clear(list.map((r) => r.id), "all")}>
            <Trash2 className="size-3.5" /> Clear all {BUCKETS.find((b) => b.id === tab)!.label.toLowerCase()}
          </Button>
        )}
      </div>
      {list.length === 0 ? (
        <p className="px-5 py-5 text-[14px] text-faint">Nothing {tab} in the last two weeks.</p>
      ) : (
        <ul className="divide-y divide-line">
          {list.map((r) => {
            const videos = jobs.filter((j) => j.referenceId === r.id && j.kind === "generate");
            return (
              <li key={r.id} className="flex items-start gap-3 px-4 py-3.5 sm:px-5">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <span className="truncate text-[14.5px]">{r.summary || (r.handle ? `@${r.handle}` : r.url)}</span>
                    <span className="text-[12.5px] capitalize text-faint">{r.niche}</span>
                  </div>
                  {tab === "approved" && videos.length > 0 && (
                    <ul className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px]">
                      {videos.map((j) => {
                        const st = VIDEO_STATE[j.status] ?? { label: j.status, cls: "text-muted" };
                        return (
                          <li key={j.id} className="text-muted">
                            {name(j.groupId) ?? "removed group"} <span className={st.cls}>{st.label}</span>
                            {j.status === "done" && j.slotAt && <span className="text-faint tabular" suppressHydrationWarning> · {formatWhen(j.slotAt)}</span>}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {tab === "approved" ? (
                    <Button size="sm" variant="ghost" onClick={() => reopen(r.id)}>Approve for more</Button>
                  ) : tab === "rejected" ? (
                    <Button size="sm" variant="ghost" onClick={() => reopen(r.id)}>Review again</Button>
                  ) : null}
                  <button aria-label="Clear" title="Clear" disabled={clearing === r.id} onClick={() => clear([r.id], r.id)}
                    className="flex size-9 items-center justify-center rounded-lg text-faint hover:bg-elev hover:text-ink disabled:opacity-45">
                    <X className="size-4" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/* ---------- pipeline ---------- */

const JOB_STYLE: Record<string, string> = {
  queued: "text-muted", deferred: "text-warn", running: "text-accent", done: "text-ok", failed: "text-danger", cancelled: "text-faint",
};
const KIND: Record<string, string> = { research: "Research", brief: "Watch & brief", generate: "Generate" };

function Pipeline({ jobs, groups }: { jobs: JobDTO[]; groups: GroupDTO[] }) {
  const router = useRouter();
  const toast = useToast();
  const name = (id: string | null) => (id ? groups.find((g) => g.id === id)?.name ?? "Deleted group" : "");
  const open = jobs.filter((j) => ["running", "queued", "deferred"].includes(j.status));
  const failed = jobs.filter((j) => j.status === "failed");
  const done = jobs.filter((j) => j.status === "done" || j.status === "cancelled").reverse();
  async function act(id: string, action: "retry" | "cancel") {
    try {
      await api(`/api/jobs/${id}`, { method: "POST", json: { action } });
      router.refresh();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }
  const row = (j: JobDTO) => (
    <div key={j.id} className="flex flex-wrap items-start gap-3 px-5 py-3.5 text-[14px]">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2">
          <span className="font-semibold">{KIND[j.kind] ?? j.kind}</span>
          {j.groupId && <span className="text-muted">· {name(j.groupId)}</span>}
          <span className={`text-[12.5px] font-medium capitalize ${JOB_STYLE[j.status] ?? ""}`}>{j.status}{j.attempts > 1 ? ` · try ${j.attempts}` : ""}</span>
        </div>
        {j.referenceLabel && <div className="mt-0.5 truncate text-[13px] text-muted">{j.referenceLabel}</div>}
        {/* Times are in the viewer's own locale and zone, so the server's render may differ: */}
        <div className="mt-0.5 text-[12.5px] text-faint tabular" suppressHydrationWarning>
          {j.slotAt && <>Posts {formatWhen(j.slotAt)} · </>}
          {j.status === "done" ? `Finished ${formatWhen(j.updatedAt)}` : `${j.status === "running" ? "Started" : "Due"} ${formatWhen(j.status === "running" ? j.updatedAt : j.dueAt)}`}
        </div>
        {j.note && <div className="mt-1 text-[13px] text-ink/85">{j.note}</div>}
        {j.error && <div className="mt-1 text-[13px] text-danger">{j.error}</div>}
      </div>
      <div className="flex gap-2">
        {j.postId && <Link href="/queue" className="text-[13px] text-accent">In Queue</Link>}
        {["failed", "cancelled", "deferred", "queued"].includes(j.status) && j.status !== "queued" && <Button size="sm" onClick={() => act(j.id, "retry")}><RotateCw className="size-3.5" /> Retry</Button>}
        {["queued", "deferred", "failed"].includes(j.status) && <Button size="sm" onClick={() => act(j.id, "cancel")}>Cancel</Button>}
      </div>
    </div>
  );
  async function clearFinished() {
    try {
      const r = await api<{ cleared: number }>("/api/jobs/clear", { method: "POST", json: {} });
      toast(`Cleared ${r.cleared} finished job${r.cleared === 1 ? "" : "s"}`);
      router.refresh();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }
  const section = (title: string, list: JobDTO[], empty: string, action?: React.ReactNode) => (
    <section className="rounded-2xl border border-line bg-surface">
      <div className="flex items-center gap-3 border-b border-line px-5 py-3">
        <h2 className="text-[15px] font-semibold">{title} <span className="font-normal text-faint tabular">{list.length}</span></h2>
        {action && list.length > 0 && <div className="ml-auto">{action}</div>}
      </div>
      {list.length ? <div className="divide-y divide-line">{list.map(row)}</div> : <p className="px-5 py-4 text-[14px] text-faint">{empty}</p>}
    </section>
  );
  return (
    <div className="space-y-5">
      <p className="text-[13.5px] text-muted">
        Claude Code on the server checks for due work every 5 minutes and does one job at a time. Sunday makes Monday and Tuesday's videos, Tuesday makes
        Wednesday and Thursday's, Wednesday makes Friday and Saturday's, Thursday makes Sunday's.
      </p>
      {failed.length > 0 && section("Needs a look", failed, "")}
      {section("Up next", open, "Nothing queued.")}
      {section("Finished in the last two weeks", done, "Nothing yet.", <Button size="sm" variant="ghost" onClick={clearFinished}><Trash2 className="size-3.5" /> Clear finished</Button>)}
    </div>
  );
}

/* ---------- characters ---------- */

function Characters({ groups, referenceGroups }: { groups: GroupDTO[]; referenceGroups: ReferenceGroupDTO[] }) {
  return (
    <div className="space-y-4">
      <p className="text-[13.5px] text-muted">
        A posting group in a reference group remakes that group's reels. Persona lets you approve a reel only for some characters (for example young, old).
        "Character" tells Claude who appears in this group's videos: the Higgsfield Soul ID or element name, and a short description.
      </p>
      {groups.map((g) => <CharacterRow key={g.id} g={g} referenceGroups={referenceGroups} />)}
    </div>
  );
}

function CharacterRow({ g, referenceGroups }: { g: GroupDTO; referenceGroups: ReferenceGroupDTO[] }) {
  const router = useRouter();
  const toast = useToast();
  const [niche, setNiche] = useState(g.niche ?? "");
  const [persona, setPersona] = useState(g.persona ?? "");
  const [character, setCharacter] = useState(g.character);
  const [busy, setBusy] = useState(false);
  const dirty = niche !== (g.niche ?? "") || persona !== (g.persona ?? "") || character !== g.character;
  async function save() {
    setBusy(true);
    try {
      await api(`/api/groups/${g.id}`, { method: "PATCH", json: { niche, persona, character } });
      toast(`Saved ${g.name}`);
      router.refresh();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="grid gap-3 rounded-2xl border border-line bg-surface p-4 sm:grid-cols-2 lg:grid-cols-[170px_150px_120px_1fr_auto] lg:items-start">
      <div className="pt-2 text-[15px] font-semibold sm:col-span-2 lg:col-span-1">{g.name}</div>
      <select className="field capitalize" value={niche} onChange={(e) => setNiche(e.target.value)} aria-label={`Reference group of ${g.name}`}>
        <option value="">No reference group</option>
        {referenceGroups.map((r) => <option key={r.id} value={r.name}>{r.name}</option>)}
      </select>
      <input className="field" placeholder="Persona" value={persona} onChange={(e) => setPersona(e.target.value)} aria-label={`Persona of ${g.name}`} />
      <textarea className="field min-h-[44px] sm:col-span-2 lg:col-span-1" rows={2} placeholder="Character: Soul ID / element, and a short description" value={character} onChange={(e) => setCharacter(e.target.value)} aria-label={`Character of ${g.name}`} />
      <Button variant="primary" loading={busy} disabled={!dirty} onClick={save}>Save</Button>
    </div>
  );
}

/* ---------- reference groups ---------- */

function ReferenceGroups({ referenceGroups, groups }: { referenceGroups: ReferenceGroupDTO[]; groups: GroupDTO[] }) {
  const router = useRouter();
  const toast = useToast();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  async function create() {
    setBusy(true);
    try {
      await api("/api/reference-groups", { method: "POST", json: { name } });
      setName("");
      router.refresh();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-4">
      <p className="text-[13.5px] text-muted">
        One reference group per niche. Research watches its accounts every Sunday and finds the reels that beat each account's normal views.
        The posting groups you tick remake them: approve a reel for all of them or for one persona.
      </p>
      {referenceGroups.map((r) => <ReferenceGroupCard key={r.id} r={r} groups={groups} />)}
      <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-dashed border-line-strong p-4">
        <label className="block min-w-[220px] flex-1">
          <span className="mb-2 block text-[13px] text-muted">New reference group</span>
          <input className="field w-full" placeholder="e.g. nutrition, cartoon, drama" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && name.trim() && create()} />
        </label>
        <Button variant="primary" loading={busy} disabled={!name.trim()} onClick={create}><Plus className="size-4" /> Create</Button>
      </div>
    </div>
  );
}

function ReferenceGroupCard({ r, groups }: { r: ReferenceGroupDTO; groups: GroupDTO[] }) {
  const router = useRouter();
  const toast = useToast();
  const [name, setName] = useState(r.name);
  const [handles, setHandles] = useState(r.handles);
  const [adding, setAdding] = useState("");
  const [members, setMembers] = useState<Set<string>>(new Set(groups.filter((g) => g.niche === r.name).map((g) => g.id)));
  const [busy, setBusy] = useState(false);
  useEffect(() => { setName(r.name); setHandles(r.handles); setMembers(new Set(groups.filter((g) => g.niche === r.name).map((g) => g.id))); }, [r, groups]);
  const before = new Set(groups.filter((g) => g.niche === r.name).map((g) => g.id));
  const dirty = name !== r.name || handles.join() !== r.handles.join() || members.size !== before.size || [...members].some((id) => !before.has(id));

  // Accepts @names, profile links, or several at once; the server checks them again.
  function add() {
    const found = adding.split(/[\s,;]+/).filter(Boolean).map((x) => (x.match(/instagram\.com\/([A-Za-z0-9._]+)/i)?.[1] ?? x).replace(/^@/, "").replace(/\/+$/, "").toLowerCase());
    const ok = found.filter((h) => /^[a-z0-9._]{1,30}$/.test(h));
    if (ok.length < found.length) toast(`Skipped: ${found.filter((h) => !ok.includes(h)).join(", ")}`, "error");
    setHandles((hs) => [...hs, ...ok.filter((h) => !hs.includes(h))]);
    setAdding("");
  }
  async function save() {
    setBusy(true);
    try {
      await api(`/api/reference-groups/${r.id}`, { method: "PATCH", json: { name, handles, groupIds: [...members] } });
      toast(`Saved ${name}`);
      router.refresh();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    if (!confirm(`Delete the reference group "${r.name}"? Its posting groups leave it; reels already found stay.`)) return;
    try {
      await api(`/api/reference-groups/${r.id}`, { method: "DELETE" });
      router.refresh();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }
  return (
    <details className="group/rg rounded-2xl border border-line bg-surface" open={!r.handles.length}>
      <summary className="flex cursor-pointer list-none items-center gap-3 px-5 py-4">
        <ChevronDown className="size-4 shrink-0 text-muted transition-transform group-open/rg:rotate-180" />
        <span className="text-[16px] font-semibold capitalize">{r.name}</span>
        <span className="text-[13px] text-muted">{r.handles.length} account{r.handles.length === 1 ? "" : "s"} · {before.size} posting group{before.size === 1 ? "" : "s"}</span>
      </summary>
      <div className="space-y-5 border-t border-line px-5 py-4">
        <label className="block max-w-[320px]">
          <span className="mb-2 block text-[13px] text-muted">Name</span>
          <input className="field w-full" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <div>
          <div className="mb-2 text-[13px] text-muted">Accounts to watch</div>
          <div className="flex flex-wrap gap-2">
            {handles.map((h) => (
              <span key={h} className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-line bg-elev pl-3.5 pr-1.5 text-[13.5px]">
                <a href={`https://www.instagram.com/${h}/`} target="_blank" rel="noreferrer" className="hover:text-accent">@{h}</a>
                <button aria-label={`Remove @${h}`} onClick={() => setHandles((hs) => hs.filter((x) => x !== h))} className="flex size-6 items-center justify-center rounded-full text-muted hover:bg-elev2 hover:text-ink"><X className="size-3.5" /></button>
              </span>
            ))}
            {!handles.length && <span className="text-[13.5px] text-faint">None yet.</span>}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <input className="field min-w-[240px] flex-1" placeholder="@account or profile link (several at once is fine)" value={adding} onChange={(e) => setAdding(e.target.value)} onKeyDown={(e) => e.key === "Enter" && adding.trim() && add()} />
            <Button disabled={!adding.trim()} onClick={add}><Plus className="size-4" /> Add</Button>
          </div>
        </div>
        <div>
          <div className="mb-2 text-[13px] text-muted">Posting groups that remake these reels</div>
          <div className="flex flex-wrap gap-2">
            {groups.map((g) => {
              const elsewhere = g.niche && g.niche !== r.name ? g.niche : null;
              return (
                <Chip key={g.id} on={members.has(g.id)} onClick={() => setMembers((m) => { const n = new Set(m); if (!n.delete(g.id)) n.add(g.id); return n; })}>
                  <span className="normal-case">{g.name}</span>{elsewhere && !members.has(g.id) ? <span className="ml-1 text-faint normal-case">· in {elsewhere}</span> : null}
                </Chip>
              );
            })}
          </div>
          <p className="mt-2 text-[12.5px] text-faint">A posting group belongs to one reference group: ticking it here moves it.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" loading={busy} disabled={!dirty || !name.trim()} onClick={save}>Save</Button>
          <Button variant="danger" onClick={remove}><Trash2 className="size-4" /> Delete</Button>
        </div>
      </div>
    </details>
  );
}
