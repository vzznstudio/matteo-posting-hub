"use client";

import Link from "next/link";
import { motion } from "motion/react";

const TABS = [["credits", "Credits"], ["posts", "Posting plan"], ["carousels", "Carousels"], ["manual", "Manual"]] as const;

/** The Planner's pages: the videos' credits and posting plan, and the carousels and manual posts, which are planned on their own. */
export function PlannerTabs({ view }: { view: (typeof TABS)[number][0] }) {
  return (
    <div className="flex rounded-full bg-elev p-[3px]">
      {TABS.map(([v, label]) => (
        <Link key={v} href={`/planner/${v}`} aria-current={view === v ? "page" : undefined} className={`relative whitespace-nowrap rounded-full px-2.5 py-1.5 text-[13px] font-medium transition-colors sm:px-4 ${view === v ? "text-ink" : "text-muted hover:text-ink"}`}>
          {view === v && <motion.span layoutId="planner-tab" className="absolute inset-0 rounded-full bg-[#636366]/60 shadow-[0_2px_8px_rgba(0,0,0,0.4)]" transition={{ type: "spring", stiffness: 500, damping: 40 }} />}
          <span className="relative">{label}</span>
        </Link>
      ))}
    </div>
  );
}
