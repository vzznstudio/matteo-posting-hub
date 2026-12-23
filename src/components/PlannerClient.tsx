"use client";

import Link from "next/link";
import { createPortal } from "react-dom";
import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence } from "motion/react";
import type { AccountDTO, FolderDTO, GroupDTO } from "@/lib/types";
import { PLATFORM_LABEL, PLATFORM_ORDER, profileLink } from "@/lib/types";
import {
  CONTENT_TYPES, creditsPerVideo, expectedCredits, folderRank, type RealCost, DAYS, GROUP_COLORS, DEFAULT_ALLOT, fmtMinute, FIRST_MIN, LAST_MIN, LENGTHS, FREQUENCIES, MODELS, type ModelId, type Rates, DEFAULT_RATES, schedule, STEP_MIN, toCsv,
  type Allot, type ContentType, type PlannerConfig,
} from "@/lib/planner";
import type { ExtraDTO, HeldPost } from "@/lib/extrasData";
import { mondayOf } from "@/lib/extras";
import { Check, ChevronDown, ChevronLeft, ChevronRight, Copy, Download, Minus, Plus, SlidersHorizontal } from "lucide-react";
import { api, Avatar, BADGE_BG, Button, Modal, PageHeader, PlatformGlyph, useToast } from "./ui";
import { PlannerTabs } from "./PlannerTabs";

/** One planned channel: a connected account, or a platform the group still has to create. */
type Slot = { key: string; group: GroupDTO; folderId: string; platform: string; account: AccountDTO | null; color: string };

const COLORS = GROUP_COLORS;

type Props = { view: "credits" | "posts"; groups: GroupDTO[]; folders: FolderDTO[]; planner: PlannerConfig; extras: ExtraDTO[]; held: HeldPost[]; real: Record<string, RealCost>; spent: number; today: string };

export function PlannerClient({ view, groups, folders, planner, extras, held, real, spent, today }: Props) {
  const toast = useToast();
  const [cfg, setCfg] = useState(planner);
  const first = useRef(true);

  // Autosave, debounced, so every tap sticks for the next visitor.
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    const t = setTimeout(() => {
      api("/api/planner", { method: "PATCH", json: { rates: cfg.rates, folderIds: cfg.folderIds, allot: cfg.allot } }).catch((e) => toast((e as Error).message, "error"));
    }, 500);
    return () => clearTimeout(t);
  }, [cfg]); // eslint-disable-line react-hooks/exhaustive-deps

  const planFolders = folders.filter((f) => cfg.folderIds.includes(f.id));
  const slots = useMemo<Slot[]>(() => {
    const order = new Map(folders.map((f, i) => [f.id, i]));
    const planGroups = groups
      .filter((g) => g.folderId && cfg.folderIds.includes(g.folderId))
      .sort((a, b) => (order.get(a.folderId!) ?? 0) - (order.get(b.folderId!) ?? 0));
    return planGroups.flatMap((g, gi) =>
      PLATFORM_ORDER.flatMap((platform): Slot[] => {
        const accs = g.accounts.filter((a) => a.platform === platform);
        const base = { group: g, folderId: g.folderId!, platform, color: COLORS[gi % COLORS.length] };
        return accs.length ? accs.map((a) => ({ ...base, key: a.id, account: a })) : [{ ...base, key: `${g.id}:${platform}`, account: null }];
      }),
    );
  }, [groups, folders, cfg.folderIds]);

  const allotOf = (key: string) => cfg.allot[key] ?? DEFAULT_ALLOT;
  // A new type, model or length costs something else: `since` makes the real cost start over from here.
  const changed = (a: Allot, p: Partial<Allot>) => (["type", "model", "length"] as const).some((f) => f in p && p[f] !== a[f]);
  const setAllot = (keys: string[], patch: Partial<Allot>) =>
    setCfg((c) => ({ ...c, allot: { ...c.allot, ...Object.fromEntries(keys.map((k) => {
      const a = c.allot[k] ?? DEFAULT_ALLOT;
      return [k, { ...a, ...patch, ...(changed(a, patch) ? { since: new Date().toISOString() } : {}) }];
    })) } }));

  return (
    <div className="mx-auto max-w-[1120px] px-4 pt-6 pb-16 sm:px-6 md:pt-12">
      <PageHeader
        title="Planner"
        sub={view === "credits" ? "One video per group, posted to all its platforms. What each group costs in Higgsfield credits, at what its videos really cost over the last 30 days." : "The research system's plan: each group posts its weekly videos to all its platforms, 16:00 to 18:00, heavier on Friday to Sunday. Posts you add yourself are under Manual."}
        actions={
          <PlannerTabs view={view} />
        }
      />
      {view === "credits" ? (
        <Credits cfg={{ ...cfg, priority: planner.priority, onlyDays: planner.onlyDays }} setCfg={setCfg} folders={folders} planFolders={planFolders} slots={slots} allotOf={allotOf} setAllot={setAllot} extras={extras} held={held} real={real} spent={spent} today={today} />
      ) : (
        <Posts planFolders={planFolders} slots={slots} allotOf={allotOf} extras={extras} held={held} today={today} />
      )}
    </div>
  );
}

/* ---------- credits ---------- */

