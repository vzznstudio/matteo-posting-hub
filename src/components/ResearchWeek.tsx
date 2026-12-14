"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, ExternalLink, RotateCw } from "lucide-react";
import { FIRST_MIN, LAST_MIN, STEP_MIN, fmtMinute } from "@/lib/planner";
import type { OutputDTO, SlotState, WeekDTO, WeekPlanDTO } from "@/lib/week";
import { api, Button, formatWhen, useToast } from "./ui";

/* ---------- week picker ---------- */

/** Weeks run Monday to Sunday. Current week first; finished weeks say Published. */
export function WeekPicker({ weeks, week, tab }: { weeks: WeekDTO[]; week: string; tab: string }) {
  const router = useRouter();
  return (
    <div className="-mt-2 mb-5 flex flex-wrap items-center gap-3">
      <label htmlFor="research-week" className="text-[13px] text-muted">Week</label>
      <select
        id="research-week"
        value={week}
        onChange={(e) => router.push(`/research?tab=${tab}&week=${e.target.value}`)}
        className="field h-10 w-auto min-w-[260px] py-1.5 text-[14px]"
      >
        {weeks.map((w) => (
          <option key={w.id} value={w.id}>
            {w.label}{w.tag ? ` · ${w.tag}` : ""}{w.toReview ? ` · ${w.toReview} to review` : ""}
          </option>
        ))}
        {!weeks.some((w) => w.id === week) && <option value={week}>{week}</option>}
      </select>
    </div>
  );
}

/* ---------- the week's planner ---------- */

// Pure green / yellow / red so a ring never reads as one of the group fill colours next to it.
const GREEN = "#30d158", YELLOW = "#ffd60a", RED = "#ff3b30";
const RING: Record<SlotState, string> = {
  posted: GREEN, scheduled: GREEN,
  approval: YELLOW, making: YELLOW, waiting: YELLOW,
  failed: RED, missing: RED,
};
const ROWS = Array.from({ length: (LAST_MIN - FIRST_MIN) / STEP_MIN + 1 }, (_, i) => FIRST_MIN + i * STEP_MIN);
const WEEKEND = (d: number) => d >= 4;

function Dot({ color, state, title, size = 12 }: { color: string; state: SlotState; title?: string; size?: number }) {
  return (
    <span
      title={title}
      className="inline-block shrink-0 rounded-full"
      style={{ width: size, height: size, background: color, boxShadow: `0 0 0 2.5px var(--color-surface), 0 0 0 5px ${RING[state]}` }}
    />
  );
}

