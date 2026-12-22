"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence } from "motion/react";
import { ExternalLink, Play } from "lucide-react";
import { refId } from "@/lib/ids";
import { isComing, profileTags, type NicheQueueDTO, type ReelCardDTO, type ReelProfileDTO, type ReelState } from "@/lib/reelQueue";
import { PLATFORM_LABEL } from "@/lib/types";
import { api, Button, formatWhen, Modal, PlatformGlyph, useToast } from "./ui";

const compact = (n: number | null) => (n == null ? "–" : Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n));
const dayPart = (iso: string, o: Intl.DateTimeFormatOptions) => new Date(iso).toLocaleDateString(undefined, o);

// Filled = posted, outlined = not yet, so the two never depend on colour alone.
const DOT: Record<ReelState, string> = {
  posted: "bg-ok text-black",
  scheduled: "border-[1.5px] border-danger text-danger",
  making: "border-[1.5px] border-danger text-danger",
  queued: "border-[1.5px] border-danger text-danger",
  failed: "border-[1.5px] border-dashed border-warn text-warn",
  off: "bg-elev2 text-faint line-through",
};

/** "posted Fri 18 Dec, 17:30", "goes out ...", "number 4 in its queue, no date yet". */
function where(p: ReelProfileDTO) {
  if (p.state === "posted") return `posted${p.at ? ` ${formatWhen(p.at)}` : ""}`;
  if (p.state === "scheduled" || p.state === "making") return `goes out ${formatWhen(p.at)}`;
  if (p.state === "queued") return p.place ? `number ${p.place} in its queue, no date yet` : "in its queue, no date yet";
  return p.note.charAt(0).toLowerCase() + p.note.slice(1);
}

/** The same in a few words, for the card. */
function brief(p: ReelProfileDTO) {
  const day = p.at && new Date(p.at).toLocaleDateString(undefined, { day: "numeric", month: "short" });
  if (p.state === "posted") return `posted${day ? ` ${day}` : ""}`;
  if (p.state === "scheduled" || p.state === "making") return `posts ${day}`;
  if (p.state === "queued") return p.place ? `not yet, no. ${p.place} in line` : "not yet";
  return p.state === "failed" ? "failed" : "won't post";
}

function Dot({ tag, state, onPeek }: { tag: string; state: ReelState; onPeek?: (on: boolean) => void }) {
  return (
    <span
      onMouseEnter={onPeek && (() => onPeek(true))} onMouseLeave={onPeek && (() => onPeek(false))}
      className={`inline-flex size-[19px] shrink-0 items-center justify-center rounded-full text-[9px] leading-none font-bold ${DOT[state]}`}
    >
      {tag}
    </span>
  );
}