// One video per group per post: the same clip goes to all of the group's platforms, so credits
// are counted per group, not per account.
function Credits({ cfg, setCfg, folders, planFolders, slots, allotOf, setAllot, extras, held, real, spent, today }: {
  cfg: PlannerConfig; setCfg: React.Dispatch<React.SetStateAction<PlannerConfig>>; folders: FolderDTO[]; planFolders: FolderDTO[];
  slots: Slot[]; allotOf: (k: string) => Allot; setAllot: (keys: string[], patch: Partial<Allot>) => void;
  extras: ExtraDTO[]; held: HeldPost[]; real: Record<string, RealCost>; spent: number; today: string;
}) {
  const [picking, setPicking] = useState<GroupDTO | null>(null); // group whose model picker is open
  const [pricing, setPricing] = useState(false);
  const groupsOf = (list: Slot[]) => [...new Map(list.map((s) => [s.group.id, s])).values()];
  const allGroups = groupsOf(slots);
  const perVideo = (gid: string) => expectedCredits(allotOf(gid), cfg.rates, real[gid]);
  const weekly = (gid: string) => perVideo(gid) * allotOf(gid).perWeek;
  const videos = (list: Slot[]) => groupsOf(list).reduce((n, s) => n + allotOf(s.group.id).perWeek, 0);
  const sum = (list: Slot[]) => groupsOf(list).reduce((n, s) => n + weekly(s.group.id), 0);
  const month = (w: number) => Math.round((w * 30) / 7);
  const total = sum(slots);
  const toCreate = slots.filter((s) => !s.account).length;
  const hfVideos = videos(slots.filter((s) => allotOf(s.group.id).type === "higgsfield"));
  const nf = (n: number) => n.toLocaleString("en-US");
  // Posts booked on top of the plan: this week's, and those of every later week that has some.
  const cost = (list: ExtraDTO[]) => list.reduce((n, e) => n + (e.fixed ? e.credits : perVideo(e.key)), 0);
  const thisMonday = mondayOf(today);
  const now = extras.filter((e) => mondayOf(e.date) === thisMonday);
  // Planned posts dropped because their day is kept for other folders.
  const heldIn = (monday: string) => held.filter((h) => mondayOf(h.date) === monday && allGroups.some((s) => s.group.id === h.key));
  const off = heldIn(thisMonday);
  const saved = (list: HeldPost[]) => list.reduce((n, h) => n + perVideo(h.key), 0);
  const weekPlan = total - saved(off);
  const keptDays = Object.keys(cfg.onlyDays).filter((d) => d >= today).sort();
  const folderNames = (ids: string[]) => ids.map((id) => folders.find((f) => f.id === id)?.name).filter(Boolean).join(", ");
  const nowVideos = now.filter((e) => !e.shared).length; // one video can go to two groups
  const extraWeeks = [...new Set(extras.map((e) => mondayOf(e.date)))].filter((m) => m >= thisMonday).sort();
  const csvRows = () => [
    ["Folder", "Group", ...PLATFORM_ORDER.map((p) => PLATFORM_LABEL[p]), "Content type", "Model", "Length (s)", "Credits per video", "Videos / week", "Credits / week", "Credits / month", "Extra posts this week", "Credits this week with extras"],
    ...planFolders.flatMap((f) =>
      groupsOf(slots.filter((s) => s.folderId === f.id)).map((s) => {
        const a = allotOf(s.group.id);
        const w = weekly(s.group.id);
        const mine = now.filter((e) => e.key === s.group.id);
        return [f.name, s.group.name, ...PLATFORM_ORDER.map((p) => handleOf(slots, s.group.id, p)), typeLabel(a), modelLabel(a), a.length, perVideo(s.group.id), a.perWeek, w, month(w), mine.length, w + cost(mine)];
      }),
    ),
    ["Total", `${allGroups.length} groups`, "", "", "", "", "", "", "", "", videos(slots), total, month(total), now.length, weekPlan + cost(now)],
  ];

  return (
    <div className="space-y-6">
      <div className="-mt-2 flex justify-end"><Export name="credits-planner.csv" text={() => toCsv(csvRows())} /></div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat label="Credits this week" value={nf(weekPlan + cost(now))} note={now.length || off.length ? `${nf(weekPlan)} planned + ${nf(cost(now))} extra` : `${allGroups.length} groups, no extra posts`} accent />
        <Stat label="Spent this week" value={nf(spent)} note="reported by Claude so far" />
        <Stat label="Credits / month" value={nf(month(total))} note="normal plan, 30 days" />
        <Stat label="Higgsfield videos this week" value={nf(hfVideos - off.length + nowVideos)} note={nowVideos || off.length ? `${nf(hfVideos - off.length)} planned + ${nf(nowVideos)} extra` : "all in the weekly plan"} />
        <Stat label="Accounts" value={`${slots.length - toCreate} live`} note={`${toCreate} still to create`} />
      </div>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-2xl border border-line bg-surface px-4 py-3">
        <button onClick={() => setPricing(true)} className="flex h-8 items-center gap-2 rounded-lg bg-elev2 px-3 text-[12.5px] font-medium text-ink hover:bg-[#3a3a3c]">
          <SlidersHorizontal className="size-3.5" /> Model prices
        </button>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[13px] text-muted">Folders in the plan</span>
          {folders.map((f) => {
            const on = cfg.folderIds.includes(f.id);
            return (
              <button
                key={f.id}
                onClick={() => setCfg((c) => ({ ...c, folderIds: on ? c.folderIds.filter((x) => x !== f.id) : [...c.folderIds, f.id] }))}
                className={`h-8 rounded-full border px-3 text-[12.5px] font-medium transition-colors ${on ? "border-accent bg-accent/15 text-ink" : "border-line text-muted hover:text-ink"}`}
                aria-pressed={on}
              >
                {f.name}
              </button>
            );
          })}
        </div>
      </div>

      {(cfg.priority.length > 0 || keptDays.length > 0) && (
        <div className="space-y-1 rounded-2xl border border-line bg-surface px-4 py-3 text-[13px] text-muted">
          {cfg.priority.length > 0 && <p>Videos are made in this order: <span className="font-medium text-ink">{cfg.priority.map((id) => folderNames([id])).filter(Boolean).join(", then ")}</span>.</p>}
          {keptDays.map((d) => {
            const list = held.filter((h) => h.date === d);
            return <p key={d}><span className="font-medium text-ink">{fmtDate(dateOf(d), { weekday: "short", day: "numeric", month: "short" })}</span> is kept for {folderNames(cfg.onlyDays[d]).replace(/, ([^,]*)$/, " and $1")}{list.length > 0 && `: ${list.length} other ${list.length === 1 ? "post is" : "posts are"} left out, about ${nf(saved(list))} credits saved`}.</p>;
          })}
        </div>
      )}

      {extraWeeks.length > 0 && (
        <section className="overflow-hidden rounded-2xl border border-line bg-surface">
          <div className="border-b border-line bg-elev/60 px-4 py-3">
            <h2 className="text-[17px] font-semibold">Extra posts</h2>
            <p className="text-[12.5px] text-muted">Added on top of the weekly plan. The normal posts stay as they are.</p>
          </div>
          {extraWeeks.map((m) => {
            const list = extras.filter((e) => mondayOf(e.date) === m);
            const base = total - saved(heldIn(m));
            return (
              <div key={m} className="border-b border-line/70 px-4 py-3 last:border-b-0">
                <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <h3 className="text-[14px] font-semibold">{dayText(m)} – {fmtDate(addDays(dateOf(m), 6), { day: "numeric", month: "short" })}{m === thisMonday && <span className="ml-2 text-[12.5px] font-normal text-accent">This week</span>}</h3>
                  <span className="tabular text-[13px] text-muted">{nf(base)} planned + {nf(cost(list))} extra = <b className="text-[14px] text-ink">{nf(base + cost(list))}</b> credits</span>
                </div>
                <ul className="space-y-1">
                  {list.map((e) => (
                    <li key={e.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[13px]">
                      <span className="size-2.5 shrink-0 rounded-full" style={{ background: slots.find((s) => s.group.id === e.key)?.color ?? "#8e8e93" }} />
                      <span className="tabular w-[134px] whitespace-nowrap text-muted">{fmtDate(dateOf(e.date), { weekday: "short", day: "numeric", month: "short" })}, {fmtMinute(e.minute)}</span>
                      <span className="font-medium">{e.group}</span>
                      <span className="text-muted">{e.label}</span>
                      <span className="tabular ml-auto text-muted">{e.shared ? "shared video, no credits" : `${nf(cost([e]))} credits`}</span>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </section>
      )}

      {!planFolders.length && <p className="py-10 text-center text-muted">Pick a folder above to plan its groups.</p>}

      {[...planFolders].sort((a, b) => folderRank(cfg, a.id) - folderRank(cfg, b.id)).map((f) => {
        const fSlots = slots.filter((s) => s.folderId === f.id);
        const fw = sum(fSlots);
        return (
          <section key={f.id} className="overflow-hidden rounded-2xl border border-line bg-surface">
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line bg-elev/60 px-4 py-3">
              <h2 className="text-[17px] font-semibold">{f.name} <span className="text-[13px] font-normal text-muted">{groupsOf(fSlots).length} groups</span></h2>
              <Money week={fw} month={month(fw)} />
            </div>
            {groupsOf(fSlots).map((s) => {
              const g = s.group;
              const a = allotOf(g.id);
              const gSlots = fSlots.filter((x) => x.group.id === g.id);
              const w = weekly(g.id);
              const mine = now.filter((e) => e.key === g.id);
              return (
                <div key={g.id} className="flex flex-wrap items-center gap-x-4 gap-y-2.5 border-b border-line/70 px-4 py-3 last:border-b-0">
                  <div className="flex min-w-[220px] flex-1 items-center gap-3">
                    <span className="size-2.5 shrink-0 rounded-full" style={{ background: s.color }} />
                    <span className="truncate text-[15px] font-semibold">{g.name}</span>
                    <GroupIcons slots={gSlots} />
                  </div>
                  <Seg
                    label={`${g.name}: content type`}
                    options={CONTENT_TYPES.map((t) => ({ value: t.id, label: t.label }))}
                    value={a.type}
                    onChange={(type) => setAllot([g.id], { type: type as ContentType })}
                  />
                  <button
                    onClick={() => setPicking(g)}
                    disabled={a.type !== "higgsfield"}
                    aria-label={`${g.name}: Higgsfield model, ${modelName(a.model)}`}
                    className="flex h-8 items-center gap-1.5 rounded-lg bg-elev2 pr-2 pl-3 text-[12.5px] font-medium text-ink hover:bg-[#3a3a3c] disabled:opacity-35 disabled:hover:bg-elev2"
                  >
                    {modelName(a.model)}
                    <span className="tabular text-muted">· {a.type === "higgsfield" ? perVideo(g.id) : creditsPerVideo({ ...a, type: "higgsfield" }, cfg.rates)}</span>
                    <ChevronDown className="size-3.5 text-muted" />
                  </button>
                  <Seg
                    label={`${g.name}: video length`}
                    options={LENGTHS.map((l) => ({ value: String(l), label: `${l}s` }))}
                    value={String(a.length)}
                    onChange={(l) => setAllot([g.id], { length: Number(l) })}
                  />
                  <Stepper label={`${g.name}: posts a week`} value={a.perWeek} onChange={(perWeek) => setAllot([g.id], { perWeek })} />
                  <div className="ml-auto w-[190px] text-right">
                    <Money week={w} month={month(w)} />
                    {a.type === "higgsfield" && real[g.id] && perVideo(g.id) === real[g.id].credits && <div className="tabular text-[12px] text-faint">real cost: {real[g.id].seconds}s on average</div>}
                    {mine.length > 0 && <div className="tabular text-[12px] text-accent">{mine.length} extra this week, {cost(mine) ? `+${nf(cost(mine))}` : "shared video"}</div>}
                  </div>
                </div>
              );
            })}
          </section>
        );
      })}
      {/* Portal: the page wrapper is transformed, which would pin a fixed dialog to it instead of the screen. */}
      {typeof document !== "undefined" && createPortal(
        <>
      <AnimatePresence>
        {picking && (
          <ModelPicker
            group={picking}
            allot={allotOf(picking.id)}
            rates={cfg.rates}
            now={perVideo(picking.id)}
            onPick={(model) => { setAllot([picking.id], { model }); setPicking(null); }}
            onClose={() => setPicking(null)}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {pricing && <ModelPrices rates={cfg.rates} onChange={(rates) => setCfg((c) => ({ ...c, rates }))} onClose={() => setPricing(false)} />}
      </AnimatePresence>
        </>,
        document.body,
      )}
    </div>
  );
}

/** Every model with what one video costs at this group's length; tap one to use it. */
function ModelPicker({ group, allot, rates, now, onPick, onClose }: { group: GroupDTO; allot: Allot; rates: Rates; now: number; onPick: (m: ModelId) => void; onClose: () => void }) {
  return (
    <Modal title={<>{group.name} <span className="text-[13px] font-normal text-muted">· {allot.length}s video, {allot.perWeek} a week</span></>} onClose={onClose}>
      <div role="radiogroup" aria-label={`${group.name}: Higgsfield model`} className="-mx-2 space-y-1">
        {MODELS.map((m) => {
          const on = m.id === allot.model;
          const one = on ? now : creditsPerVideo({ type: "higgsfield", model: m.id, length: allot.length }, rates); // the one in use at its real cost
          return (
            <button
              key={m.id}
              role="radio"
              aria-checked={on}
              onClick={() => onPick(m.id)}
              className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${on ? "bg-accent/15 ring-1 ring-accent" : "hover:bg-elev"}`}
            >
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-semibold">{m.label}</span>
                <span className="tabular block text-[12px] text-muted">{rates[m.id]} credits per 15 s</span>
              </span>
              <span className="tabular text-right leading-tight">
                <b className="block text-[15px]">{one.toLocaleString("en-US")}</b>
                <span className="text-[11.5px] text-muted">{(one * allot.perWeek).toLocaleString("en-US")} / wk</span>
              </span>
              {on ? <Check className="size-4 text-accent" /> : <span className="size-4" />}
            </button>
          );
        })}
      </div>
    </Modal>
  );
}

/** Credits per 15 s for each model, editable; defaults are the Higgsfield quotes. */
function ModelPrices({ rates, onChange, onClose }: { rates: Rates; onChange: (r: Rates) => void; onClose: () => void }) {
  return (
    <Modal
      title="Model prices"
      onClose={onClose}
      footer={<Button variant="ghost" onClick={() => onChange(DEFAULT_RATES)}>Reset to Higgsfield prices</Button>}
    >
      <p className="mb-3 text-[12.5px] text-muted">Credits for 15 seconds of video. Longer videos scale with length.</p>
      <div className="space-y-2">
        {MODELS.map((m) => (
          <label key={m.id} className="flex items-center gap-3 text-[14px]">
            <span className="flex-1 font-medium">{m.label}</span>
            <input
              type="number"
              inputMode="decimal"
              min={0}
              step={0.5}
              value={rates[m.id]}
              onChange={(e) => onChange({ ...rates, [m.id]: Math.max(0, Math.round((Number(e.target.value) || 0) * 10) / 10) })}
              className="tabular h-9 w-20 rounded-md border border-line bg-elev2 px-2 text-center text-[13.5px] font-semibold text-ink"
              aria-label={`${m.label}: credits per 15 seconds`}
            />
            <span className="w-12 text-[12px] text-muted">/ 15 s</span>
          </label>
        ))}
      </div>
    </Modal>
  );
}

function Money({ week, month }: { week: number; month: number }) {
  return (
    <span className="tabular text-[13px] leading-tight">
      <b className="text-[14px] text-ink">{week.toLocaleString("en-US")}</b> <span className="text-muted">/ wk</span>
      <span className="text-faint"> · {month.toLocaleString("en-US")} / mo</span>
    </span>
  );
}
function Stat({ label, value, note, accent }: { label: string; value: string; note: string; accent?: boolean }) {
  return (
    <div className={`rounded-2xl border px-4 py-3.5 ${accent ? "border-accent/50 bg-accent/10" : "border-line bg-surface"}`}>
      <div className="text-[12px] text-muted">{label}</div>
      <div className="tabular mt-1 text-[26px] leading-none font-semibold tracking-[-0.02em]">{value}</div>
      <div className="mt-1.5 text-[11.5px] text-faint">{note}</div>
    </div>
  );
}

/** Posts a week: minus, a box you can type in, plus. Clamped to FREQUENCIES (0-14). */
function Stepper({ value, onChange, label }: { value: number; onChange: (n: number) => void; label: string }) {
  const min = FREQUENCIES[0], max = FREQUENCIES[FREQUENCIES.length - 1];
  const [draft, setDraft] = useState<string | null>(null);
  const set = (n: number) => { if (Number.isFinite(n)) onChange(Math.min(max, Math.max(min, Math.round(n)))); };
  const btn = "flex size-7 items-center justify-center rounded-md text-[15px] font-semibold text-ink transition-colors hover:bg-[#3a3a3c] disabled:opacity-30";
  return (
    <div role="group" aria-label={label} className="flex h-8 items-center gap-0.5 rounded-lg bg-elev2 px-[2px] text-[12.5px] text-muted">
      <span className="pl-2 pr-1">Posts</span>
      <button className={btn} onClick={() => set(value - 1)} disabled={value <= min} aria-label="One post fewer"><Minus className="size-3.5" /></button>
      <input
        type="text"
        inputMode="numeric"
        value={draft ?? String(value)}
        onChange={(e) => {
          const t = e.target.value.replace(/\D/g, "").slice(0, 2);
          setDraft(t);
          if (t) set(Number(t));
        }}
        onBlur={() => setDraft(null)}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        onFocus={(e) => e.target.select()}
        aria-label={label}
        className="tabular h-7 w-8 rounded-md bg-[#3a3a3c] text-center text-[12.5px] font-semibold text-ink"
      />
      <button className={btn} onClick={() => set(value + 1)} disabled={value >= max} aria-label="One post more"><Plus className="size-3.5" /></button>
      <span className="pr-2 pl-1">/ wk</span>
    </div>
  );
}

function Seg({ options, value, onChange, label }: { options: { value: string; label: string }[]; value: string | null; onChange: (v: string) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex rounded-lg bg-elev2 p-[2px]">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.value)}
            className={`h-7 rounded-md px-2.5 text-[12.5px] font-medium transition-colors ${on ? "bg-[#3a3a3c] text-ink shadow-[0_1px_4px_rgba(0,0,0,0.4)]" : "text-muted hover:text-ink"}`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

function PlannedAvatar({ platform, size = 34 }: { platform: string; size?: number }) {
  return (
    <span className="relative inline-block shrink-0 rounded-full border border-dashed border-line-strong" style={{ width: size, height: size }} title="Not created yet">
      <span className={`absolute -right-0.5 -bottom-0.5 flex size-4 items-center justify-center rounded-full text-white opacity-70 ring-2 ring-bg ${BADGE_BG[platform] ?? "bg-elev2"}`}>
        <PlatformGlyph platform={platform} className="size-[58%]" />
      </span>
    </span>
  );
}

/* ---------- posting plan ---------- */

const ROWS = Array.from({ length: (LAST_MIN - FIRST_MIN) / STEP_MIN + 1 }, (_, i) => FIRST_MIN + i * STEP_MIN);
const START = new Date(2026, 10, 30); // posting starts Mon 30 Nov 2026
const WEEK0 = new Date(2026, 10, 30); // Monday of the first week; weeks run Mon..Sun like the plan (Mon = 0)
const dateOf = (iso: string) => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d); }; // "2026-12-23" as a local day
const isoOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const dayText = (iso: string) => fmtDate(dateOf(iso), { day: "numeric", month: "short" });
const planDay = (d: Date) => (d.getDay() + 6) % 7;
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const fmtDate = (d: Date, o: Intl.DateTimeFormatOptions) => d.toLocaleDateString("en-GB", o);
const EXTRA_RING = "ring-[1.5px] ring-white ring-offset-1 ring-offset-surface";
const WEEKEND = (d: number) => d >= 4; // Fri-Sun


/** Platform icons of a group: filled when the account is live, dashed when it still has to be created. */
function GroupIcons({ slots, size = "size-6" }: { slots: Slot[]; size?: string }) {
  return (
    <span className="flex gap-1">
      {PLATFORM_ORDER.map((p) => {
        const account = slots.find((x) => x.platform === p && x.account)?.account;
        const glyph = <PlatformGlyph platform={p} className="size-[55%]" />;
        if (!account)
          return (
            <span key={p} title={`${PLATFORM_LABEL[p]} · not created yet`} className={`flex ${size} shrink-0 items-center justify-center rounded-full border border-dashed border-line-strong text-faint`}>
              {glyph}
            </span>
          );
        const link = profileLink(account);
        return (
          <a
            key={p}
            href={link.url}
            target="_blank"
            rel="noreferrer"
            title={`${PLATFORM_LABEL[p]} · ${account.handle ?? account.name}${link.direct ? "" : " (search)"}`}
            aria-label={`Open ${account.name} on ${PLATFORM_LABEL[p]}`}
            className={`flex ${size} shrink-0 items-center justify-center rounded-full text-white transition-transform hover:scale-110 active:scale-95 ${BADGE_BG[p]}`}
          >
            {glyph}
          </a>
        );
      })}
    </span>
  );
}

const typeLabel = (a: Allot) => CONTENT_TYPES.find((t) => t.id === a.type)?.label ?? a.type;
const modelName = (id: ModelId) => MODELS.find((m) => m.id === id)?.label ?? id;
const modelLabel = (a: Allot) => (a.type === "higgsfield" ? modelName(a.model) : "");
/** The account a group posts to on a platform, as a handle; "not created yet" when it has none. */
const handleOf = (slots: Slot[], gid: string, p: string) => {
  const a = slots.find((s) => s.group.id === gid && s.platform === p)?.account;
  return a ? (a.handle ?? a.name) : "not created yet";
};

/** Copy the current view (to paste into Claude) or download it as a file; CSV or JSON by `name`'s extension. */
function Export({ name, text }: { name: string; text: () => string }) {
  const toast = useToast();
  const json = name.endsWith(".json");
  const kind = json ? "JSON" : "CSV";
  return (
    <span className="flex gap-1.5">
      <Button
        size="sm"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text());
            toast(`${kind} copied`);
          } catch {
            toast("The browser blocked copying. Use Download.", "error");
          }
        }}
      >
        <Copy className="size-3.5" /> Copy {kind}
      </Button>
      <Button
        size="sm"
        onClick={() => {
          const url = URL.createObjectURL(new Blob([json ? text() : "﻿" + text()], { type: json ? "application/json" : "text/csv;charset=utf-8" }));
          const a = document.createElement("a");
          a.href = url;
          a.download = name;
          a.click();
          URL.revokeObjectURL(url);
        }}
      >
        <Download className="size-3.5" /> Download
      </Button>
    </span>
  );
}

// One dot = one video, posted to all of the group's platforms at once.
function Posts({ planFolders, slots, allotOf, extras: allExtras, held, today }: { planFolders: FolderDTO[]; slots: Slot[]; allotOf: (k: string) => Allot; extras: ExtraDTO[]; held: HeldPost[]; today: string }) {
  // Multi-select: no folder/group picked means everything is lit.
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [pickedGroups, setPickedGroups] = useState<Set<string>>(new Set());
  const [view, setView] = useState<"week" | "month">("week");
  const [weekStart, setWeekStart] = useState(() => dateOf(mondayOf(today)));
  const [month, setMonth] = useState(() => dateOf(today));
  const toggle = (set: Set<string>, id: string) => { const n = new Set(set); if (!n.delete(id)) n.add(id); return n; };
  // Manual groups are posted by hand and 0-a-week groups are paused, so both stay out of the plan.
  const manual = new Set(slots.filter((s) => allotOf(s.group.id).type === "manual" || !allotOf(s.group.id).perWeek).map((s) => s.group.id));
  const manualKey = [...manual].join();
  const groups = useMemo(
    () => [...new Map(slots.filter((s) => !manual.has(s.group.id)).map((s) => [s.group.id, s])).values()],
    [slots, manualKey], // eslint-disable-line react-hooks/exhaustive-deps
  );
  slots = slots.filter((s) => !manual.has(s.group.id));
  // Posts booked on top of the plan, on their real dates.
  const extras = allExtras.filter((e) => groups.some((s) => s.group.id === e.key));
  const byKey = useMemo(() => new Map(groups.map((s) => [s.group.id, s])), [groups]);
  const freqKey = groups.map((s) => allotOf(s.group.id).perWeek).join();
  const plan = useMemo(
    () => schedule(groups.map((s) => s.group.id), (id) => allotOf(id).perWeek),
    [groups, freqKey], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const isHeld = (p: { key: string; minute: number }, date: string) => held.some((h) => h.date === date && h.key === p.key && h.minute === p.minute);
  const weekPlan = useMemo(() => plan.filter((p) => !isHeld(p, isoOf(addDays(weekStart, p.day)))), [plan, held, weekStart]); // eslint-disable-line react-hooks/exhaustive-deps
  const cells = useMemo(() => {
    const m = new Map<string, Slot[]>();
    for (const p of weekPlan) {
      const k = `${p.day}-${p.minute}`;
      m.set(k, [...(m.get(k) ?? []), byKey.get(p.key)!]);
    }
    return m;
  }, [weekPlan, byKey]);

  const on = (s: Slot) => (!picked.size || picked.has(s.folderId)) && (!pickedGroups.size || pickedGroups.has(s.group.id));
  const groupsShown = groups.filter((s) => !picked.size || picked.has(s.folderId));
  const live = (d: number) => view === "month" || addDays(weekStart, d) >= START; // no posts before the start day
  const weekExtras = extras.filter((e) => mondayOf(e.date) === isoOf(weekStart));
  const litExtras = weekExtras.filter((e) => on(byKey.get(e.key)!));
  // Extras can sit outside the plan's hours or between its rows: each such time gets its own row.
  const rows = [...new Set([...ROWS, ...weekExtras.map((e) => e.minute)])].sort((a, b) => a - b);
  const perDay = DAYS.map((_, d) => (live(d) ? weekPlan.filter((p) => p.day === d && on(byKey.get(p.key)!)).length : 0) + litExtras.filter((e) => e.day === d).length);
  const weekTotal = perDay.reduce((a, b) => a + b, 0) - litExtras.length; // the plan's own posts
  const fullWeek = plan.filter((p) => on(byKey.get(p.key)!)).length; // a normal week; the first one loses Mon 30 Nov
  const left = plan.filter((p) => on(byKey.get(p.key)!)).length - weekPlan.filter((p) => on(byKey.get(p.key)!)).length;
  const lit = groups.filter(on);
  // e.g. "6 groups × 7 posts + 2 groups × 5 posts"
  const byFreq = new Map<number, number>();
  lit.forEach((s) => byFreq.set(allotOf(s.group.id).perWeek, (byFreq.get(allotOf(s.group.id).perWeek) ?? 0) + 1));
  const breakdown = [...byFreq].sort((a, b) => b[0] - a[0]).map(([f, n]) => `${n} ${n === 1 ? "group" : "groups"} × ${f} posts`).join(" + ") || "0 groups";
  const litAccounts = slots.filter(on);
  const folderName = (id: string) => planFolders.find((f) => f.id === id)?.name ?? "";
  // What's lit is what gets exported: per group, the accounts it posts to and its week by day and time.
  const planJson = () =>
    JSON.stringify(
      {
        startDate: "2026-12-01",
        note: "Every group posts each video to all of its accounts at once. The week repeats; nothing is posted before startDate. extraPosts are one-off posts on top of it, at Italy time.",
        groups: lit.map((s) => {
          const a = allotOf(s.group.id);
          return {
            folder: folderName(s.folderId),
            group: s.group.name,
            contentType: typeLabel(a),
            ...(a.type === "higgsfield" && { model: modelLabel(a) }),
            lengthSeconds: a.length,
            postsPerWeek: a.perWeek,
            accounts: Object.fromEntries(PLATFORM_ORDER.map((pf) => [PLATFORM_LABEL[pf], handleOf(slots, s.group.id, pf)])),
            week: Object.fromEntries(DAYS.map((d, i) => [d, plan.filter((p) => p.key === s.group.id && p.day === i).map((p) => fmtMinute(p.minute))])),
            extraPosts: extras.filter((e) => e.key === s.group.id && e.date >= today).map((e) => ({ date: e.date, time: fmtMinute(e.minute), reel: e.label })),
          };
        }),
      },
      null,
      2,
    );
  const chip = (active: boolean) => `flex h-8 items-center gap-2 rounded-full border px-3 text-[12.5px] font-medium transition-colors ${active ? "border-accent bg-accent/15 text-ink" : "border-line text-muted hover:text-ink"}`;

  if (!slots.length) return <p className="py-10 text-center text-muted">No folders in the plan yet. Pick them on the <Link href="/planner/credits" className="text-accent">Credits</Link> page.</p>;

  return (
    <div className="space-y-5">
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="ml-auto order-last"><Export name="posting-plan.json" text={planJson} /></span>
          <button className={chip(!picked.size && !pickedGroups.size)} onClick={() => { setPicked(new Set()); setPickedGroups(new Set()); }}>All</button>
          {planFolders.map((f) => (
            <button
              key={f.id}
              className={chip(picked.has(f.id))}
              aria-pressed={picked.has(f.id)}
              onClick={() => {
                // Dropping a folder also drops its picked groups.
                if (picked.has(f.id)) setPickedGroups((g) => new Set([...g].filter((id) => !groups.some((s) => s.group.id === id && s.folderId === f.id))));
                setPicked((p) => toggle(p, f.id));
              }}
            >
              {f.name}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {groupsShown.map((s) => (
            <button key={s.group.id} className={chip(pickedGroups.has(s.group.id))} onClick={() => setPickedGroups((g) => toggle(g, s.group.id))} aria-pressed={pickedGroups.has(s.group.id)}>
              <span className="size-2.5 rounded-full" style={{ background: s.color }} />
              {s.group.name}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div role="tablist" aria-label="View" className="flex rounded-lg bg-elev p-0.5">
          {(["week", "month"] as const).map((v) => (
            <button
              key={v}
              role="tab"
              aria-selected={view === v}
              onClick={() => setView(v)}
              className={`h-8 rounded-md px-3.5 text-[12.5px] font-medium ${view === v ? "bg-elev2 text-ink" : "text-muted hover:text-ink"}`}
            >
              {v === "week" ? "Weekly" : "Monthly"}
            </button>
          ))}
        </div>
        <span className="ml-auto flex items-center gap-1">
          <button
            aria-label={view === "week" ? "Previous week" : "Previous month"}
            disabled={view === "week" ? weekStart <= WEEK0 : month.getFullYear() * 12 + month.getMonth() <= START.getFullYear() * 12 + START.getMonth()}
            onClick={() => (view === "week" ? setWeekStart(addDays(weekStart, -7)) : setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1)))}
            className="flex size-8 items-center justify-center rounded-lg text-muted hover:bg-elev hover:text-ink disabled:opacity-30 disabled:hover:bg-transparent"
          >
            <ChevronLeft className="size-4" />
          </button>
          <span className="tabular min-w-[150px] text-center text-[13.5px] font-semibold">
            {view === "week"
              ? `${fmtDate(weekStart, { day: "numeric", month: "short" })} – ${fmtDate(addDays(weekStart, 6), { day: "numeric", month: "short", year: "numeric" })}`
              : fmtDate(month, { month: "long", year: "numeric" })}
          </span>
          <button
            aria-label={view === "week" ? "Next week" : "Next month"}
            onClick={() => (view === "week" ? setWeekStart(addDays(weekStart, 7)) : setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1)))}
            className="flex size-8 items-center justify-center rounded-lg text-muted hover:bg-elev hover:text-ink"
          >
            <ChevronRight className="size-4" />
          </button>
        </span>
      </div>

      {view === "month" ? <MonthView month={month} plan={plan} extras={extras} isHeld={isHeld} byKey={byKey} on={on} /> : (
      <div className="overflow-x-auto rounded-2xl border border-line bg-surface">
        <div className="grid min-w-[680px] grid-cols-[48px_repeat(7,minmax(0,1fr))]">
          <div className="sticky left-0 bg-surface" />
          {DAYS.map((_, d) => (
            <div key={d} className={`border-l border-line px-2 py-2.5 text-center ${WEEKEND(d) ? "bg-accent/[0.06]" : ""} ${live(d) ? "" : "opacity-35"}`}>
              <div className="text-[13px] font-semibold">{DAYS[d]}</div>
              <div className="tabular text-[11.5px] text-muted">{fmtDate(addDays(weekStart, d), { day: "numeric", month: "short" })}</div>
            </div>
          ))}
          {rows.map((m) => (
            <Row key={m} m={m} cells={cells} extras={weekExtras.filter((e) => e.minute === m)} byKey={byKey} on={on} live={live} />
          ))}
          <div className="sticky left-0 border-t border-line bg-surface pt-2.5 pr-2 text-right text-[11px] font-semibold text-muted">Total</div>
          {DAYS.map((_, d) => (
            <div key={d} className={`border-t border-l border-line px-2 py-2 text-center ${WEEKEND(d) ? "bg-accent/[0.06]" : ""}`}>
              <b className="tabular text-[16px]">{perDay[d]}</b> <span className="text-[11.5px] text-muted">posts</span>
            </div>
          ))}
          <div className="col-span-8 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-t border-line bg-elev/60 px-4 py-3">
            <span className="text-[13px] font-semibold">Week total</span>
            <span className="tabular text-[13px] text-muted">
              <b className="text-[18px] text-ink">{fullWeek - left + litExtras.length}</b> posts = {breakdown}
              {left > 0 && <span className="text-ink"> − {left} left out</span>}
              {litExtras.length > 0 && <span className="text-ink"> + {litExtras.length} extra</span>}
              {weekTotal !== fullWeek - left && <span className="text-ink"> · this week {weekTotal}, posting starts Mon 30 Nov</span>}
              <span className="text-faint"> · each to all platforms: {litAccounts.length} accounts ({litAccounts.filter((s) => s.account).length} live, {litAccounts.filter((s) => !s.account).length} to create)</span>
            </span>
          </div>
        </div>
      </div>
      )}

      <p className="text-[12px] text-muted">Posting starts Monday 30 November 2026. Each dot is one video posted to all of the group&rsquo;s platforms at once. Groups set to Manual are left out. Colour = group. A dot with a white ring is an extra post, added on top of the plan for that date only. A day kept for some folders leaves the others out. Tap folders, then groups (as many as you like) to light up only their posts.</p>

      {[...pickedGroups].filter((id) => groupsShown.some((s) => s.group.id === id)).map((id) => (
        <GroupWeek key={id} slots={slots.filter((s) => s.group.id === id)} plan={(view === "week" ? weekPlan : plan).filter((p) => p.key === id)} extras={view === "week" ? weekExtras.filter((e) => e.key === id) : []} allot={allotOf(id)} />
      ))}
    </div>
  );
}

function Row({ m, cells, extras, byKey, on, live }: { m: number; cells: Map<string, Slot[]>; extras: ExtraDTO[]; byKey: Map<string, Slot>; on: (s: Slot) => boolean; live: (d: number) => boolean }) {
  return (
    <>
      <div className="sticky left-0 border-t border-line/60 bg-surface pt-1 pr-2 text-right text-[11px] text-faint tabular">{m % 60 === 0 || extras.length ? fmtMinute(m) : ""}</div>
      {DAYS.map((_, i) => (
        <div key={i} className={`flex min-h-[28px] flex-wrap content-start gap-[5px] border-t border-l border-line/60 px-1.5 py-[7px] ${WEEKEND(i) ? "bg-accent/[0.06]" : ""}`}>
          {(live(i) ? (cells.get(`${i}-${m}`) ?? []) : []).map((s) => {
            const lit = on(s);
            return (
              <span
                key={s.group.id}
                title={`${s.group.name} · ${DAYS[i]} ${fmtMinute(m)} · all platforms`}
                className="size-[12px] rounded-full transition-[opacity,transform] duration-300"
                style={{ background: s.color, opacity: lit ? 1 : 0.1, transform: lit ? "scale(1)" : "scale(0.8)" }}
              />
            );
          })}
          {extras.filter((e) => e.day === i).map((e) => {
            const s = byKey.get(e.key)!;
            const lit = on(s);
            return (
              <span
                key={e.id}
                title={`${s.group.name} · ${DAYS[i]} ${fmtMinute(m)} · extra post${e.label ? ` · ${e.label}` : ""}`}
                className={`size-[12px] rounded-full transition-[opacity,transform] duration-300 ${EXTRA_RING}`}
                style={{ background: s.color, opacity: lit ? 1 : 0.1, transform: lit ? "scale(1)" : "scale(0.8)" }}
              />
            );
          })}
        </div>
      ))}
    </>
  );
}

/** Calendar month, weeks Mon..Sun: each day shows a dot per lit post (the weekly plan repeats), extras ringed. Nothing before START. */
function MonthView({ month, plan, extras, isHeld, byKey, on }: { month: Date; isHeld: (p: { key: string; minute: number }, date: string) => boolean; plan: { key: string; day: number; minute: number }[]; extras: ExtraDTO[]; byKey: Map<string, Slot>; on: (s: Slot) => boolean }) {
  const y = month.getFullYear(), mo = month.getMonth();
  const lead = planDay(new Date(y, mo, 1)); // blank cells before the 1st
  const dates = Array.from({ length: new Date(y, mo + 1, 0).getDate() }, (_, i) => new Date(y, mo, i + 1));
  const byDay = DAYS.map((_, d) => plan.filter((p) => p.day === d && on(byKey.get(p.key)!)).sort((a, b) => a.minute - b.minute));
  const postsOn = (d: Date): { key: string; minute: number; label?: string; extra?: boolean }[] =>
    d < START ? [] : [...byDay[planDay(d)].filter((p) => !isHeld(p, isoOf(d))), ...extras.filter((e) => e.date === isoOf(d) && on(byKey.get(e.key)!)).map((e) => ({ ...e, extra: true }))].sort((a, b) => a.minute - b.minute);
  const extraTotal = dates.reduce((n, d) => n + postsOn(d).filter((p) => p.extra).length, 0);
  const total = dates.reduce((n, d) => n + postsOn(d).length, 0);
  const cell = "border-t border-l border-line/60 [&:nth-child(7n+1)]:border-l-0";
  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-surface">
      <div className="grid grid-cols-7">
        {DAYS.map((_, d) => (
          <div key={d} className={`border-l border-line py-2 text-center text-[12.5px] font-semibold first:border-l-0 ${WEEKEND(d) ? "bg-accent/[0.06]" : ""}`}>{DAYS[d]}</div>
        ))}
        {Array.from({ length: lead }, (_, i) => <div key={`b${i}`} className={`${cell} bg-elev/30`} />)}
        {dates.map((d) => {
          const posts = postsOn(d);
          return (
            <div key={d.getDate()} className={`${cell} min-h-[84px] p-1.5 ${d < START ? "opacity-35" : ""} ${WEEKEND(planDay(d)) ? "bg-accent/[0.06]" : ""}`}>
              <div className="mb-1 flex items-baseline justify-between gap-1">
                <span className={`tabular text-[13px] font-semibold ${d.getTime() === START.getTime() ? "text-accent" : ""}`}>{d.getDate()}</span>
                {posts.length > 0 && <span className="tabular text-[10.5px] text-muted">{posts.length}</span>}
              </div>
              <div className="flex flex-wrap gap-[3px]">
                {posts.map((p) => {
                  const s = byKey.get(p.key)!;
                  return <span key={`${p.key}-${p.minute}-${p.extra ? "x" : ""}`} title={`${s.group.name} · ${fmtMinute(p.minute)}${p.extra ? ` · extra post${p.label ? ` · ${p.label}` : ""}` : ""}`} className={`size-[7px] rounded-full sm:size-[9px] ${p.extra ? EXTRA_RING : ""}`} style={{ background: s.color }} />;
                })}
              </div>
            </div>
          );
        })}
      </div>
      <div className="flex items-baseline justify-between gap-4 border-t border-line bg-elev/60 px-4 py-3">
        <span className="text-[13px] font-semibold">Month total</span>
        <span className="tabular text-[13px] text-muted"><b className="text-[18px] text-ink">{total}</b> posts{extraTotal > 0 && `, ${extraTotal} of them extra`}</span>
      </div>
    </div>
  );
}

/** The selected group's week: day by day, when its video goes out to all its platforms. */
function GroupWeek({ slots, plan, extras, allot }: { slots: Slot[]; plan: { day: number; minute: number }[]; extras: ExtraDTO[]; allot: Allot }) {
  const label = [typeLabel(allot), modelLabel(allot), `${allot.length}s`].filter(Boolean).join(" · ");
  return (
    <div className="rounded-2xl border border-line bg-surface p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2.5">
        <span className="size-2.5 rounded-full" style={{ background: slots[0]?.color }} />
        <h3 className="text-[15px] font-semibold">{slots[0]?.group.name} this week</h3>
        <span className="text-[12.5px] text-muted">{plan.length + extras.length} videos{extras.length > 0 && ` (${extras.length} extra)`} · {label}</span>
        <span className="ml-auto"><GroupIcons slots={slots} /></span>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7">
        {DAYS.map((_, i) => {
          const day = [...plan.map((p) => ({ ...p, extra: false })), ...extras.map((e) => ({ day: e.day, minute: e.minute, extra: true }))].filter((p) => p.day === i).sort((a, b) => a.minute - b.minute);
          return (
            <div key={i} className={`rounded-xl px-3 py-2.5 ${day.length ? "bg-elev" : "bg-elev/40"}`}>
              <div className="mb-1 text-[12.5px] font-semibold">{DAYS[i]}</div>
              {day.length ? (
                day.map((p, n) => <div key={n} className="tabular py-0.5 text-[14px] font-medium">{fmtMinute(p.minute)}{p.extra && <span className="ml-1.5 text-[11.5px] text-accent">extra</span>}</div>)
              ) : (
                <div className="text-[12px] text-faint">Rest day</div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