/** The Planner's dots for the characters research feeds: ring green = scheduled, yellow = in progress, red = missing. */
export function WeekGrid({ plan }: { plan: WeekPlanDTO }) {
  const [only, setOnly] = useState<string | null>(null);
  const [day, setDay] = useState<number | null>(null); // one day of the week, or all
  const color = new Map(plan.groups.map((g) => [g.id, g.color]));
  const cells = plan.cells.filter((c) => (!only || c.groupId === only) && (day === null || c.day === day));
  const days = plan.days.map((d, i) => ({ d, i })).filter((x) => day === null || x.i === day);
  const at = (d: number, m: number) => cells.filter((c) => c.day === d && c.minute === m);
  const total = { green: 0, yellow: 0, red: 0, queued: 0 };
  for (const g of plan.groups.filter((g) => !only || g.id === only)) { total.green += g.green; total.yellow += g.yellow; total.red += g.red; total.queued += g.queued; }

  return (
    <section className="mb-8 space-y-4">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <h2 className="text-[17px] font-semibold">Week of {plan.week.label}</h2>
        <span className="tabular text-[13px] text-muted">
          <span style={{ color: GREEN }}>{total.green} scheduled</span> · <span style={{ color: YELLOW }}>{total.yellow} in progress</span> · <span style={{ color: RED }}>{total.red} missing</span>
          {total.queued > 0 && <> · {total.queued} approved reels waiting in queues</>}
        </span>
      </div>

      <div className="flex flex-wrap gap-x-5 gap-y-2 text-[12.5px] text-muted">
        <span className="inline-flex items-center gap-2"><Dot color="#8a8a8a" state="scheduled" size={10} /> Scheduled or posted</span>
        <span className="inline-flex items-center gap-2"><Dot color="#8a8a8a" state="waiting" size={10} /> Approved: being made or waiting for your approval</span>
        <span className="inline-flex items-center gap-2"><Dot color="#8a8a8a" state="missing" size={10} /> Missing: not enough approved reels, or making failed</span>
        {!plan.makeVideos && <span className="text-warn">Making videos is off: nothing below gets made.</span>}
      </div>

      {plan.groups.length > 0 ? (
        <>
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Day">
            {["M", "T", "W", "T", "F", "S", "S"].map((l, i) => (
              <button key={i} onClick={() => setDay(day === i ? null : i)} aria-pressed={day === i} title={plan.days[i]}
                className={`grid size-9 place-items-center rounded-lg border text-[13px] font-semibold transition-colors ${day === i ? "border-accent bg-accent/15 text-ink" : "border-line text-muted hover:text-ink"}`}>
                {l}
              </button>
            ))}
            {day !== null && <button onClick={() => setDay(null)} className="ml-1 text-[12.5px] text-muted hover:text-ink">Whole week</button>}
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button onClick={() => setOnly(null)} className={chip(!only)}>All</button>
            {plan.groups.map((g) => (
              <button key={g.id} onClick={() => setOnly(only === g.id ? null : g.id)} className={chip(only === g.id)} aria-pressed={only === g.id}>
                <span className="size-2.5 rounded-full" style={{ background: g.color }} />
                {g.name}
                <span className="tabular text-faint">{g.green}/{g.slots}</span>
              </button>
            ))}
          </div>

          <div className="overflow-x-auto rounded-2xl border border-line bg-surface">
            <div className={`grid ${day === null ? "min-w-[700px] grid-cols-[48px_repeat(7,minmax(0,1fr))]" : "grid-cols-[48px_minmax(0,1fr)]"}`}>
              <div className="sticky left-0 bg-surface" />
              {days.map(({ d, i }) => (
                <div key={d} className={`border-l border-line px-2 py-2.5 text-center ${WEEKEND(i) ? "bg-accent/[0.06]" : ""}`}>
                  <div className="text-[13px] font-semibold">{d.split(" ")[0]}</div>
                  <div className="tabular text-[11.5px] text-muted">{d.split(" ").slice(1).join(" ")}</div>
                </div>
              ))}
              {ROWS.map((m) => (
                <Row key={m} m={m} at={at} color={color} days={days.map((x) => x.i)} />
              ))}
            </div>
          </div>

          {day !== null && (
            <div className="rounded-2xl border border-line bg-surface p-4">
              <h3 className="mb-2 text-[14px] font-semibold">{plan.days[day]}: {cells.length} post{cells.length === 1 ? "" : "s"}</h3>
              {cells.length ? (
                <ul className="space-y-1.5 text-[13px]">
                  {[...cells].sort((a, b) => a.minute - b.minute).map((c) => (
                    <li key={`${c.groupId}-${c.minute}`} className="flex items-center gap-2.5">
                      <Dot color={color.get(c.groupId) ?? "#8a8a8a"} state={c.state} size={10} />
                      <span>{c.title}</span>
                    </li>
                  ))}
                </ul>
              ) : <p className="text-[13px] text-muted">Nothing planned on this day.</p>}
            </div>
          )}

          <ul className="grid gap-x-6 gap-y-1.5 text-[13px] sm:grid-cols-2">
            {plan.groups.filter((g) => !only || g.id === only).map((g) => (
              <li key={g.id} className="flex items-baseline gap-2">
                <span className="size-2.5 shrink-0 translate-y-[1px] rounded-full" style={{ background: g.color }} />
                <span className="font-medium">{g.name}</span>
                <span className="tabular text-muted">
                  {g.slots} slots: {g.green} scheduled{g.yellow ? `, ${g.yellow} in progress` : ""}{g.red ? <span className="text-danger">, {g.red} missing</span> : ""}
                  {g.queued ? ` · ${g.queued} approved waiting for the next free slots` : ""}
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="rounded-2xl border border-line bg-surface p-6 text-[14px] text-muted">
          No character research feeds is in the posting plan. Give characters shares on the <Link href="/research?tab=mix" className="text-accent">Mix</Link> tab, and plan their folders on the <Link href="/planner/credits" className="text-accent">Planner</Link>.
        </p>
      )}
      {plan.outside.length > 0 && (
        <p className="text-[12.5px] text-faint">Not in the posting plan, so never scheduled: {plan.outside.join(", ")}.</p>
      )}
    </section>
  );
}

function Row({ m, at, color, days }: { m: number; at: (d: number, m: number) => WeekPlanDTO["cells"]; color: Map<string, string>; days: number[] }) {
  return (
    <>
      <div className="sticky left-0 border-t border-line/60 bg-surface pt-1 pr-2 text-right text-[11px] text-faint tabular">{m % 60 === 0 ? fmtMinute(m) : ""}</div>
      {days.map((d) => (
        <div key={d} className={`flex min-h-[32px] flex-wrap content-start gap-[12px] border-t border-l border-line/60 px-2.5 py-[10px] ${WEEKEND(d) ? "bg-accent/[0.06]" : ""}`}>
          {at(d, m).map((c) => <Dot key={c.groupId} color={color.get(c.groupId) ?? "#8a8a8a"} state={c.state} title={c.title} />)}
        </div>
      ))}
    </>
  );
}

const chip = (active: boolean) =>
  `flex h-8 items-center gap-2 rounded-full border px-3 text-[12.5px] font-medium transition-colors ${active ? "border-accent bg-accent/15 text-ink" : "border-line text-muted hover:text-ink"}`;

/* ---------- output approval ---------- */

/** Finished videos: approve to schedule at their slot, or send back with a note and Claude remakes them. */
export function Outputs({ outputs }: { outputs: OutputDTO[] }) {
  if (!outputs.length) {
    return (
      <p className="rounded-2xl border border-line bg-surface p-6 text-[14px] text-muted">
        Nothing to approve. Finished videos land here before they are scheduled; nothing posts without your OK.
      </p>
    );
  }
  return (
    <div className="space-y-4">
      <p className="max-w-[75ch] text-[13.5px] text-muted">
        Approve a video to schedule it at its slot on every platform of the character. Approved after its slot, it posts 20 minutes later.
        Send it back with a note and Claude makes it again for the same slot.
      </p>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {outputs.map((o) => <OutputCard key={o.jobId} o={o} />)}
      </div>
    </div>
  );
}

function OutputCard({ o }: { o: OutputDTO }) {
  const router = useRouter();
  const toast = useToast();
  const [caption, setCaption] = useState(o.caption);
  const [title, setTitle] = useState(o.title);
  const [note, setNote] = useState("");
  const [redo, setRedo] = useState(false);
  const [busy, setBusy] = useState<"approve" | "remake" | null>(null);
  const late = o.slotAt ? new Date(o.slotAt).getTime() < Date.now() + 10 * 60_000 : false;

  async function act(action: "approve" | "remake") {
    setBusy(action);
    try {
      await api(`/api/jobs/${o.jobId}`, { method: "POST", json: action === "approve" ? { action, caption, title } : { action, note } });
      toast(action === "approve" ? `Approved: ${o.group} ${late ? "posts in 20 minutes" : "is scheduled"}` : `Sent back: Claude remakes it for ${o.group}`);
      router.refresh();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }

  return (
    <article className="flex flex-col overflow-hidden rounded-2xl border border-line bg-surface">
      <div className="bg-black">
        {o.videoUrl ? (
          <video src={o.videoUrl} controls playsInline preload="metadata" className="mx-auto aspect-[9/16] max-h-[460px] w-full object-contain" />
        ) : (
          <div className="grid aspect-[9/16] max-h-[460px] place-items-center text-[13px] text-faint">Video missing</div>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-3 p-4">
        <div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[15px] font-semibold">{o.group}</span>
            {o.remakes > 0 && <span className="text-[12px] text-warn">remake {o.remakes}</span>}
          </div>
          <div className="mt-0.5 text-[12.5px] text-muted" suppressHydrationWarning>
            {o.slotAt ? <>Slot {formatWhen(o.slotAt)}{late && <span className="text-warn"> · passed, posts 20 min after approval</span>}</> : "No slot"}
          </div>
          <a href={o.refUrl} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-[12.5px] text-faint hover:text-ink">
            {o.ref}{o.handle ? ` · @${o.handle}` : ""} <ExternalLink className="size-3" />
          </a>
        </div>
        <label className="block">
          <span className="mb-1 block text-[12px] text-muted">Title (YouTube)</span>
          <input className="field" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={100} />
        </label>
        <label className="block">
          <span className="mb-1 block text-[12px] text-muted">Caption</span>
          <textarea className="field min-h-[88px]" rows={4} value={caption} onChange={(e) => setCaption(e.target.value)} />
        </label>
        {redo && (
          <label className="block">
            <span className="mb-1 block text-[12px] text-muted">What should change?</span>
            <textarea autoFocus className="field min-h-[72px]" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Her face doesn't match her references in the last shot; the gym is too empty" />
          </label>
        )}
        <div className="mt-auto flex flex-wrap gap-2 pt-1">
          {redo ? (
            <>
              <Button variant="primary" loading={busy === "remake"} disabled={!note.trim() || !!busy} onClick={() => act("remake")}><RotateCw className="size-4" /> Remake it</Button>
              <Button variant="ghost" disabled={!!busy} onClick={() => setRedo(false)}>Back</Button>
            </>
          ) : (
            <>
              <Button variant="primary" loading={busy === "approve"} disabled={!!busy || !o.videoUrl} onClick={() => act("approve")}><Check className="size-4" /> Approve</Button>
              <Button disabled={!!busy} onClick={() => setRedo(true)}><RotateCw className="size-4" /> Remake with a note</Button>
            </>
          )}
        </div>
      </div>
    </article>
  );
}