/** The picked reels of one reference group: this week's, then the ones waiting; and, apart, the posted ones and those that can't be posted. */
export function ReelQueue({ queue, weekLabel, currentWeek, autopilot }: { queue: NicheQueueDTO; weekLabel: string; currentWeek: boolean; autopilot: boolean }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const profiles = [...new Map(queue.cards.flatMap((c) => c.profiles).map((p) => [p.groupId, { id: p.groupId, name: p.name }])).values()];
  const tags = profileTags(profiles);
  const of = (s: ReelCardDTO["section"]) => queue.cards.filter((c) => c.section === s);
  const week = of("week"), waiting = of("waiting");
  const posted = queue.cards.filter((c) => c.postedAt !== null).sort((a, b) => b.postedAt!.localeCompare(a.postedAt!));
  const stuck = of("done").filter((c) => c.postedAt === null);
  const [view, setView] = useState<View>("pending");
  const views: { id: View; label: string; n: number }[] = [
    { id: "pending", label: "Pending queue", n: queue.pending }, { id: "posted", label: "Posted", n: posted.length },
    ...(stuck.length ? [{ id: "stuck" as const, label: "Can't be posted", n: stuck.length }] : []),
  ];
  const open = queue.cards.find((c) => c.id === openId);
  const sum = (k: "posted" | "coming" | "open") => queue.week.reduce((a, w) => a + w[k], 0);
  const about = queue.week.some((w) => w.shared && w.open > 0) ? "about " : "";
  const grid = (cards: ReelCardDTO[]) => <CardGrid cards={cards} tags={tags} onOpen={setOpenId} posted={view === "posted"} />;

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <div role="tablist" aria-label="Reels" className="no-scrollbar flex w-fit max-w-full overflow-x-auto rounded-full bg-elev p-[3px]">
          {views.map((v) => (
            <button key={v.id} role="tab" aria-selected={view === v.id} onClick={() => setView(v.id)}
              className={`min-h-9 shrink-0 rounded-full px-3.5 text-[14px] font-medium transition-colors ${view === v.id ? "bg-[#636366]/60 text-ink" : "text-muted hover:text-ink"}`}>
              {v.label} <span className="font-normal text-muted tabular">{v.n}</span>
            </button>
          ))}
        </div>
        <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-[12.5px] text-muted" aria-label="Profiles">
          {profiles.map((p) => (
            <li key={p.id} className="inline-flex items-center gap-1.5"><span className="font-bold text-ink">{tags[p.id]}</span> {p.name}</li>
          ))}
        </ul>
        <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-[12.5px] text-muted" aria-label="What the dots mean">
          <li className="inline-flex items-center gap-1.5"><span className="size-3 rounded-full bg-ok" /> Posted there</li>
          <li className="inline-flex items-center gap-1.5"><span className="size-3 rounded-full border-[1.5px] border-danger" /> Not posted there yet</li>
          <li className="inline-flex items-center gap-1.5"><span className="size-3 rounded-full border-[1.5px] border-dashed border-warn" /> Failed</li>
        </ul>
      </div>

      {view === "pending" && <section className="space-y-3">
        <div>
          <h4 className="text-[14.5px] font-semibold">{currentWeek ? "Selected for this week" : `Selected for ${weekLabel}`} <span className="font-normal text-muted tabular">{week.length}</span></h4>
          {queue.week.length > 0 && (
            <>
              <p className="mt-0.5 text-[13px] text-muted">
                {sum("posted")} posted, {sum("coming")} coming up
                {sum("open") > 0 && <>, {about}{sum("open")} still to choose{autopilot ? ". Autopilot chooses them each night for the next day" : ""}</>}.
              </p>
              <p className="mt-0.5 text-[12.5px] text-faint tabular">
                {queue.week.map((w) => `${w.name} ${w.posted + w.coming} of ${w.shared && w.open ? "about " : ""}${w.posted + w.coming + w.open}`).join(" · ")}
              </p>
            </>
          )}
        </div>
        {week.length ? grid(week) : <p className="rounded-xl border border-line p-4 text-[13.5px] text-muted">No reel has a slot in this week yet.</p>}
      </section>}

      {view === "pending" && waiting.length > 0 && (
        <section className="space-y-3">
          <div>
            <h4 className="text-[14.5px] font-semibold">Waiting, not selected yet <span className="font-normal text-muted tabular">{waiting.length}</span></h4>
            <p className="mt-0.5 text-[13px] text-muted">In the order they are likely to be used. A reel gets its date when its day is planned.</p>
          </div>
          {grid(waiting)}
        </section>
      )}

      {view === "posted" && (
        <section className="space-y-3">
          <p className="text-[13px] text-muted">Every reel posted on at least one profile, newest first. Open a card for the links. All posts, by date, are on the <Link href="/queue" className="text-accent">Queue</Link> page.</p>
          {posted.length ? grid(posted) : <p className="rounded-xl border border-line p-4 text-[13.5px] text-muted">Nothing posted yet.</p>}
        </section>
      )}

      {view === "stuck" && (
        <section className="space-y-3">
          <p className="text-[13px] text-muted">The video failed, or every profile is switched off. Open a card to see why.</p>
          {grid(stuck)}
        </section>
      )}

      <AnimatePresence>{open && <ReelDetail key={open.id} c={open} tags={tags} onClose={() => setOpenId(null)} />}</AnimatePresence>
    </div>
  );
}

type View = "pending" | "posted" | "stuck";

