"use client";

import Link from "next/link";
import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { getCarousels } from "@/lib/carousels";
import { dayMinutes } from "@/lib/carouselPlan";
import { isoDay, mondayOf } from "@/lib/extras";
import { localDate } from "@/lib/pipeline";
import { DAYS, fmtMinute } from "@/lib/planner";
import { PageHeader, STATUS_STYLE } from "./ui";
import { PlannerTabs } from "./PlannerTabs";

type Props = Awaited<ReturnType<typeof getCarousels>> & { now: string; today: string };

const STATE: Record<string, { label: string; dot: string; text: string }> = {
  ...STATUS_STYLE,
  published: { ...STATUS_STYLE.published, label: "Posted" },
  queued: { label: "Waiting to be made", dot: "bg-faint", text: "text-muted" },
  making: { label: "Being made", dot: "bg-accent", text: "text-accent" },
  review: { label: "Needs a yes", dot: "bg-warn", text: "text-warn" },
  rejected: { label: "Not used", dot: "bg-line-strong", text: "text-faint" },
  open: { label: "Not made yet", dot: "bg-line-strong", text: "text-faint" },
  off: { label: "Not planned", dot: "bg-line-strong", text: "text-faint" },
};
export const shiftDay = (iso: string, n: number) => { const [y, m, d] = iso.split("-").map(Number); return isoDay(y, m, d + n); };
export const niceDay = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "short" });

/** The carousels' own week, apart from the videos: read only, settings and approval are on the Carousels page. */
export function CarouselPlanner({ config: c, timezone: tz, list, now, today }: Props) {
  const [monday, setMonday] = useState(mondayOf(today));
  const nowMin = localDate(new Date(now), tz).minute;
  const items = list.map((x) => {
    const l = localDate(new Date(x.slotAt), tz);
    return { x, date: isoDay(l.y, l.m, l.d), minute: l.minute };
  });
  const days = DAYS.map((name, i) => {
    const date = shiftDay(monday, i);
    const made = items.filter((r) => r.date === date).map((r) => ({
      id: r.x.id, minute: r.minute, state: r.x.status === "scheduled" ? r.x.postStatus ?? "scheduled" : r.x.status, hook: r.x.hookEn || r.x.topic,
    }));
    // The day's usual times nothing sits on yet: only the ones still ahead.
    const open = dayMinutes(c).filter((m) => (date > today || (date === today && m > nowMin)) && !made.some((r) => r.minute === m))
      .map((m) => ({ id: `${date}-${m}`, minute: m, state: c.on ? "open" : "off", hook: "" }));
    return { name, date, rows: [...made, ...open].sort((a, b) => a.minute - b.minute) };
  });
  const nav = "flex size-8 items-center justify-center rounded-lg text-muted hover:bg-elev hover:text-ink";
  return (
    <div className="mx-auto max-w-[1120px] px-4 pt-6 pb-16 sm:px-6 md:pt-12">
      <PageHeader
        title="Planner"
        sub={`Carousels are planned on their own: ${c.perDay} a day, each in English and ${c.gapMin} minutes later in Italian. They use no Higgsfield credits and aren't in the video plan.`}
        actions={<PlannerTabs view="carousels" />}
      />
      <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px] text-muted">
        <span className="tabular"><b className="text-[15px] text-ink">{c.perDay}</b> carousels a day, <b className="text-[15px] text-ink">{c.perDay * 2}</b> posts</span>
        {!c.on && <span className="text-warn">Carousels are switched off, so nothing is made or posted.</span>}
        <Link href="/carousels" className="text-accent">Settings and approval</Link>
        <span className="ml-auto flex items-center gap-1">
          <button aria-label="Previous week" onClick={() => setMonday(shiftDay(monday, -7))} className={nav}><ChevronLeft className="size-4" /></button>
          <span className="tabular min-w-[130px] text-center text-[13.5px] font-semibold text-ink">{niceDay(monday)} – {niceDay(shiftDay(monday, 6))}</span>
          <button aria-label="Next week" onClick={() => setMonday(shiftDay(monday, 7))} className={nav}><ChevronRight className="size-4" /></button>
        </span>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 xl:gap-2">
        {days.map((d) => (
          <section key={d.date} className={`min-w-0 rounded-2xl border bg-surface p-3 ${d.date === today ? "border-accent/50" : "border-line"}`}>
            <h2 className="mb-2 text-[13px] font-semibold">{d.name} <span className="font-normal text-muted">{niceDay(d.date)}</span></h2>
            {!d.rows.length && <p className="text-[12px] text-faint">{d.date < today ? "Nothing was planned" : "Nothing left today"}</p>}
            <ul className="space-y-2.5">
              {d.rows.map((r) => {
                const s = STATE[r.state] ?? STATE.queued;
                return (
                  <li key={r.id} className="min-w-0">
                    <div className="tabular text-[13px] font-medium" title={`English ${fmtMinute(r.minute)}, Italian ${fmtMinute(r.minute + c.gapMin)}`}>{fmtMinute(r.minute)} <span className="font-normal text-faint">EN · {fmtMinute(r.minute + c.gapMin)} IT</span></div>
                    {r.hook && <div className="line-clamp-2 text-[12.5px] leading-snug">{r.hook}</div>}
                    <div className={`flex items-center gap-1.5 text-[12px] ${s.text}`}><span className={`size-1.5 shrink-0 rounded-full ${s.dot}`} />{s.label}</div>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
      <p className="mt-4 text-[12px] text-muted">Times are Italian time. A day&rsquo;s carousels are chosen from 20:00 the evening before.{c.review && " While one still waits for your yes, no new day is started."}</p>
    </div>
  );
}
