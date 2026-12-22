"use client";

import { AUTO_ACCOUNTS_PER_RUN } from "@/lib/pipeline";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { Check, ChevronDown, EyeOff, ExternalLink, Link2, Play, Plus, RotateCw, Sparkles, Trash2, X } from "lucide-react";
import type { FolderDTO, GroupDTO } from "@/lib/types";
import type { CharacterPlanDTO, FindDTO, JobDTO, ReferenceDTO, ReferenceGroupDTO, ResearchRunDTO } from "@/lib/queries";
import { api, Button, formatWhen, Modal, PageHeader, useToast } from "./ui";
import { refId } from "@/lib/ids";
import type { OutputDTO, WeekDTO, WeekPlanDTO } from "@/lib/week";
import { Outputs, WeekGrid, WeekPicker } from "./ResearchWeek";
import type { NicheQueueDTO } from "@/lib/reelQueue";
import { ReelQueue } from "./ReelQueue";

type Tab = "review" | "output" | "plan" | "pipeline" | "references" | "mix" | "characters";
type PlanDTO = { characters: CharacterPlanDTO[]; makeVideos: boolean; autopilot: boolean };
type Props = {
  tab: Tab; references: ReferenceDTO[]; jobs: JobDTO[]; groups: GroupDTO[]; referenceGroups: ReferenceGroupDTO[]; runs: ResearchRunDTO[]; plan: PlanDTO; folders: FolderDTO[];
  weeks: WeekDTO[]; weekPlan: WeekPlanDTO; outputs: OutputDTO[]; queues: NicheQueueDTO[];
};
/** Is this posting group in that reference group (share above 0)? */
const inRg = (g: GroupDTO, rg: string) => g.mix.some((m) => m.rg === rg);

const compact = (n: number | null) => (n == null ? "–" : Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n));

export function ResearchClient({ tab, references: all, jobs, groups, referenceGroups, runs, plan, folders, weeks, weekPlan, outputs, queues }: Props) {
  // Reels to review are the ones research found in the chosen week; the rest show whatever week it is.
  const wk = weekPlan.week;
  const references = all.filter((r) => !["new", "pending"].includes(r.status) || (r.createdAt >= wk.start && r.createdAt < wk.end));
  const router = useRouter();
  // Running work changes on its own: refresh every 30 s while anything is open.
  const live = jobs.some((j) => ["queued", "running", "deferred"].includes(j.status)) || references.some((r) => r.status === "new");
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => router.refresh(), 30_000);
    return () => clearInterval(t);
  }, [live, router]);

  const tabs: { id: Tab; label: string }[] = [
    { id: "review", label: `Reference review${references.filter((r) => r.status === "pending").length ? ` · ${references.filter((r) => r.status === "pending").length}` : ""}` },
    { id: "output", label: `Output approval${outputs.length ? ` · ${outputs.length}` : ""}` },
    { id: "plan", label: "Plan" },
    { id: "pipeline", label: "Pipeline" },
    { id: "references", label: "Reference groups" },
    { id: "mix", label: "Mix" },
    { id: "characters", label: "Characters" },
  ];
  return (
    <div className="mx-auto max-w-[1120px] px-4 pt-6 pb-16 sm:px-6 md:pt-12">
      <PageHeader
        title="Research"
        sub="Claude researches each reference group's accounts and lists the reels worth remaking. Pick them for the pending queue, keep them for later, or discard them."
        actions={
          <div className="no-scrollbar flex max-w-full overflow-x-auto rounded-full bg-elev p-[3px]">
            {tabs.map((t) => (
              <Link key={t.id} href={`/research?tab=${t.id}`} className={`relative shrink-0 rounded-full px-4 py-1.5 text-[13px] font-medium transition-colors ${tab === t.id ? "text-ink" : "text-muted hover:text-ink"}`}>
                {tab === t.id && <motion.span layoutId="research-tab" className="absolute inset-0 rounded-full bg-[#636366]/60 shadow-[0_2px_8px_rgba(0,0,0,0.4)]" transition={{ type: "spring", stiffness: 500, damping: 40 }} />}
                <span className="relative">{t.label}</span>
              </Link>
            ))}
          </div>
        }
      />
      {(tab === "review" || tab === "plan") && <WeekPicker weeks={weeks} week={wk.id} tab={tab} />}
      {tab === "review" && <Review references={references} jobs={jobs} groups={groups} referenceGroups={referenceGroups} runs={runs} queues={queues} week={wk} autopilot={plan.autopilot} />}
      {tab === "output" && <Outputs outputs={outputs} />}
      {tab === "pipeline" && <Pipeline jobs={jobs} groups={groups} />}
      {tab === "references" && <ReferenceGroups referenceGroups={referenceGroups} groups={groups} />}
      {tab === "characters" && <Characters groups={groups} referenceGroups={referenceGroups} />}
      {tab === "mix" && <Mix groups={groups} referenceGroups={referenceGroups} folders={folders} />}
      {tab === "plan" && <><WeekGrid plan={weekPlan} /><Plan plan={plan} groups={groups} /></>}
    </div>
  );
}

/* ---------- review ---------- */

