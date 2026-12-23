"use client";

import { useMemo, useState } from "react";
import { ArrowDownRight, ArrowUpRight, ExternalLink, Check, EyeOff, Film, Hourglass, Minus } from "lucide-react";
import { refId } from "@/lib/ids";
import { analyse, countUploads, isSettled, MIN_POSTS, SETTLE_H, UNSEEN, type Lane, type Source, type StatPost, type Verdict } from "@/lib/stats";
import type { StatisticsDTO } from "@/lib/statsData";
import { PLATFORM_LABEL } from "@/lib/types";
import { Button, formatWhen, PageHeader, PlatformGlyph } from "./ui";

const compact = (n: number | null) => (n == null ? "–" : Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n));
const full = (n: number) => n.toLocaleString("en");
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });

const VERDICT: Record<Verdict, { label: string; icon: typeof Minus; tone: string }> = {
  more: { label: "Focus more", icon: ArrowUpRight, tone: "text-ok" },
  steady: { label: "Keep going", icon: Minus, tone: "text-muted" },
  less: { label: "Focus less", icon: ArrowDownRight, tone: "text-warn" },
  unseen: { label: "Not being shown", icon: EyeOff, tone: "text-danger" },
  early: { label: "Too early to say", icon: Hourglass, tone: "text-faint" },
};

function VerdictTag({ v }: { v: Verdict }) {
  const { label, icon: Icon, tone } = VERDICT[v];
  return <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[13px]"><Icon className={`size-4 ${tone}`} aria-hidden /> {label}</span>;
}

/** "17 times the typical Instagram post", "about a tenth of ..." */
function against(l: Lane) {
  const post = `the typical ${PLATFORM_LABEL[l.platform]} post`;
  if (l.ratio == null) return "";
  if (l.ratio >= 1.5) return `${l.ratio >= 10 ? Math.round(l.ratio) : l.ratio.toFixed(1).replace(/\.0$/, "")} times ${post}`;
  return `${Math.max(1, Math.round(l.ratio * 100))}% of ${post}`;
}