const FIRST = 21; // three rows on a desktop, seven on a phone

function CardGrid({ cards, tags, onOpen, posted }: { posted: boolean; cards: ReelCardDTO[]; tags: Record<string, string>; onOpen: (id: string) => void }) {
  const [all, setAll] = useState(false);
  const shown = all ? cards : cards.slice(0, FIRST);
  return (
    <div className="space-y-3">
      <ul className="grid grid-cols-3 gap-2 sm:grid-cols-[repeat(auto-fill,minmax(124px,1fr))]">{shown.map((c) => <ReelCard key={c.id} c={c} tags={tags} onOpen={() => onOpen(c.id)} posted={posted} />)}</ul>
      {cards.length > FIRST && <Button size="sm" onClick={() => setAll((v) => !v)}>{all ? "Show fewer" : `Show all ${cards.length}`}</Button>}
    </div>
  );
}

function ReelCard({ c, tags, onOpen, posted }: { posted: boolean; c: ReelCardDTO; tags: Record<string, string>; onOpen: () => void }) {
  const [peek, setPeek] = useState<ReelProfileDTO | null>(null);
  return (
    <li>
      <button
        onClick={onOpen} suppressHydrationWarning
        aria-label={`${refId(c.num)}, ${compact(c.views)} views. ${c.profiles.map((p) => `${p.name}: ${where(p)}`).join(". ")}`}
        className="relative flex aspect-square w-full flex-col overflow-hidden rounded-xl border border-line bg-surface p-2 text-left sm:p-2.5 transition-colors hover:border-line-strong hover:bg-elev"
      >
        {c.thumbUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={c.thumbUrl} alt="" loading="lazy" className="absolute inset-0 size-full object-cover opacity-25" />
        )}
        <span className="relative flex w-full items-baseline gap-1.5">
          {!posted && c.seq != null && <span className="text-[12px] font-semibold text-muted tabular">{c.seq}</span>}
          {posted && c.postedAt && <span className="truncate text-[11.5px] text-muted" suppressHydrationWarning>{dayPart(c.postedAt, { day: "numeric", month: "short" })}</span>}
          {!posted && c.weekAt && <span className="truncate text-[11.5px] text-muted" suppressHydrationWarning><span className="hidden sm:inline">{dayPart(c.weekAt, { weekday: "short" })} </span>{dayPart(c.weekAt, { day: "numeric" })}</span>}
          <span className="ml-auto text-[13.5px] leading-none font-semibold tabular">{compact(c.views)}</span>
        </span>
        <span className="relative mt-1.5 self-start rounded-md bg-elev2 px-1.5 py-0.5 text-[11px] leading-tight text-muted tabular">{refId(c.num)}</span>
        <span className="relative mt-1.5 hidden text-[11.5px] leading-[1.3] break-words text-ink/85 sm:line-clamp-2" suppressHydrationWarning>
          {peek ? <><b className="font-semibold">{peek.name}</b> {brief(peek)}</> : c.summary || (c.handle ? `@${c.handle}` : "No summary")}
        </span>
        <span className="relative mt-auto flex flex-wrap gap-[2px] pt-1">
          {c.profiles.map((p) => <Dot key={p.groupId} tag={tags[p.groupId]} state={p.state} onPeek={(on) => setPeek(on ? p : null)} />)}
        </span>
      </button>
    </li>
  );
}