function Review({ references, jobs, groups, referenceGroups, runs, queues, week, autopilot }: Omit<Props, "tab" | "plan" | "folders" | "weeks" | "weekPlan" | "outputs"> & { week: WeekDTO; autopilot: boolean }) {
  const router = useRouter();
  const niches = useMemo(() => referenceGroups.map((r) => r.name), [referenceGroups]);
  const [niche, setNiche] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const decided = references.filter((r) => (!niche || r.niche === niche) && ["approved", "rejected", "cancelled"].includes(r.status));

  if (!niches.length) {
    return (
      <div className="rounded-2xl border border-line bg-surface p-6 text-[15px] text-muted">
        No reference group yet. Open <Link href="/research?tab=references" className="text-accent">Reference groups</Link>, create one per niche
        (for example nutrition, cartoon, drama), add the viral accounts to watch, and pick the posting groups that remake them.
      </div>
    );
  }

  return (
    <div className="space-y-10">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <Chip on={niche === null} onClick={() => setNiche(null)}>All</Chip>
          {niches.map((n) => <Chip key={n} on={niche === n} onClick={() => setNiche(n)}>{n}</Chip>)}
          <Button size="sm" className="ml-auto" onClick={() => setAdding((v) => !v)} aria-expanded={adding}>
            {adding ? <X className="size-4" /> : <Link2 className="size-4" />} {adding ? "Close" : "Check or add a reel"}
          </Button>
        </div>
        {adding && (
          <CheckReel referenceGroups={referenceGroups} initial={niche ?? niches[0]} onDone={() => router.refresh()} />
        )}
      </div>

      {referenceGroups.filter((rg) => !niche || rg.name === niche).map((rg) => (
        <GroupResearch key={rg.id} rg={rg} groups={groups.filter((g) => inRg(g, rg.name))}
          references={references.filter((r) => r.niche === rg.name)} runs={runs.filter((r) => r.group === rg.name)}
          queue={queues.find((q) => q.niche === rg.name)} week={week} autopilot={autopilot} />
      ))}

      {decided.length > 0 && <History decided={decided} jobs={jobs} groups={groups} />}
    </div>
  );
}

const ago = (iso: string | null) => {
  if (!iso) return null;
  const d = Math.round((Date.now() - Date.parse(iso)) / 86400_000);
  return d <= 0 ? "today" : d === 1 ? "yesterday" : `${d} days ago`;
};