function Focus({ title, lanes, all, empty }: { title: string; lanes: Lane[]; all: Lane[]; empty: string }) {
  return (
    <section className="rounded-2xl border border-line bg-surface p-4 sm:p-5">
      <h2 className="text-[16px] font-semibold">{title}</h2>
      {lanes.length === 0 && <p className="mt-3 text-[13.5px] text-muted">{empty}</p>}
      <ul className="mt-1 divide-y divide-line">
        {lanes.map((l) => {
          // The same topic or page on the other platform, when it does much better there.
          const other = all.find((o) => o.kind === l.kind && o.name === l.name && o.platform !== l.platform && o.verdict !== "early" && (o.typical ?? 0) > 3 * (l.typical ?? 0));
          const { icon: Icon, tone } = VERDICT[l.verdict];
          return (
            <li key={l.key} className="flex gap-3 py-3.5 last:pb-0">
              <Icon className={`mt-0.5 size-5 shrink-0 ${tone}`} aria-hidden />
              <div className="min-w-0">
                <h3 className="text-[14.5px] font-semibold">{cap(l.name)} on {PLATFORM_LABEL[l.platform]}</h3>
                <p className="mt-0.5 text-[13.5px] text-muted">
                  {l.verdict === "unseen"
                    ? <>A typical post gets {full(l.typical ?? 0)} views, so the platform isn&rsquo;t showing it to people. Check the account before posting more there.</>
                    : <>A typical post gets <span className="font-semibold text-ink tabular">{full(l.typical ?? 0)}</span> views, {against(l)}.</>}
                  {other && <> On {PLATFORM_LABEL[other.platform]} it gets {full(other.typical ?? 0)}.</>}
                </p>
                <p className="mt-0.5 text-[12.5px] text-faint tabular">{l.counted} posts compared. Best post: {full(l.best)} views.</p>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

const TICKS = [1, 10, 100, 1e3, 1e4, 1e5, 1e6, 1e7];

/** Every post of a lane as a dot on one shared scale; each step is ten times more views. */
function Strip({ lane, max }: { lane: Lane; max: number }) {
  const x = (v: number) => `${((Math.log10(Math.max(1, v)) / max) * 100).toFixed(2)}%`;
  return (
    <div className="relative mx-1.5 h-6" role="img" aria-label={`Views per post: ${[...lane.views].sort((a, b) => b - a).map(full).join(", ")}`}>
      {TICKS.filter((t) => Math.log10(t) <= max).map((t) => <span key={t} className="absolute inset-y-0 w-px bg-line" style={{ left: x(t) }} />)}
      {lane.views.map((v, i) => (
        <span key={i} title={`${full(v)} views`} className="absolute top-1/2 grid size-5 -translate-1/2 place-items-center" style={{ left: x(v) }}>
          <span className="size-2.5 rounded-full bg-accent/80 ring-2 ring-surface" />
        </span>
      ))}
      {lane.typical != null && <span title={`Typical: ${full(lane.typical)} views`} className="absolute inset-y-0 w-[3px] -translate-x-1/2 rounded-full bg-ink" style={{ left: x(lane.typical) }} />}
    </div>
  );
}

function Lanes({ title, sub, lanes }: { title: string; sub: string; lanes: Lane[] }) {
  const max = Math.max(3, Math.ceil(Math.log10(Math.max(1, ...lanes.map((l) => l.best)))));
  const cols = "md:grid md:grid-cols-[minmax(200px,1.4fr)_minmax(160px,2fr)_64px_72px_72px_72px_140px] md:items-center md:gap-4";
  return (
    <section>
      <h2 className="text-[16px] font-semibold">{title}</h2>
      <p className="mt-0.5 mb-3 max-w-[75ch] text-[13px] text-muted">{sub}</p>
      <div className="rounded-2xl border border-line bg-surface px-4">
        <div className={`hidden py-2.5 text-[12px] text-faint ${cols}`}>
          <span>Name</span>
          <span className="relative mx-1.5 h-4">
            {TICKS.filter((t) => Math.log10(t) <= max && Math.log10(t) % 2 === 0).map((t) => <span key={t} className="absolute -translate-x-1/2" style={{ left: `${((Math.log10(t) / max) * 100).toFixed(2)}%` }}>{compact(t)}</span>)}
          </span>
          <span className="text-right">Videos</span><span className="text-right">Typical</span><span className="text-right">Best</span><span className="text-right">Total</span><span>Verdict</span>
        </div>
        <ul className="divide-y divide-line md:border-t md:border-line">
          {lanes.map((l) => (
            <li key={l.key} className={`space-y-1.5 py-3 md:space-y-0 ${cols}`}>
              <div className="flex items-center justify-between gap-3">
                <span className="flex min-w-0 items-center gap-2 text-[14px] font-medium">
                  <PlatformGlyph platform={l.platform} className="size-3.5 shrink-0 text-muted" />
                  <span className="truncate">{cap(l.name)}</span>
                  <span className="shrink-0 text-[12.5px] font-normal text-faint">{PLATFORM_LABEL[l.platform]}</span>
                </span>
                <span className="md:hidden"><VerdictTag v={l.verdict} /></span>
              </div>
              <Strip lane={l} max={max} />
              <span className="hidden text-right text-[13.5px] text-muted tabular md:block">{l.uploaded}</span>
              <span className="hidden text-right text-[13.5px] font-semibold tabular md:block">{compact(l.typical)}</span>
              <span className="hidden text-right text-[13.5px] text-muted tabular md:block">{compact(l.best)}</span>
              <span className="hidden text-right text-[13.5px] text-muted tabular md:block">{compact(l.total)}</span>
              <p className="text-[12.5px] text-muted tabular md:hidden">Typical {compact(l.typical)} · best {compact(l.best)} · total {compact(l.total)} · {l.uploaded} video{l.uploaded === 1 ? "" : "s"}</p>
              <span className="hidden md:block"><VerdictTag v={l.verdict} /></span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function Pick({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: [string, string][] }) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className="field h-10 min-w-0 py-1.5 text-[14px] sm:w-auto">
      {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  );
}

const PAGE = 30;
function Posts({ posts }: { posts: StatPost[] }) {
  const [platform, setPlatform] = useState(""), [profile, setProfile] = useState(""), [niche, setNiche] = useState("");
  const [sort, setSort] = useState("views");
  const [all, setAll] = useState(false);
  const uniq = (xs: string[]) => [...new Set(xs)].sort().map((x): [string, string] => [x, cap(x)]);
  const rows = posts
    .filter((p) => (!platform || p.platform === platform) && (!profile || p.profile === profile) && (!niche || p.niche === niche))
    .sort((a, b) => (sort === "new" ? b.liveAt.localeCompare(a.liveAt) : sort === "low" ? (a.views ?? Infinity) - (b.views ?? Infinity) : (b.views ?? -1) - (a.views ?? -1)));
  return (
    <section>
      <h2 className="mb-3 text-[16px] font-semibold">Every video <span className="font-normal text-muted tabular">{rows.length}</span></h2>
      <div className="mb-3 grid grid-cols-2 gap-2 sm:flex">
        <Pick label="Platform" value={platform} onChange={setPlatform} options={[["", "Both platforms"], ["instagram", "Instagram"], ["youtube", "YouTube"]]} />
        <Pick label="Page" value={profile} onChange={setProfile} options={[["", "All pages"], ...uniq(posts.map((p) => p.profile))]} />
        {posts.some((p) => p.niche) && <Pick label="Topic" value={niche} onChange={setNiche} options={[["", "All topics"], ...uniq(posts.flatMap((p) => p.niche ?? []))]} />}
        <Pick label="Order" value={sort} onChange={setSort} options={[["views", "Most views"], ["low", "Fewest views"], ["new", "Newest"]]} />
      </div>
      <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">
        {(all ? rows : rows.slice(0, PAGE)).map((p) => (
          <li key={p.id} className="flex items-center gap-3 px-3 py-2.5 sm:px-4">
            {p.thumbUrl
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={p.thumbUrl} alt="" loading="lazy" className="h-14 w-10 shrink-0 rounded-md bg-elev2 object-cover" />
              : <span className="grid h-14 w-10 shrink-0 place-items-center rounded-md bg-elev2 text-faint"><Film className="size-4" aria-hidden /></span>}
            <div className="min-w-0 flex-1">
              <p className="flex min-w-0 items-center gap-1.5 text-[13.5px] font-medium">
                <PlatformGlyph platform={p.platform} className="size-3.5 shrink-0 text-muted" /><span className="truncate">{p.profile}</span>
                <span className="shrink-0 font-normal text-muted">{day(p.liveAt)}</span>
              </p>
              <p className="truncate text-[13px] text-muted" title={p.summary}>{p.summary || "No title"}</p>
              <p className="truncate text-[12px] text-faint">{p.refNum != null ? `${refId(p.refNum)} · ${p.niche}` : "manual"}{p.views != null && !isSettled(p) ? " · still collecting views" : p.views != null && p.views < UNSEEN ? " · barely shown" : ""}</p>
            </div>
            <div className="shrink-0 text-right tabular">
              <p className="text-[14.5px] font-semibold">{p.views == null ? "–" : compact(p.views)}<span className="sr-only"> views</span>{!!p.gained && p.gained > 0 && <span className="ml-1.5 text-[12px] font-normal text-ok" title="Since the reading before">+{compact(p.gained)}</span>}</p>
              <p className="text-[12px] text-faint">{p.views == null ? "no numbers" : <>{compact(p.likes)} likes<span className="hidden sm:inline">{p.comments != null && `, ${compact(p.comments)} comment${p.comments === 1 ? "" : "s"}`}{p.shares != null && `, ${compact(p.shares)} share${p.shares === 1 ? "" : "s"}`}</span></>}</p>
            </div>
            {p.url
              ? <a href={p.url} target="_blank" rel="noreferrer" aria-label={`Open on ${PLATFORM_LABEL[p.platform]}`} className="grid size-10 shrink-0 place-items-center rounded-full text-muted hover:bg-elev hover:text-ink"><ExternalLink className="size-4" /></a>
              : <span className="size-10 shrink-0" />}
          </li>
        ))}
        {!rows.length && <li className="p-4 text-[13.5px] text-muted">No videos match.</li>}
      </ul>
      {!all && rows.length > PAGE && <Button className="mt-3" onClick={() => setAll(true)}>Show all {rows.length}</Button>}
    </section>
  );
}

const SOURCES: { id: Source; label: string; hint: string }[] = [
  { id: "research", label: "Research", hint: "Videos the system made from research reels" },
  { id: "manual", label: "Manual", hint: "All other videos posted through the panel, Drive folders included" },
];

function Tile({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="rounded-2xl border border-line bg-surface p-4">
      <p className="text-[13px] text-muted">{label}</p>
      <p className="mt-1 text-[26px] leading-none font-semibold">{value}</p>
      <p className="mt-1.5 text-[12.5px] text-faint">{sub}</p>
    </div>
  );
}

/** How our videos do on Instagram and YouTube, and where to focus: the research ones, the manual ones, or both together. */
export function StatisticsClient({ posts: every, uploads: everyUpload, lastRead }: StatisticsDTO) {
  const [on, setOn] = useState<Source[]>(["research", "manual"]);
  const posts = useMemo(() => every.filter((p) => on.includes(p.source)), [every, on]);
  const { topics, pages, focus } = useMemo(() => analyse(posts), [posts]);
  const { videos, on: up } = countUploads(everyUpload.filter((u) => on.includes(u.source)));
  const count = (id: Source) => countUploads(everyUpload.filter((u) => u.source === id)).videos;
  // One of the two always stays on.
  const flip = (id: Source) => setOn((cur) => (cur.includes(id) ? (cur.length > 1 ? cur.filter((x) => x !== id) : cur) : [...cur, id]));
  const views = (pf: string) => posts.filter((p) => p.platform === pf).reduce((a, p) => a + (p.views ?? 0), 0);
  const waiting = posts.filter((p) => p.missing === "waiting").length;
  const early = [...topics, ...pages].filter((l) => l.verdict === "early").map((l) => `${cap(l.name)} on ${PLATFORM_LABEL[l.platform]}`);
  // A page counts as unreadable only when none of its videos has numbers; a stray gap elsewhere is just counted.
  const lane = (p: (typeof posts)[number]) => `${p.profile} on ${PLATFORM_LABEL[p.platform]}`;
  const readable = new Set(posts.filter((p) => p.missing !== "never").map(lane));
  const never = posts.filter((p) => p.missing === "never");
  const unreadable = [...new Set(never.map(lane))].filter((l) => !readable.has(l)).sort();
  const gaps = never.filter((p) => readable.has(lane(p))).length;
  const others = ["facebook", "tiktok"].filter((pf) => up[pf]).map((pf) => `${full(up[pf])} on ${PLATFORM_LABEL[pf]}`);
  return (
    <div className="mx-auto max-w-[1180px] px-4 py-8 md:px-10 md:py-12">
      <PageHeader
        title="Statistics" sub="How our videos do on Instagram and YouTube, and where to focus. The numbers are read again every morning."
        actions={<div role="group" aria-label="Which videos to show" className="flex gap-2">
          {SOURCES.map((s) => {
            const sel = on.includes(s.id);
            return (
              <button key={s.id} type="button" aria-pressed={sel} title={s.hint} onClick={() => flip(s.id)}
                className={`inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3.5 text-[14px] font-medium transition-colors ${sel ? "border-accent bg-accent/15 text-ink" : "border-line text-muted hover:text-ink"}`}>
                {sel && <Check className="size-4 text-accent" aria-hidden />}{s.label} <span className="font-normal text-muted tabular">{count(s.id)}</span>
              </button>
            );
          })}
        </div>}
      />
      <div className="space-y-10">
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <Tile label="Videos uploaded" value={full(videos)} sub={others.length ? `Also ${others.join(" and ")}` : "Counted once, however many platforms"} />
            {["instagram", "youtube"].map((pf) => <Tile key={pf} label={`Views on ${PLATFORM_LABEL[pf]}`} value={compact(views(pf))} sub={`${full(up[pf] ?? 0)} video${up[pf] === 1 ? "" : "s"} uploaded`} />)}
          </div>
          <p className="text-[13px] text-muted">
            {lastRead ? <>Last read {formatWhen(lastRead)}.</> : "No numbers yet. The first ones are being read."}{waiting > 0 && ` ${waiting} upload${waiting === 1 ? " has" : "s have"} no numbers yet.`}
          </p>
          {pages.length > 0 && <>
            <div className="grid gap-4 lg:grid-cols-2">
              <Focus title="Focus more on" lanes={focus.more} all={[...topics, ...pages]} empty="Nothing stands out yet." />
              <Focus title="Focus less on" lanes={focus.less} all={[...topics, ...pages]} empty="Nothing falls clearly behind." />
            </div>
            <p className="max-w-[90ch] text-[12.5px] text-faint">
              Typical is the middle video, so one viral video doesn&rsquo;t hide how the others do. Everything is compared with the videos selected above. Videos under {SETTLE_H} hours old are left out of the comparison, and at least {MIN_POSTS} older ones are needed for a verdict.
              {early.length > 0 && <> Too early to say: {early.join(", ")}.</>}
              {unreadable.length > 0 && <> No numbers available: {unreadable.join(", ")}.</>}
              {gaps > 0 && <> For {gaps} other upload{gaps === 1 ? "" : "s"} the platform gave no numbers.</>}
              {on.includes("manual") && <> Videos posted directly in the Instagram or YouTube app are not counted.</>}
            </p>
          </>}
        </div>
        {topics.length > 0 && <Lanes title="By topic" sub={`${on.includes("manual") ? "Research videos only, because manual ones have no topic. " : ""}Each dot is a video, further right is more views, and each line on the scale is ten times the one before. The white bar is the typical video.`} lanes={topics} />}
        {pages.length > 0 && <Lanes title="By page" sub={topics.length ? "The same for every page." : "Each dot is a video, further right is more views, and each line on the scale is ten times the one before. The white bar is the typical video."} lanes={pages} />}
        <Posts key={on.join()} posts={posts} />
      </div>
    </div>
  );
}