function ReelDetail({ c, tags, onClose }: { c: ReelCardDTO; tags: Record<string, string>; onClose: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const [watch, setWatch] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const code = c.url.match(/\/(?:reel|reels|p)\/([\w-]+)/)?.[1];
  const parts = [
    { title: "Posted on", list: c.profiles.filter((p) => p.state === "posted") },
    { title: "Not posted on yet", list: c.profiles.filter((p) => isComing(p.state)) },
    { title: "Won't post on", list: c.profiles.filter((p) => p.state === "failed" || p.state === "off") },
  ].filter((x) => x.list.length);
  const dated = c.profiles.some((p) => p.state === "scheduled" || p.state === "making");

  async function act(action: "later" | "reject") {
    setBusy(action);
    try {
      await api(`/api/references/${c.id}`, { method: "POST", json: { action } });
      toast(action === "later" ? `${refId(c.num)} is in Saved for later` : `${refId(c.num)} discarded`);
      onClose();
      router.refresh();
    } catch (e) {
      toast((e as Error).message, "error");
      setBusy(null);
    }
  }

  return (
    <Modal
      title={<span className="tabular">{refId(c.num)} <span className="font-normal text-muted">· {compact(c.views)} views</span></span>}
      onClose={onClose}
      footer={c.status === "selected" && c.profiles.some((p) => isComing(p.state)) ? (
        <>
          <Button size="sm" variant="ghost" loading={busy === "reject"} disabled={!!busy} onClick={() => act("reject")}>Discard</Button>
          <Button size="sm" loading={busy === "later"} disabled={!!busy} onClick={() => act("later")}>Save for later</Button>
        </>
      ) : undefined}
    >
      <div className="max-h-[min(62vh,620px)] space-y-4 overflow-y-auto">
        {parts.map((x) => (
          <section key={x.title}>
            <h3 className="mb-2 text-[13px] text-muted">{x.title}</h3>
            <ul className="space-y-2.5">
              {x.list.map((p) => (
                <li key={p.groupId} className="flex items-start gap-2.5">
                  <Dot tag={tags[p.groupId]} state={p.state} />
                  <div className="min-w-0 flex-1 text-[14px]">
                    <div className="font-medium">{p.name}</div>
                    <div className="text-[13px] text-muted" suppressHydrationWarning>
                      {p.state === "posted" ? formatWhen(p.at) : p.state === "queued" ? (p.place ? `Number ${p.place} in its queue, no date yet` : "In its queue, no date yet") : `${p.at ? `${formatWhen(p.at)} · ` : ""}${p.note}`}
                    </div>
                    {p.platforms.length > 0 && p.state !== "off" && <Platforms list={p.platforms} />}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))}
        <div className="space-y-2 border-t border-line pt-4">
          {c.summary && <p className="text-[13.5px] leading-relaxed text-ink/90">{c.summary}</p>}
          <div className="flex flex-wrap items-center gap-3 text-[13px] text-muted">
            {c.handle && <span>@{c.handle}</span>}
            <a href={c.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-accent">Open on Instagram <ExternalLink className="size-3.5" /></a>
            {code && !watch && <Button size="sm" className="ml-auto" onClick={() => setWatch(true)}><Play className="size-3.5" /> Watch here</Button>}
          </div>
          {watch && <iframe src={`https://www.instagram.com/reel/${code}/embed/`} title="Instagram reel" className="mx-auto block h-[560px] w-full max-w-[400px] rounded-lg bg-white" allow="autoplay; encrypted-media; picture-in-picture" />}
        </div>
        {dated && c.status === "selected" && <p className="text-[12.5px] text-faint">Moving or discarding this reel doesn&apos;t stop posts that already have a date. Change those in the Queue or Pipeline.</p>}
      </div>
    </Modal>
  );
}

const PLATFORM_STATE: Record<string, { label: string; cls: string }> = {
  published: { label: "posted", cls: "text-ok" }, scheduled: { label: "scheduled", cls: "text-muted" }, pending: { label: "not sent", cls: "text-muted" },
  failed: { label: "failed", cls: "text-warn" }, skipped: { label: "skipped", cls: "text-faint" },
};

function Platforms({ list }: { list: ReelProfileDTO["platforms"] }) {
  return (
    <ul className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[12.5px]">
      {list.map((t, i) => {
        const st = PLATFORM_STATE[t.status] ?? { label: t.status, cls: "text-muted" };
        const body = <><PlatformGlyph platform={t.platform} className="size-3" /> {PLATFORM_LABEL[t.platform] ?? t.platform} {st.label}</>;
        return (
          <li key={i} className={st.cls}>
            {t.url && t.status === "published"
              ? <a href={t.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:underline">{body}</a>
              : <span className="inline-flex items-center gap-1">{body}</span>}
          </li>
        );
      })}
    </ul>
  );
}