/** One reference group: its research (button, last run, finds) and its reels: to review, saved for later, pending queue. */
function GroupResearch({ rg, groups, references, runs, queue, week, autopilot }: { rg: ReferenceGroupDTO; groups: GroupDTO[]; references: ReferenceDTO[]; runs: ResearchRunDTO[]; queue?: NicheQueueDTO; week: WeekDTO; autopilot: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [count, setCount] = useState(Math.min(20, rg.handles.length || 20));
  const [reels, setReels] = useState(10);
  const [busy, setBusy] = useState(false);
  const [showFinds, setShowFinds] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const open = runs.find((r) => ["queued", "running", "deferred"].includes(r.status));
  const last = runs.find((r) => r.status === "done" || r.status === "failed");
  const byViews = rg.rankBy === "views";
  const sortRefs = (a: ReferenceDTO, b: ReferenceDTO) => (byViews ? (b.views ?? 0) - (a.views ?? 0) : (b.multiple ?? 0) - (a.multiple ?? 0));
  const toReview = references.filter((r) => r.status === "pending" || r.status === "new").sort(sortRefs);
  const later = references.filter((r) => r.status === "later").sort(sortRefs);
  const canRun = rg.handles.length > 0 && groups.length > 0;

  async function run() {
    setBusy(true);
    try {
      await api("/api/jobs", { method: "POST", json: { referenceGroupId: rg.id, accounts: count, reels } });
      toast(`Research queued for ${rg.name}: ${count} accounts, ${reels} reels to find. Claude starts within 5 minutes.`);
      router.refresh();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }
  async function setRank(rankBy: string) {
    try {
      await api(`/api/reference-groups/${rg.id}`, { method: "PATCH", json: { rankBy } });
      router.refresh();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  return (
    // One box per reference group: its research on top, its reels (to review, later, pending queue) inside it.
    <section className="overflow-hidden rounded-2xl border border-line bg-surface" aria-labelledby={`rg-${rg.id}`}>
      <div className="p-4 sm:p-5">
        <div className="flex flex-wrap items-start gap-x-6 gap-y-4">
          <div className="min-w-0 flex-1 space-y-1.5">
            <button onClick={() => setCollapsed((v) => !v)} aria-expanded={!collapsed} className="flex items-center gap-2 text-left">
              <ChevronDown className={`size-5 text-muted transition-transform ${collapsed ? "-rotate-90" : ""}`} />
              <h2 id={`rg-${rg.id}`} className="text-[20px] font-semibold capitalize">{rg.name}</h2>
              {toReview.length > 0 && <span className="rounded-full bg-accent/15 px-2 py-0.5 text-[12.5px] font-medium text-accent tabular">{toReview.length} to review</span>}
            </button>
            <p className="text-[13.5px] text-muted">
              {rg.handles.length} account{rg.handles.length === 1 ? "" : "s"} watched
              {" → "}{groups.length ? groups.map((g) => g.name).join(", ") : <span className="text-warn">no posting group yet</span>}
            </p>
            <label className="inline-flex flex-wrap items-center gap-2 text-[13.5px] whitespace-nowrap text-muted">
              Picks the
              <select className="field h-8 py-0 text-[13.5px]" value={rg.rankBy} onChange={(e) => setRank(e.target.value)}>
                <option value="views">most viewed reels</option>
                <option value="outlier">reels most above their account's normal</option>
              </select>
            </label>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <label className="block">
              <span className="mb-1.5 block text-[12.5px] text-muted">Accounts this run</span>
              <input type="number" min={1} max={Math.min(40, rg.handles.length || 40)} value={count} onChange={(e) => setCount(Math.max(1, Math.min(40, Number(e.target.value) || 1)))}
                className="field h-10 w-24 tabular" aria-label={`Accounts to research in ${rg.name}`} />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-[12.5px] text-muted">Reels to find</span>
              <input type="number" min={1} max={50} value={reels} onChange={(e) => setReels(Math.max(1, Math.min(50, Number(e.target.value) || 1)))}
                className="field h-10 w-24 tabular" aria-label={`Reels to bring back for ${rg.name}`} />
            </label>
            <Button variant="primary" loading={busy} disabled={!canRun || !!open} onClick={run}>
              <Sparkles className="size-4" /> {open ? `Research ${open.status === "running" ? "running" : "queued"}` : `Run research for ${rg.name}`}
            </Button>
          </div>
        </div>
        <dl className="mt-4 grid gap-x-6 gap-y-1.5 border-t border-line pt-4 text-[13.5px] sm:grid-cols-[auto_1fr]" suppressHydrationWarning>
          {open && (
            <>
              <dt className="text-faint">Now</dt>
              <dd className="text-accent">{open.accounts} accounts{open.pick ? `, ${open.pick} reels to find` : ""}, {open.status === "running" ? "researching" : "queued, Claude starts within 5 minutes"}{open.note ? ` · ${open.note}` : ""}</dd>
            </>
          )}
          <dt className="text-faint">Last run</dt>
          <dd>
            {last ? (
              <span className={last.status === "failed" ? "text-danger" : "text-ink"}>
                {last.status === "failed" ? `failed ${ago(last.updatedAt)}: ${last.error?.slice(0, 140) ?? ""}` : `${ago(last.updatedAt)}: ${last.accounts} accounts, ${last.finds?.length ?? 0} reels read`}
                {last.finds?.length ? <button className="ml-2 text-accent hover:underline" onClick={() => setShowFinds((v) => !v)}>{showFinds ? "Hide" : "See"} every reel</button> : null}
              </span>
            ) : (
              <span className="text-muted">never</span>
            )}
          </dd>
          <dt className="text-faint">Coverage</dt>
          <dd className="text-muted">{rg.researched} of {rg.handles.length} accounts researched so far; each run takes the ones researched longest ago</dd>
          <dt className="text-faint">Automatic</dt>
          <dd className="text-muted">{autopilot ? "in the evening, on days this group has posts to make and its good reels are running low" : "every Sunday from 00:30 (Italy)"}, {Math.min(AUTO_ACCOUNTS_PER_RUN, rg.handles.length)} accounts a run</dd>
        </dl>
        {!canRun && (
          <p className="mt-3 text-[13.5px] text-warn">
            {rg.handles.length
              ? <>Give some characters a share of {rg.name} on the <Link href="/research?tab=mix" className="underline">Mix</Link> tab first.</>
              : <>Add the accounts to watch in <Link href="/research?tab=references" className="underline">Reference groups</Link> first.</>}
          </p>
        )}
        {showFinds && last?.finds && <FindsTable finds={last.finds} />}
      </div>

      {!collapsed && (canRun || toReview.length || later.length || queue?.cards.length) ? (
        <div className="space-y-6 border-t border-line bg-bg/40 p-4 sm:p-5">
          <Pile title="To review" hint={autopilot ? "Nothing here needs you: on autopilot, new finds go straight into the pending queue." : "New from research, not picked yet. Put each one in the queue, keep it for later, or discard it."} refs={toReview} groups={groups} empty={canRun && !autopilot ? `Nothing new. Run research for ${rg.name}, or add a reel by link.` : undefined} />
          {later.length > 0 && <Pile title="Saved for later" hint="Not in the queue. Put one in to use it, or discard it." refs={later} groups={groups} />}
          {queue && queue.cards.length > 0 && <ReelQueue queue={queue} weekLabel={week.label} currentWeek={week.tag === "Current week"} autopilot={autopilot} />}
        </div>
      ) : null}
    </section>
  );
}

function FindsTable({ finds }: { finds: FindDTO[] }) {
  const rows = [...finds].sort((a, b) => b.views - a.views).slice(0, 300);
  return (
    <div className="mt-4 max-h-[420px] overflow-auto rounded-xl border border-line">
      <table className="w-full text-left text-[13px]">
        <thead className="sticky top-0 bg-elev text-muted">
          <tr><th className="px-3 py-2 font-medium">Views</th><th className="px-3 py-2 font-medium">Account</th><th className="px-3 py-2 font-medium">Posted</th><th className="px-3 py-2 font-medium">Likes</th><th className="px-3 py-2" /></tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((f) => (
            <tr key={f.code}>
              <td className="px-3 py-1.5 tabular">{compact(f.views)}</td>
              <td className="px-3 py-1.5">@{f.handle}</td>
              <td className="px-3 py-1.5 text-muted" suppressHydrationWarning>{ago(f.postedAt) ?? "–"}</td>
              <td className="px-3 py-1.5 tabular text-muted">{compact(f.likes)}</td>
              <td className="px-3 py-1.5 text-right"><a href={`https://www.instagram.com/reel/${f.code}/`} target="_blank" rel="noreferrer" className="text-accent">Open</a></td>
            </tr>
          ))}
        </tbody>
      </table>
      {finds.length > rows.length && <p className="px-3 py-2 text-[12.5px] text-faint">Showing the {rows.length} most viewed of {finds.length}.</p>}
    </div>
  );
}

function Pile({ title, hint, refs, groups, empty }: { title: string; hint: string; refs: ReferenceDTO[]; groups: GroupDTO[]; empty?: string }) {
  if (!refs.length && !empty) return null;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h3 className="text-[16px] font-semibold">{title} <span className="font-normal text-muted tabular">{refs.length}</span></h3>
        <span className="text-[13px] text-faint">{hint}</span>
      </div>
      {!refs.length ? (
        <p className="rounded-2xl border border-line bg-surface p-5 text-[14px] text-muted">{empty}</p>
            ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6">{refs.map((r) => <ReferenceCard key={r.id} r={r} groups={groups} />)}</div>
      )}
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

type Lookup = {
  shortcode: string;
  reference: { id: string; num: number; niche: string; status: string; source: string; views: number | null; handle: string | null; createdAt: string; decidedAt: string | null; hidden: boolean; videos: number; made: number } | null;
  seen: { group: string | null; at: string; handle: string | null; views: number | null } | null;
};
const WHERE: Record<string, string> = {
  pending: "waiting in To review", new: "waiting in To review", selected: "in the Pending queue", later: "Saved for later",
  approved: "approved and being made", rejected: "discarded", cancelled: "cancelled",
};

/**
 * One box for manual work: paste a reel link, see whether the hub already has it (and where), or whether
 * research read it without picking it; add it only when it's new. So nothing gets done twice.
 */
function CheckReel({ referenceGroups, initial, onDone }: { referenceGroups: ReferenceGroupDTO[]; initial: string; onDone: () => void }) {
  const toast = useToast();
  const [url, setUrl] = useState("");
  const [res, setRes] = useState<Lookup | null>(null);
  const [niche, setNiche] = useState(initial);
  const [busy, setBusy] = useState<string | null>(null);
  async function check() {
    setBusy("check");
    setRes(null);
    try {
      setRes(await api<Lookup>(`/api/references/lookup?url=${encodeURIComponent(url.trim())}`));
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }
  async function add(place: "review" | "week" | "later") {
    setBusy(place);
    try {
      await api("/api/references", { method: "POST", json: { url: url.trim(), niche, place } });
      toast(place === "week" ? "Added to the Pending queue" : place === "later" ? "Saved for later" : "Added to To review");
      setUrl("");
      setRes(null);
      onDone();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }
  const r = res?.reference;
  return (
    <div className="space-y-4 rounded-2xl border border-line bg-surface p-4 sm:p-5">
      <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); if (url.trim()) check(); }}>
        <label className="block min-w-[260px] flex-1">
          <span className="mb-2 block text-[13px] text-muted">Reel link</span>
          <input className="field w-full" placeholder="https://www.instagram.com/reel/…" value={url} onChange={(e) => { setUrl(e.target.value); setRes(null); }} autoFocus />
        </label>
        <Button type="submit" variant="primary" loading={busy === "check"} disabled={!url.trim()}>Check</Button>
      </form>

      {res && r && (
        <div className="rounded-xl border border-line bg-elev p-4 text-[14px]" suppressHydrationWarning>
          <div className="flex items-center gap-2 font-semibold"><Check className="size-4 text-ok" /> Already in the hub. Nothing to add.</div>
          <p className="mt-1.5 text-muted">
            <span className="font-semibold text-ink tabular">{refId(r.num)}</span> · <span className="capitalize text-ink">{r.niche}</span> · {WHERE[r.status] ?? r.status}
            {r.status === "approved" && r.videos ? ` (${r.made} of ${r.videos} videos made)` : ""}
            {" · "}{r.source === "scout" ? "found by research" : "added by hand"} {ago(r.createdAt)}
            {r.decidedAt && r.status !== "pending" ? `, decided ${ago(r.decidedAt)}` : ""}
            {r.views ? ` · ${compact(r.views)} views` : ""}
            {r.hidden ? " · cleared from the page" : ""}
          </p>
        </div>
      )}

      {res && !r && (
        <div className="space-y-3 rounded-xl border border-line bg-elev p-4 text-[14px]" suppressHydrationWarning>
          <p className="font-semibold">{res.seen ? "Research read this reel but didn't pick it." : "Not in the hub yet."}</p>
          {res.seen && (
            <p className="text-muted">
              Seen in <span className="capitalize text-ink">{res.seen.group ?? "a research run"}</span> {ago(res.seen.at)}
              {res.seen.handle ? ` from @${res.seen.handle}` : ""}{res.seen.views ? ` with ${compact(res.seen.views)} views` : ""}.
            </p>
          )}
          <div className="flex flex-wrap items-end gap-2">
            <label className="block">
              <span className="mb-1.5 block text-[12.5px] text-muted">Reference group</span>
              <select className="field h-9 py-0 capitalize" value={niche} onChange={(e) => setNiche(e.target.value)}>
                {referenceGroups.map((g) => <option key={g.id} value={g.name}>{g.name}</option>)}
              </select>
            </label>
            <Button size="sm" variant="primary" loading={busy === "week"} disabled={!!busy} onClick={() => add("week")}><Check className="size-4" /> Add to Pending queue</Button>
            <Button size="sm" loading={busy === "later"} disabled={!!busy} onClick={() => add("later")}>Save for later</Button>
            <Button size="sm" variant="ghost" loading={busy === "review"} disabled={!!busy} onClick={() => add("review")}>Add to To review</Button>
          </div>
        </div>
      )}
    </div>
  );
}

function ReferenceCard({ r, groups }: { r: ReferenceDTO; groups: GroupDTO[] }) {
  const router = useRouter();
  const toast = useToast();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [watching, setWatching] = useState(false);
  const [openText, setOpenText] = useState(false);
  const code = r.url.match(/\/(?:reel|reels|p)\/([\w-]+)/)?.[1];
  const personas = [...new Set(groups.map((g) => g.persona).filter((p): p is string => !!p))].sort();
  const all = groups.map((g) => g.id);
  const isAll = all.length > 0 && all.every((id) => picked.has(id));
  const setMany = (ids: string[], on: boolean) => setPicked((s) => { const n = new Set(s); ids.forEach((id) => (on ? n.add(id) : n.delete(id))); return n; });
  const personaIds = (p: string) => groups.filter((g) => g.persona === p).map((g) => g.id);

  async function decide(action: "approve" | "reject" | "week" | "later") {
    setBusy(action);
    try {
      const res = await api<{ made?: { groupId: string; slotAt: string }[] }>(`/api/references/${r.id}`, { method: "POST", json: { action, groupIds: [...picked] } });
      if (action === "approve") {
        const n = res.made?.length ?? 0;
        toast(n ? `Making it now for ${n} character${n > 1 ? "s" : ""}.` : "No slot: the group must be in the Planner's posting plan (see Settings > Logs)", n ? "ok" : "error");
      }
      router.refresh();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }

  return (
    // Compact card: 2 to 6 a row. The caption shows two lines; tap it for the rest.
    <article className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-line bg-surface">
      {r.clipUrl ? (
        <video src={r.clipUrl} poster={r.thumbUrl ?? undefined} controls playsInline preload="metadata" className="aspect-[4/5] w-full bg-black object-contain" />
      ) : (
        <button onClick={() => setWatching(true)} className="group/w relative flex aspect-[16/10] w-full items-center justify-center bg-elev text-muted transition-colors hover:bg-elev2 hover:text-ink" aria-label={`Watch reel ${refId(r.num)}`}>
          <span className="flex size-10 items-center justify-center rounded-full bg-elev2 transition-colors group-hover/w:bg-accent group-hover/w:text-white"><Play className="ml-0.5 size-4" /></span>
          <span className="absolute top-2 left-2 rounded-md bg-bg/70 px-1.5 py-0.5 text-[12px] font-semibold text-ink tabular">{refId(r.num)}</span>
        </button>
      )}
      <div className="flex flex-1 flex-col gap-2 p-3">
        <div>
          <div className="flex flex-wrap items-baseline gap-x-1.5">
            {r.clipUrl && <span className="text-[12px] font-semibold text-faint tabular">{refId(r.num)}</span>}
            <span className="text-[18px] leading-none font-semibold tabular">{compact(r.views)}</span>
            <span className="text-[12px] text-muted">views</span>
          </div>
          {r.multiple != null && <div className="mt-1 text-[12px] font-medium text-ok tabular">{r.multiple.toFixed(1)}× its normal</div>}
          <div className="mt-1 flex min-w-0 items-center gap-1.5 text-[12px] text-muted">
            {r.handle && <span className="truncate">@{r.handle}</span>}
            {r.postedAt && <span className="shrink-0" suppressHydrationWarning>· {ago(r.postedAt)}</span>}
            <a href={r.url} target="_blank" rel="noreferrer" className="ml-auto shrink-0 text-accent" aria-label="Open on Instagram"><ExternalLink className="size-3.5" /></a>
          </div>
        </div>
        {(() => {
          const text = r.summary || (r.status === "new" ? "Waiting for Claude's brief." : r.caption || "No caption.");
          return (
            <button onClick={() => setOpenText((v) => !v)} aria-expanded={openText} className={`text-left text-[12.5px] leading-snug text-ink/85 hover:text-ink ${openText ? "whitespace-pre-wrap" : "line-clamp-2"}`}>
              {text}
            </button>
          );
        })()}
        {r.brief && (
          <details className="rounded-lg border border-line bg-elev">
            <summary className="flex cursor-pointer items-center gap-1.5 px-2.5 py-1.5 text-[12px] text-muted"><ChevronDown className="size-3.5" /> Brief</summary>
            <pre className="max-h-[300px] overflow-auto px-2.5 pb-2.5 font-sans text-[12px] leading-relaxed whitespace-pre-wrap text-ink/90">{r.brief}</pre>
          </details>
        )}
        {r.status === "new" ? (
          <div className="mt-auto space-y-2">
            {r.approvedFor.length > 0 && (
              <p className="text-[12px] text-muted">Made for {r.approvedFor.map((id) => groups.find((g) => g.id === id)?.name ?? "a removed group").join(", ")} once Claude has watched it.</p>
            )}
            <Button size="sm" loading={busy === "reject"} disabled={!!busy} onClick={() => decide("reject")}><X className="size-4" /> Remove</Button>
          </div>
        ) : (
          <div className="mt-auto space-y-1.5 pt-1">
            <div className="flex gap-1.5">
              <Button size="sm" variant="primary" className="flex-1 px-2" loading={busy === "week"} disabled={!!busy} onClick={() => decide("week")}><Check className="size-4" /> Queue</Button>
              {r.status !== "later" && <Button size="sm" className="px-2.5" loading={busy === "later"} disabled={!!busy} onClick={() => decide("later")}>Later</Button>}
              <Button size="sm" variant="ghost" className="px-2" aria-label={`Discard reel ${refId(r.num)}`} title="Discard" loading={busy === "reject"} disabled={!!busy} onClick={() => decide("reject")}><X className="size-4" /></Button>
            </div>
            {groups.length > 0 && (
              <details className="text-[12px]">
                <summary className="cursor-pointer text-faint hover:text-muted">Make now for…</summary>
                <div className="mt-2 space-y-2">
                  <div className="flex flex-wrap gap-1.5">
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
                  <Button size="sm" loading={busy === "approve"} disabled={!picked.size || !!busy} onClick={() => decide("approve")}>Make now for {picked.size || "…"}</Button>
                </div>
              </details>
            )}
          </div>
        )}
      </div>
      <AnimatePresence>
        {watching && code && (
          <Modal title={refId(r.num) + (r.handle ? ` · @${r.handle} · ${compact(r.views)} views` : "")} onClose={() => setWatching(false)}
            footer={<a href={r.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[13.5px] text-accent">Open on Instagram <ExternalLink className="size-3.5" /></a>}>
            {/* Instagram's own player: nothing is downloaded or stored. */}
            <iframe src={`https://www.instagram.com/reel/${code}/embed/`} title="Instagram reel" className="mx-auto block h-[min(70vh,640px)] w-full max-w-[400px] rounded-lg bg-white" allow="autoplay; encrypted-media; picture-in-picture" />
          </Modal>
        )}
      </AnimatePresence>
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
  review: { label: "awaiting approval", cls: "text-warn" },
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
        <h2 id="history" className="mr-1 text-[15px] font-semibold">Approval history <span className="font-normal text-faint">· last two weeks</span></h2>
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
                    <span className="tabular text-[13px] text-faint">{refId(r.num)}</span>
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
const KIND: Record<string, string> = { research: "Research", brief: "Watch & brief", generate: "Generate", carousel: "Carousel", collect: "Carousel references" };

function Pipeline({ jobs, groups }: { jobs: JobDTO[]; groups: GroupDTO[] }) {
  const router = useRouter();
  const toast = useToast();
  const name = (id: string | null) => (id ? groups.find((g) => g.id === id)?.name ?? "Deleted group" : "");
  const open = jobs.filter((j) => ["running", "review", "queued", "deferred"].includes(j.status));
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
        {j.hasChat && <Link href={`/research/chats/${j.id}`} className="text-[13px] text-accent">Chat</Link>}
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
        Wednesday and Thursday's, Wednesday makes Friday and Saturday's, Thursday makes Sunday's.{" "}
        <Link href="/research/chats" className="text-accent">All Claude chats</Link>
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
        Which reference groups a character remakes, and how much of each, is set on the Mix tab. Persona lets you make a reel only for some characters (for example young, old).
        "Character" tells Claude who appears in this group's videos: the Higgsfield Soul ID or element name, and a short description.
        Reference images go on the <Link href="/characters" className="underline">Character references</Link> page.
      </p>
      {groups.map((g) => <CharacterRow key={g.id} g={g} referenceGroups={referenceGroups} />)}
    </div>
  );
}

function CharacterRow({ g, referenceGroups }: { g: GroupDTO; referenceGroups: ReferenceGroupDTO[] }) {
  const router = useRouter();
  const toast = useToast();
  const [persona, setPersona] = useState(g.persona ?? "");
  const [character, setCharacter] = useState(g.character);
  const [busy, setBusy] = useState(false);
  const dirty = persona !== (g.persona ?? "") || character !== g.character;
  async function save() {
    setBusy(true);
    try {
      await api(`/api/groups/${g.id}`, { method: "PATCH", json: { persona, character } });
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
      <span className="pt-2 text-[13px] text-muted">{g.mix.length ? g.mix.map((m) => `${m.weight}% ${m.rg}`).join(" · ") : "no mix"}</span>
      <input className="field" placeholder="Persona" value={persona} onChange={(e) => setPersona(e.target.value)} aria-label={`Persona of ${g.name}`} />
      <textarea className="field min-h-[44px] sm:col-span-2 lg:col-span-1" rows={2} placeholder="Character: reference image link, Soul ID or element, and a short description" value={character} onChange={(e) => setCharacter(e.target.value)} aria-label={`Character of ${g.name}`} />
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
        One reference group per niche. Automatic research reads up to {AUTO_ACCOUNTS_PER_RUN} of its accounts a run, the ones researched longest ago first, and finds the reels people watch and react to most.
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
  const members = groups.filter((g) => inRg(g, r.name));
  const [busy, setBusy] = useState(false);
  useEffect(() => { setName(r.name); setHandles(r.handles); }, [r]);
  const dirty = name !== r.name || handles.join() !== r.handles.join();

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
      await api(`/api/reference-groups/${r.id}`, { method: "PATCH", json: { name, handles } });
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
        <span className="text-[13px] text-muted">{r.handles.length} account{r.handles.length === 1 ? "" : "s"} · {members.length} character{members.length === 1 ? "" : "s"}</span>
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
          <div className="mb-2 text-[13px] text-muted">Characters that remake these reels</div>
          <p className="text-[14px]">{members.length ? members.map((g) => `${g.name} (${g.mix.find((m) => m.rg === r.name)?.weight}%)`).join(", ") : <span className="text-faint">none yet</span>}</p>
          <p className="mt-1.5 text-[12.5px] text-faint">Set who is in it, and with what share, on the <Link href="/research?tab=mix" className="underline">Mix</Link> tab.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" loading={busy} disabled={!dirty || !name.trim()} onClick={save}>Save</Button>
          <Button variant="danger" onClick={remove}><Trash2 className="size-4" /> Delete</Button>
        </div>
      </div>
    </details>
  );
}

/* ---------- mix ---------- */

/**
 * Like the Setup page: folders, then their groups. Each group opens to its own shares: only the reference
 * groups it is in, plus "Add reference group". Shares add up to 100, or none at all (the group stays out).
 */
function Mix({ groups, referenceGroups, folders }: { groups: GroupDTO[]; referenceGroups: ReferenceGroupDTO[]; folders: FolderDTO[] }) {
  const router = useRouter();
  const toast = useToast();
  const sections = [
    ...folders.filter((f) => f.research !== false).map((f) => ({ key: f.id, folderId: f.id as string | null, name: f.name, list: groups.filter((g) => g.folderId === f.id) })),
    { key: "none", folderId: null, name: folders.length ? "Ungrouped" : "Groups", list: groups.filter((g) => !g.folderId || !folders.some((f) => f.id === g.folderId)) },
  ].filter((s) => s.list.length);
  const hidden = folders.filter((f) => f.research === false);
  async function show(id: string, research: boolean) {
    try {
      await api(`/api/folders/${id}`, { method: "PATCH", json: { research } });
      router.refresh();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }
  return (
    <div className="space-y-4">
      <p className="max-w-[75ch] text-[13.5px] text-muted">
        Open a group to set where its posts come from. The Planner decides how many it posts; the shares decide from which reference groups.
        Stella at 40% nutrition, 50% workout and 10% podcast, posting 6 a week, gets 2, 3 and 1. A group with no shares stays out of research and the plan.
      </p>
      {sections.map((s) => (
        <details key={s.key} open className="group/f rounded-2xl border border-line bg-surface">
          <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 sm:px-5">
            <ChevronDown className="size-4 text-muted transition-transform group-open/f:rotate-0 -rotate-90" />
            <span className="text-[15px] font-semibold">{s.name}</span>
            <span className="text-[13px] text-faint">{s.list.filter((g) => g.mix.length).length} of {s.list.length} with shares</span>
            {s.folderId && (
              <button
                type="button"
                onClick={(e) => { e.preventDefault(); show(s.folderId!, false); }}
                className="ml-auto inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2.5 text-[13px] text-muted transition-colors hover:bg-elev hover:text-ink"
                aria-label={`Hide ${s.name} from Research`}
              >
                <EyeOff className="size-3.5" /> Hide
              </button>
            )}
          </summary>
          <ul className="divide-y divide-line border-t border-line">
            {s.list.map((g) => <MixGroup key={g.id} g={g} referenceGroups={referenceGroups} />)}
          </ul>
        </details>
      ))}
      {hidden.length > 0 && (
        <p className="text-[13px] text-faint">
          Hidden from Research:{" "}
          {hidden.map((f, i) => (
            <span key={f.id}>
              {i > 0 && ", "}
              {f.name} <button type="button" onClick={() => show(f.id, true)} className="underline hover:text-ink">Show</button>
            </span>
          ))}
        </p>
      )}
    </div>
  );
}

function MixGroup({ g, referenceGroups }: { g: GroupDTO; referenceGroups: ReferenceGroupDTO[] }) {
  const router = useRouter();
  const toast = useToast();
  const initial = () => g.mix.map((m) => ({ rg: m.rg, weight: String(m.weight) }));
  const [rows, setRows] = useState(initial);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => setRows(initial()), [g]); // eslint-disable-line react-hooks/exhaustive-deps
  const total = rows.reduce((a, r) => a + (Number(r.weight) || 0), 0);
  const dirty = JSON.stringify(rows) !== JSON.stringify(initial());
  const valid = rows.length === 0 || total === 100;
  const free = referenceGroups.filter((r) => !rows.some((x) => x.rg === r.name));
  async function save() {
    setBusy(true);
    try {
      await api("/api/mix", { method: "PATCH", json: { groupId: g.id, weights: Object.fromEntries(rows.map((r) => [r.rg, Number(r.weight) || 0])) } });
      toast(`Saved ${g.name}`);
      router.refresh();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }
  return (
    <li>
      <button onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-elev sm:px-5">
        <ChevronDown className={`size-4 shrink-0 text-muted transition-transform ${open ? "" : "-rotate-90"}`} />
        <span className="font-medium">{g.name}</span>
        {g.persona && <span className="text-[12.5px] text-faint">{g.persona}</span>}
        <span className="ml-auto truncate text-[13px] text-muted">{g.mix.length ? g.mix.map((m) => `${m.weight}% ${m.rg}`).join(" · ") : <span className="text-faint">no shares</span>}</span>
      </button>
      {open && (
        <div className="space-y-3 px-4 pb-4 pl-11 sm:px-5 sm:pl-12">
          {rows.map((r, i) => (
            <div key={r.rg} className="flex items-center gap-2">
              <span className="w-44 truncate text-[14px] capitalize">{r.rg}</span>
              <input inputMode="numeric" className="field h-9 w-20 text-right tabular" value={r.weight}
                onChange={(e) => setRows((x) => x.map((y, j) => (j === i ? { ...y, weight: e.target.value.replace(/[^\d]/g, "").slice(0, 3) } : y)))}
                aria-label={`${g.name}: share from ${r.rg}`} />
              <span className="text-faint">%</span>
              <button onClick={() => setRows((x) => x.filter((_, j) => j !== i))} aria-label={`Remove ${r.rg}`} className="flex size-9 items-center justify-center rounded-lg text-faint hover:bg-elev hover:text-ink"><X className="size-4" /></button>
            </div>
          ))}
          <div className="flex flex-wrap items-center gap-3">
            {free.length > 0 && (
              <select className="field h-9 py-0 text-[13.5px] capitalize" value="" onChange={(e) => e.target.value && setRows((x) => [...x, { rg: e.target.value, weight: x.length ? "" : "100" }])} aria-label={`Add a reference group to ${g.name}`}>
                <option value="">+ Add reference group</option>
                {free.map((r) => <option key={r.id} value={r.name}>{r.name}</option>)}
              </select>
            )}
            {rows.length > 0 && <span className={`text-[13px] tabular ${valid ? "text-muted" : "text-danger"}`}>Total {total}%{valid ? "" : ", make it 100%"}</span>}
            <Button size="sm" variant="primary" className="ml-auto" loading={busy} disabled={!dirty || !valid} onClick={save}>Save</Button>
          </div>
        </div>
      )}
    </li>
  );
}

/* ---------- plan ---------- */

const VIDEO_JOB: Record<string, string> = { queued: "to be made", deferred: "to be made", running: "making", review: "awaiting approval", done: "made", failed: "failed", cancelled: "planned" };
const ITEM_STATE: Record<string, { label: string; cls: string }> = {
  planned: { label: "planned", cls: "text-muted" },
  made: { label: "made", cls: "text-ok" },
};

function Plan({ plan, groups }: { plan: PlanDTO; groups: GroupDTO[] }) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<{ groups: { groupId: string; name: string; note?: string; slots: number; planned: Record<string, number>; unfilled: number; short: Record<string, number> }[] } | null>(null);
  async function run(week: 0 | 1) {
    setBusy(`plan${week}`);
    try {
      setResult(await api("/api/plan", { method: "POST", json: { action: "plan", week } }));
      router.refresh();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }
  async function videos(on: boolean) {
    if (on && !window.confirm("Turn on making videos? Every planned reel then becomes a video job on its generation day, and spends Higgsfield credits.")) return;
    setBusy("videos");
    try {
      const r = await api<{ jobs: number; stopped: number }>("/api/plan", { method: "POST", json: { action: "videos", on } });
      toast(on ? `Making videos is on. ${r.jobs} video jobs queued.` : `Making videos is off. Plans stay${r.stopped ? `; ${r.stopped} jobs not started yet were cancelled` : ""}.`);
      router.refresh();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }
  async function autopilot(on: boolean) {
    if (on && !window.confirm("Turn on autopilot? Every evening from 19:30 Italy time (12 am IST) Claude researches, picks the best reels, plans that day's posts, makes the videos and schedules them without asking. It spends Higgsfield credits.")) return;
    setBusy("auto");
    try {
      await api("/api/plan", { method: "POST", json: { action: "autopilot", on } });
      toast(on ? "Autopilot is on" : "Autopilot is off: finished videos wait in Output approval again");
      router.refresh();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-4 rounded-2xl border border-line bg-surface p-4 sm:p-5">
        <div className="min-w-0 flex-1 space-y-1 text-[13.5px]">
          <p className="font-semibold">Autopilot: <span className={plan.autopilot ? "text-ok" : "text-muted"}>{plan.autopilot ? "on" : "off"}</span></p>
          <p className="max-w-[75ch] text-muted">
            Every evening from 19:30 Italy time (12 am IST) Claude researches the reference groups the next day&apos;s posts need, picks the best reels,
            plans that day, makes the videos and schedules them at their slots with no approval step. Every Monday each character posts once.
          </p>
        </div>
        <Button variant={plan.autopilot ? "danger" : "primary"} loading={busy === "auto"} disabled={!!busy} onClick={() => autopilot(!plan.autopilot)}>
          {plan.autopilot ? "Turn autopilot off" : "Turn autopilot on"}
        </Button>
      </div>
      <div className="flex flex-wrap items-start gap-4 rounded-2xl border border-line bg-surface p-4 sm:p-5">
        <div className="min-w-0 flex-1 space-y-1.5 text-[13.5px] text-muted">
          <p className="max-w-[75ch]">
            Reels in the Pending queue go into the queue of every character in their reference group. Each week every character&apos;s Planner slots are filled
            from its queues by its mix, the most viewed first. A reel planned but not made goes back to the front of its queue the week after.
            A character never gets the same reel twice. Next week is planned on its own every Sunday from 21:00.
          </p>
          <p>
            Making videos: <span className={plan.makeVideos ? "font-medium text-ok" : "font-medium text-warn"}>{plan.makeVideos ? "on" : "off, nothing is made or spent"}</span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button loading={busy === "plan0"} disabled={!!busy} onClick={() => run(0)}>Fill the rest of this week</Button>
          <Button variant="primary" loading={busy === "plan1"} disabled={!!busy} onClick={() => run(1)}>Plan next week</Button>
          <Button variant={plan.makeVideos ? "danger" : "secondary"} loading={busy === "videos"} disabled={!!busy} onClick={() => videos(!plan.makeVideos)}>
            {plan.makeVideos ? "Stop making videos" : "Start making videos"}
          </Button>
        </div>
      </div>

      {result && (
        <div className="rounded-2xl border border-line bg-elev p-4 text-[13.5px]">
          <div className="mb-2 font-semibold">Just planned</div>
          <ul className="space-y-1">
            {result.groups.map((g) => (
              <li key={g.groupId}>
                <span className="font-medium">{g.name}</span>{" "}
                {g.note ? <span className="text-warn">{g.note}</span> : (
                  <span className="text-muted">
                    {Object.entries(g.planned).map(([rg, n]) => `${n} ${rg}`).join(", ") || "nothing new"}
                    {g.unfilled ? <span className="text-warn"> · {g.unfilled} slot{g.unfilled > 1 ? "s" : ""} unfilled{Object.keys(g.short).length ? ` (not enough picks in ${Object.keys(g.short).join(", ")})` : ""}</span> : null}
                  </span>
                )}
              </li>
            ))}
            {!result.groups.length && <li className="text-faint">No character has a mix yet.</li>}
          </ul>
        </div>
      )}

      {!plan.characters.length && (
        <p className="rounded-2xl border border-line bg-surface p-6 text-[14px] text-muted">
          No character has a mix yet. Set them on the <Link href="/research?tab=mix" className="text-accent">Mix</Link> tab.
        </p>
      )}
      <div className="grid gap-4 xl:grid-cols-2">
        {plan.characters.map((c) => (
          <section key={c.groupId} className="rounded-2xl border border-line bg-surface">
            <div className="border-b border-line px-4 py-3 sm:px-5">
              <div className="flex flex-wrap items-baseline gap-x-3">
                <h2 className="text-[16px] font-semibold">{c.name}</h2>
                <span className="text-[13px] text-muted">{c.mix.map((m) => `${m.weight}% ${m.rg}`).join(" · ")}</span>
              </div>
              <div className="mt-1 text-[13px] text-faint">
                In queue: {Object.keys(c.queued).length ? Object.entries(c.queued).map(([rg, n]) => `${n} ${rg}`).join(", ") : "nothing"} · made so far: {c.made}
              </div>
            </div>
            {c.items.length ? (
              <ul className="divide-y divide-line">
                {c.items.map((it) => (
                  <li key={it.id} className="flex items-center gap-3 px-4 py-2.5 text-[13.5px] sm:px-5">
                    <span className="w-28 shrink-0 tabular text-muted" suppressHydrationWarning>{it.slotAt ? formatWhen(it.slotAt) : "–"}</span>
                    <span className="w-14 shrink-0 tabular font-medium">{compact(it.views)}</span>
                    <a href={it.url} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate hover:text-accent">{it.summary || (it.handle ? `@${it.handle}` : it.url)}</a>
                    <span className="hidden shrink-0 text-[12.5px] capitalize text-faint sm:inline">{it.rg}</span>
                    <span className={`shrink-0 text-[12.5px] ${(ITEM_STATE[it.status] ?? ITEM_STATE.planned).cls}`}>
                      {it.status === "planned" && it.jobStatus ? (VIDEO_JOB[it.jobStatus] ?? it.jobStatus) : (ITEM_STATE[it.status]?.label ?? it.status)}
                      {it.rolled ? ` · rolled ${it.rolled}×` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-4 py-4 text-[13.5px] text-faint sm:px-5">Nothing planned yet.</p>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}
