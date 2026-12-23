"use client";

import Link from "next/link";
import { useState } from "react";
import { ChevronLeft, ChevronRight, Folder } from "lucide-react";
import { mondayOf } from "@/lib/extras";
import type { getManualPosts } from "@/lib/manualPosts";
import { DAYS, fmtMinute } from "@/lib/planner";
import { niceDay, shiftDay } from "./CarouselPlanner";
import { PlannerTabs } from "./PlannerTabs";
import { PageHeader, STATUS_STYLE } from "./ui";

const STATE: typeof STATUS_STYLE = { ...STATUS_STYLE, waiting: { label: "Booking", dot: "bg-faint", text: "text-muted" } };
const every = (min: number) => (min % 1440 === 0 ? (min === 1440 ? "day" : `${min / 1440} days`) : min % 60 === 0 ? (min === 60 ? "hour" : `${min / 60} hours`) : `${min} minutes`);
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** The manual posts' own week, apart from the research system's plan: read only, posts are changed in the Queue. */
export function ManualPlanner({ posts, folders, today }: Awaited<ReturnType<typeof getManualPosts>>) {
  const [monday, setMonday] = useState(mondayOf(today));
  const [only, setOnly] = useState<string | null>(null);
  const end = shiftDay(monday, 6);
  const week = posts.filter((p) => p.date >= monday && p.date <= end);
  const groups = [...new Map(week.map((p) => [p.groupId, p.group]))].sort((a, b) => a[1].localeCompare(b[1]));
  const picked = groups.some(([id]) => id === only) ? only : null; // a page without posts this week can't stay picked
  const shown = week.filter((p) => !picked || p.groupId === picked);
  const next = posts.find((p) => p.date > end), before = posts.findLast((p) => p.date < monday);
  const nav = "flex size-8 items-center justify-center rounded-lg text-muted hover:bg-elev hover:text-ink";
  const chip = (on: boolean) => `rounded-full border px-3 py-1 text-[13px] font-medium transition-colors ${on ? "border-accent bg-accent/15 text-ink" : "border-line text-muted hover:text-ink"}`;
  return (
    <div className="mx-auto max-w-[1120px] px-4 pt-6 pb-16 sm:px-6 md:pt-12">
      <PageHeader
        title="Planner"
        sub="Posts you add yourself: made on the Create page, asked for in chat, or from a Google Drive folder. They're apart from the research system's plan and its credits."
        actions={<PlannerTabs view="manual" />}
      />
      {folders.length > 0 && (
        <ul className="mb-4 divide-y divide-line rounded-2xl border border-line bg-surface">
          {folders.map((f) => (
            <li key={f.plan} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-4 py-3 text-[13px]">
              <Folder className="size-4 shrink-0 text-muted" aria-hidden />
              <span className="font-semibold">{f.name || "Drive folder"}</span>
              <span className="text-muted">{f.group} · {count(f.reels, "reel")}, one every {every(f.everyMinutes)}, {niceDay(f.from)} to {niceDay(f.to)}</span>
              <span className="text-faint sm:ml-auto">{f.waiting > 0 ? `${f.reels - f.waiting} of ${f.reels} booked so far · ` : ""}Plan {f.plan}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px] text-muted">
        <span className="tabular"><b className="text-[15px] text-ink">{shown.length}</b> {shown.length === 1 ? "post" : "posts"} this week</span>
        <Link href="/queue" className="text-accent">Change them in the Queue</Link>
        <span className="ml-auto flex items-center gap-1">
          <button aria-label="Previous week" onClick={() => setMonday(shiftDay(monday, -7))} className={nav}><ChevronLeft className="size-4" /></button>
          <span className="tabular min-w-[130px] text-center text-[13.5px] font-semibold text-ink">{niceDay(monday)} – {niceDay(end)}</span>
          <button aria-label="Next week" onClick={() => setMonday(shiftDay(monday, 7))} className={nav}><ChevronRight className="size-4" /></button>
        </span>
      </div>
      {groups.length > 1 && (
        <div role="group" aria-label="Which page to show" className="mb-4 flex flex-wrap gap-2">
          <button type="button" aria-pressed={!picked} onClick={() => setOnly(null)} className={chip(!picked)}>All</button>
          {groups.map(([id, name]) => <button key={id} type="button" aria-pressed={picked === id} onClick={() => setOnly(id)} className={chip(picked === id)}>{name}</button>)}
        </div>
      )}
      {!week.length ? (
        <div className="rounded-2xl border border-line bg-surface p-5 text-[14px] text-muted">
          No manual posts in this week.
          {next && <button type="button" onClick={() => setMonday(mondayOf(next.date))} className="ml-2 text-accent">Next: {niceDay(next.date)}</button>}
          {before && <button type="button" onClick={() => setMonday(mondayOf(before.date))} className="ml-2 text-accent">Last: {niceDay(before.date)}</button>}
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 xl:gap-2">
          {DAYS.map((name, i) => {
            const date = shiftDay(monday, i), rows = shown.filter((p) => p.date === date);
            return (
              <section key={date} className={`min-w-0 rounded-2xl border bg-surface p-3 ${date === today ? "border-accent/50" : "border-line"}`}>
                <h2 className="mb-2 flex items-baseline gap-1 text-[13px] font-semibold">{name} <span className="font-normal text-muted">{niceDay(date)}</span>{rows.length > 0 && <span className="tabular ml-auto font-normal text-faint">{rows.length}</span>}</h2>
                {!rows.length && <p className="text-[12px] text-faint">No posts</p>}
                <ul className="space-y-2.5">
                  {rows.map((p) => {
                    const s = STATE[p.status] ?? STATE.scheduled;
                    return (
                      <li key={p.id} className="min-w-0">
                        <div className="truncate text-[13px] font-medium"><span className="tabular">{fmtMinute(p.minute)}</span> <span className="font-normal text-muted" title={p.group}>{p.group}</span></div>
                        <div className="line-clamp-2 text-[12.5px] leading-snug break-words" title={p.title}>{p.title}</div>
                        <div className={`flex items-center gap-1.5 whitespace-nowrap text-[12px] ${s.text}`}><span className={`size-1.5 shrink-0 rounded-full ${s.dot}`} />{s.label}{p.plan !== null && <span className="text-faint">· plan {p.plan}</span>}</div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
      )}
      <p className="mt-4 text-[12px] text-muted">Times are Italian time. Paused posts and drafts aren&rsquo;t shown.</p>
    </div>
  );
}
