"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "motion/react";
import type { AccountDTO, FolderDTO, GroupDTO } from "@/lib/types";
import { PLATFORM_LABEL, PLATFORM_ORDER } from "@/lib/types";
import {
  CONTENT_TYPES, creditsPerVideo, DAYS, DEFAULT_ALLOT, fmtMinute, FIRST_MIN, LAST_MIN, LENGTHS, POSTS_PER_WEEK, schedule, STEP_MIN,
  type Allot, type ContentType, type PlannerConfig,
} from "@/lib/planner";
import { api, Avatar, BADGE_BG, PageHeader, PlatformGlyph, useToast } from "./ui";

/** One planned channel: a connected account, or a platform the group still has to create. */
type Slot = { key: string; group: GroupDTO; folderId: string; platform: string; account: AccountDTO | null; color: string };

// Distinct on black; one per group, in group order.
const COLORS = ["#ff6b6b", "#ffa94d", "#ffd43b", "#69db7c", "#38d9a9", "#4dabf7", "#9775fa", "#f783ac", "#a9e34b", "#66d9e8", "#e599f7", "#ffc078"];

type Props = { view: "credits" | "posts"; groups: GroupDTO[]; folders: FolderDTO[]; planner: PlannerConfig };

export function PlannerClient({ view, groups, folders, planner }: Props) {
  const toast = useToast();
  const [cfg, setCfg] = useState(planner);
  const first = useRef(true);

  // Autosave, debounced, so every tap sticks for the next visitor.
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    const t = setTimeout(() => {
      api("/api/planner", { method: "PATCH", json: cfg }).catch((e) => toast((e as Error).message, "error"));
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
  const setAllot = (keys: string[], patch: Partial<Allot>) =>
    setCfg((c) => ({ ...c, allot: { ...c.allot, ...Object.fromEntries(keys.map((k) => [k, { ...(c.allot[k] ?? DEFAULT_ALLOT), ...patch }])) } }));

  return (
    <div className="mx-auto max-w-[1120px] px-4 pt-6 pb-16 sm:px-6 md:pt-12">
      <PageHeader
        title="Planner"
        sub={view === "credits" ? "What each account makes every week and what it costs in Higgsfield credits." : `${POSTS_PER_WEEK} posts a week per account, 16:00 to 23:00, heavier on Friday to Sunday.`}
        actions={
          <div className="flex rounded-full bg-elev p-[3px]">
            {(["credits", "posts"] as const).map((v) => (
              <Link key={v} href={`/planner/${v}`} className={`relative rounded-full px-4 py-1.5 text-[13px] font-medium transition-colors ${view === v ? "text-ink" : "text-muted hover:text-ink"}`}>
                {view === v && <motion.span layoutId="planner-tab" className="absolute inset-0 rounded-full bg-[#636366]/60 shadow-[0_2px_8px_rgba(0,0,0,0.4)]" transition={{ type: "spring", stiffness: 500, damping: 40 }} />}
                <span className="relative">{v === "credits" ? "Credits" : "Posting plan"}</span>
              </Link>
            ))}
          </div>
        }
      />
      {view === "credits" ? (
        <Credits cfg={cfg} setCfg={setCfg} folders={folders} planFolders={planFolders} slots={slots} allotOf={allotOf} setAllot={setAllot} />
      ) : (
        <Posts planFolders={planFolders} slots={slots} allotOf={allotOf} />
      )}
    </div>
  );
}

/* ---------- credits ---------- */

function Credits({ cfg, setCfg, folders, planFolders, slots, allotOf, setAllot }: {
  cfg: PlannerConfig; setCfg: React.Dispatch<React.SetStateAction<PlannerConfig>>; folders: FolderDTO[]; planFolders: FolderDTO[];
  slots: Slot[]; allotOf: (k: string) => Allot; setAllot: (keys: string[], patch: Partial<Allot>) => void;
}) {
  const weekly = (s: Slot) => creditsPerVideo(allotOf(s.key), cfg.rate) * POSTS_PER_WEEK;
  const sum = (list: Slot[]) => list.reduce((n, s) => n + weekly(s), 0);
  const total = sum(slots);
  const toCreate = slots.filter((s) => !s.account);
  const hfVideos = slots.filter((s) => allotOf(s.key).type === "higgsfield").length * POSTS_PER_WEEK;
  const nf = (n: number) => n.toLocaleString("en-US");

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Credits / week" value={nf(total)} note={toCreate.length ? `${nf(sum(toCreate))} from accounts not created yet` : "all accounts live"} accent />
        <Stat label="Credits / month" value={nf(Math.round((total * 30) / 7))} note="30 days" />
        <Stat label="Higgsfield videos / week" value={nf(hfVideos)} note={`${nf(slots.length * POSTS_PER_WEEK)} posts in total`} />
        <Stat label="Accounts" value={`${slots.length - toCreate.length} live`} note={`${toCreate.length} still to create`} />
      </div>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-2xl border border-line bg-surface px-4 py-3">
        <label className="flex items-center gap-2 text-[13px] text-muted">
          Higgsfield (Magi 2.0, 1080p)
          <input
            type="number"
            inputMode="numeric"
            min={0}
            value={cfg.rate}
            onChange={(e) => setCfg((c) => ({ ...c, rate: Math.max(0, Math.round(Number(e.target.value) || 0)) }))}
            className="tabular h-8 w-16 rounded-md border border-line bg-elev2 px-2 text-center text-[13px] font-semibold text-ink"
            aria-label="Higgsfield credits per 30 seconds"
          />
          credits per 30 s
        </label>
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

      {!planFolders.length && <p className="py-10 text-center text-muted">Pick a folder above to plan its accounts.</p>}

      {planFolders.map((f) => {
        const fSlots = slots.filter((s) => s.folderId === f.id);
        const fGroups = [...new Map(fSlots.map((s) => [s.group.id, s.group])).values()];
        return (
          <section key={f.id} className="space-y-3">
            <div className="flex items-baseline justify-between px-1">
              <h2 className="text-[17px] font-semibold">{f.name} <span className="text-[13px] font-normal text-muted">{fGroups.length} groups</span></h2>
              <span className="tabular text-[13px] text-muted"><b className="text-ink">{nf(sum(fSlots))}</b> credits / week</span>
            </div>
            {fGroups.map((g) => {
              const gSlots = fSlots.filter((s) => s.group.id === g.id);
              const types = new Set(gSlots.map((s) => allotOf(s.key).type));
              return (
                <div key={g.id} className="overflow-hidden rounded-2xl border border-line bg-surface">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-elev/60 px-4 py-2.5">
                    <div className="flex items-center gap-2.5">
                      <span className="size-2.5 rounded-full" style={{ background: gSlots[0].color }} />
                      <span className="text-[15px] font-semibold">{g.name}</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="hidden text-[12px] text-faint sm:inline">Whole group</span>
                      <Seg
                        label={`${g.name}: content type for every account`}
                        options={CONTENT_TYPES.map((t) => ({ value: t.id, label: t.label }))}
                        value={types.size === 1 ? [...types][0] : null}
                        onChange={(type) => setAllot(gSlots.map((s) => s.key), { type: type as ContentType })}
                      />
                      <span className="tabular w-[92px] text-right text-[13px]"><b>{nf(sum(gSlots))}</b> <span className="text-muted">/ wk</span></span>
                    </div>
                  </div>
                  {gSlots.map((s) => {
                    const a = allotOf(s.key);
                    const per = creditsPerVideo(a, cfg.rate);
                    return (
                      <div key={s.key} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line/70 px-4 py-2.5 last:border-b-0">
                        <div className="flex min-w-[200px] flex-1 items-center gap-3">
                          {s.account ? <Avatar account={s.account} size={34} /> : <PlannedAvatar platform={s.platform} />}
                          <div className="min-w-0">
                            <div className={`truncate text-[14px] font-semibold ${s.account ? "" : "text-muted"}`}>{s.account?.name ?? `${PLATFORM_LABEL[s.platform]} not created yet`}</div>
                            <div className="truncate text-[12px] text-faint">{s.account ? `${PLATFORM_LABEL[s.platform]} · ${s.account.handle ?? ""}` : "Planned"}</div>
                          </div>
                        </div>
                        <Seg
                          label={`${s.account?.name ?? s.platform}: content type`}
                          options={CONTENT_TYPES.map((t) => ({ value: t.id, label: t.label }))}
                          value={a.type}
                          onChange={(type) => setAllot([s.key], { type: type as ContentType })}
                        />
                        <Seg
                          label={`${s.account?.name ?? s.platform}: video length`}
                          options={LENGTHS.map((l) => ({ value: String(l), label: `${l}s` }))}
                          value={String(a.length)}
                          onChange={(l) => setAllot([s.key], { length: Number(l) })}
                        />
                        <div className="tabular ml-auto w-[92px] text-right leading-tight">
                          <div className="text-[14px] font-semibold">{nf(per * POSTS_PER_WEEK)} <span className="text-[11.5px] font-normal text-muted">/ wk</span></div>
                          <div className="text-[11.5px] text-faint">{per ? `${per} per video` : "no credits"}</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </section>
        );
      })}
    </div>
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

function Posts({ planFolders, slots, allotOf }: { planFolders: FolderDTO[]; slots: Slot[]; allotOf: (k: string) => Allot }) {
  const [folder, setFolder] = useState<string | null>(null);
  const [group, setGroup] = useState<string | null>(null);
  const byKey = useMemo(() => new Map(slots.map((s) => [s.key, s])), [slots]);
  const plan = useMemo(() => schedule(slots.map((s) => s.key)), [slots]);
  const cells = useMemo(() => {
    const m = new Map<string, Slot[]>();
    for (const p of plan) {
      const k = `${p.day}-${p.minute}`;
      m.set(k, [...(m.get(k) ?? []), byKey.get(p.key)!]);
    }
    return m;
  }, [plan, byKey]);

  const on = (s: Slot) => (!folder || s.folderId === folder) && (!group || s.group.id === group);
  const groupsShown = [...new Map(slots.filter((s) => !folder || s.folderId === folder).map((s) => [s.group.id, s])).values()];
  const perDay = DAYS.map((_, d) => plan.filter((p) => p.day === d && on(byKey.get(p.key)!)).length);
  const chip = (active: boolean) => `flex h-8 items-center gap-2 rounded-full border px-3 text-[12.5px] font-medium transition-colors ${active ? "border-accent bg-accent/15 text-ink" : "border-line text-muted hover:text-ink"}`;

  if (!slots.length) return <p className="py-10 text-center text-muted">No folders in the plan yet. Pick them on the <Link href="/planner/credits" className="text-accent">Credits</Link> page.</p>;

  return (
    <div className="space-y-5">
      <div className="space-y-2.5">
        <div className="flex flex-wrap gap-1.5">
          <button className={chip(!folder)} onClick={() => { setFolder(null); setGroup(null); }}>All folders</button>
          {planFolders.map((f) => (
            <button key={f.id} className={chip(folder === f.id)} onClick={() => { setFolder(folder === f.id ? null : f.id); setGroup(null); }}>{f.name}</button>
          ))}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {groupsShown.map((s) => (
            <button key={s.group.id} className={chip(group === s.group.id)} onClick={() => setGroup(group === s.group.id ? null : s.group.id)} aria-pressed={group === s.group.id}>
              <span className="size-2.5 rounded-full" style={{ background: s.color }} />
              {s.group.name}
            </button>
          ))}
        </div>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-line bg-surface">
        <div className="grid min-w-[680px] grid-cols-[48px_repeat(7,minmax(0,1fr))]">
          <div className="sticky left-0 bg-surface" />
          {DAYS.map((d, i) => (
            <div key={d} className={`border-l border-line px-2 py-2.5 text-center ${i >= 4 ? "bg-accent/[0.06]" : ""}`}>
              <div className="text-[13px] font-semibold">{d}</div>
              <div className="tabular text-[11.5px] text-muted">{perDay[i]} posts</div>
            </div>
          ))}
          {ROWS.map((m) => (
            <Row key={m} m={m} cells={cells} on={on} />
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[12px] text-muted">
        <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-ink" /> Live account</span>
        <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-full shadow-[inset_0_0_0_1.5px_var(--color-ink)]" /> Not created yet</span>
        <span>Colour = group. Tap a folder, then a group, to light up only its posts.</span>
      </div>

      {group && <GroupWeek slots={slots.filter((s) => s.group.id === group)} plan={plan} allotOf={allotOf} />}
    </div>
  );
}

function Row({ m, cells, on }: { m: number; cells: Map<string, Slot[]>; on: (s: Slot) => boolean }) {
  return (
    <>
      <div className="sticky left-0 border-t border-line/60 bg-surface pt-1 pr-2 text-right text-[11px] text-faint tabular">{m % 60 === 0 ? fmtMinute(m) : ""}</div>
      {DAYS.map((d, i) => (
        <div key={d} className={`flex min-h-[24px] flex-wrap content-start gap-[4px] border-t border-l border-line/60 px-1.5 py-[6px] ${i >= 4 ? "bg-accent/[0.06]" : ""}`}>
          {(cells.get(`${i}-${m}`) ?? []).map((s, j) => {
            const lit = on(s);
            return (
              <span
                key={`${s.key}-${j}`}
                title={`${s.group.name} · ${PLATFORM_LABEL[s.platform]}${s.account ? "" : " (not created yet)"} · ${d} ${fmtMinute(m)}`}
                className="size-[10px] rounded-full transition-[opacity,transform] duration-300"
                style={{
                  background: s.account ? s.color : "transparent",
                  boxShadow: s.account ? undefined : `inset 0 0 0 1.75px ${s.color}`,
                  opacity: lit ? 1 : 0.1,
                  transform: lit ? "scale(1)" : "scale(0.8)",
                }}
              />
            );
          })}
        </div>
      ))}
    </>
  );
}

/** The selected group's week as a list: day by day, which channel posts when. */
function GroupWeek({ slots, plan, allotOf }: { slots: Slot[]; plan: { key: string; day: number; minute: number }[]; allotOf: (k: string) => Allot }) {
  const keys = new Map(slots.map((s) => [s.key, s]));
  const mine = plan.filter((p) => keys.has(p.key));
  return (
    <div className="rounded-2xl border border-line bg-surface p-4">
      <div className="mb-3 flex items-center gap-2.5">
        <span className="size-2.5 rounded-full" style={{ background: slots[0]?.color }} />
        <h3 className="text-[15px] font-semibold">{slots[0]?.group.name} this week</h3>
        <span className="text-[12.5px] text-muted">{mine.length} posts</span>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7">
        {DAYS.map((d, i) => {
          const day = mine.filter((p) => p.day === i);
          return (
            <div key={d} className={`rounded-xl px-3 py-2.5 ${day.length ? "bg-elev" : "bg-elev/40"}`}>
              <div className="mb-1.5 text-[12.5px] font-semibold">{d}</div>
              {day.length ? (
                day.map((p) => {
                  const s = keys.get(p.key)!;
                  const a = allotOf(p.key);
                  return (
                    <div key={`${p.key}-${p.minute}`} className="flex items-center gap-1.5 py-0.5 text-[12px]">
                      <span className={`flex size-4 shrink-0 items-center justify-center rounded-full text-white ${BADGE_BG[s.platform] ?? "bg-elev2"} ${s.account ? "" : "opacity-50"}`}>
                        <PlatformGlyph platform={s.platform} className="size-[58%]" />
                      </span>
                      <span className="tabular font-medium">{fmtMinute(p.minute)}</span>
                      <span className="truncate text-faint">{CONTENT_TYPES.find((t) => t.id === a.type)?.label} {a.length}s</span>
                    </div>
                  );
                })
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
