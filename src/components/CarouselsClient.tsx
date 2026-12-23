"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence } from "motion/react";
import { AlertCircle, ExternalLink, Loader2, RotateCcw, Trash2 } from "lucide-react";
import type { CarouselDTO, getCarousels } from "@/lib/carousels";
import { dayMinutes, MAX_PER_DAY, type CarouselConfig } from "@/lib/carouselPlan";
import { api, Button, formatWhen, Modal, PageHeader, STATUS_STYLE, Toggle, useToast } from "./ui";

type Props = Awaited<ReturnType<typeof getCarousels>>;
type Lang = "en" | "it";

const clock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const minutes = (v: string) => { const [h, m] = v.split(":").map(Number); return h * 60 + m; };
const compact = (n: number | null | undefined) => (n == null ? "–" : Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n));
const nice = (s: string) => { const t = s.replace(/-/g, " ").toLowerCase(); return t.charAt(0).toUpperCase() + t.slice(1); };

const STATE: Record<string, { label: string; dot: string; text: string }> = {
  ...STATUS_STYLE,
  queued: { label: "Waiting to be made", dot: "bg-faint", text: "text-muted" },
  making: { label: "Being made", dot: "bg-accent", text: "text-accent" },
  review: { label: "Needs a yes", dot: "bg-warn", text: "text-warn" },
  rejected: { label: "Not used", dot: "bg-line-strong", text: "text-faint" },
};
const stateOf = (c: CarouselDTO) => STATE[c.status === "scheduled" ? c.postStatus ?? "scheduled" : c.status] ?? STATE.queued;

function State({ c }: { c: CarouselDTO }) {
  const s = stateOf(c);
  return <span className={`inline-flex items-center gap-1.5 text-[12.5px] font-medium ${s.text}`}><span className={`size-1.5 rounded-full ${s.dot}`} />{s.label}</span>;
}

function Card({ c, onOpen }: { c: CarouselDTO; onOpen: () => void }) {
  const cover = c.slidesEn[0], made = !!c.topic;
  return (
    <button onClick={onOpen} className="group min-w-0 text-left">
      <span className="relative block aspect-[4/5] overflow-hidden rounded-2xl border border-line bg-elev">
        {cover ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={cover} alt={c.hookEn} loading="lazy" className="size-full object-cover transition-transform duration-500 ease-[var(--ease-out-expo)] group-hover:scale-[1.03]" />
        ) : (
          <span className="flex size-full items-center justify-center text-faint">
            {c.status === "making" ? <Loader2 className="size-6 animate-spin" /> : c.status === "failed" ? <AlertCircle className="size-6 text-danger" /> : <span className="text-[13px]">{made ? "Slides deleted" : `#${c.num}`}</span>}
          </span>
        )}
      </span>
      <span className="mt-2.5 block"><State c={c} /></span>
      <span className="mt-0.5 line-clamp-2 block text-[14px] font-semibold leading-snug">{c.hookEn || (c.status === "failed" ? "Couldn't be made" : "Idea not chosen yet")}</span>
      <span suppressHydrationWarning className="tabular mt-0.5 block text-[12.5px] text-muted">
        {c.en?.views != null || c.it?.views != null ? `Views: ${compact(c.en?.views)} English, ${compact(c.it?.views)} Italian` : formatWhen(c.slotAt)}
      </span>
    </button>
  );
}

function Details({ c, onClose, run, busy }: { c: CarouselDTO; onClose: () => void; run: (body: object, done: string) => Promise<void>; busy: boolean }) {
  const [lang, setLang] = useState<Lang>("en");
  const [note, setNote] = useState("");
  const [caption, setCaption] = useState({ en: c.captionEn, it: c.captionIt });
  const slides = lang === "en" ? c.slidesEn : c.slidesIt, saved = lang === "en" ? c.captionEn : c.captionIt, post = c[lang];
  const waiting = c.status === "review";
  return (
    <Modal
      title={<span className="block truncate">{c.topic || `Carousel ${c.num}`}</span>}
      onClose={onClose}
      footer={waiting ? (
        <>
          <Button variant="ghost" disabled={busy} onClick={() => run({ action: "reject", note }, "It won't be posted")}>Don&rsquo;t use</Button>
          <Button disabled={busy || !note.trim()} onClick={() => run({ action: "remake", note }, "Claude is making it again")}>Make again</Button>
          <Button disabled={busy} onClick={() => run({ action: "approve", now: true }, "Going out now, Italian a few minutes later")}>Post now</Button>
          <Button variant="primary" loading={busy} onClick={() => run({ action: "approve" }, "Scheduled in both languages")}>Approve</Button>
        </>
      ) : c.status === "failed" || c.status === "queued" ? (
        <>
          <Button variant="ghost" disabled={busy} onClick={() => run({ action: "drop" }, "Dropped")}><Trash2 className="size-4" /> Drop it</Button>
          {c.status === "failed" && <Button variant="primary" loading={busy} onClick={() => run({ action: "retry" }, "Trying again")}><RotateCcw className="size-4" /> Try again</Button>}
        </>
      ) : undefined}
    >
      <div className="max-h-[62vh] overflow-y-auto overscroll-contain">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <State c={c} />
          <span suppressHydrationWarning className="tabular text-[12.5px] text-muted">{formatWhen(c.slotAt)}</span>
        </div>
        {c.error && <p className="mt-2 text-[13.5px] text-danger">{c.error}</p>}
        {!!slides.length && (
          <>
            <div className="mt-4 flex gap-1.5" role="group" aria-label="Language">
              {(["en", "it"] as const).map((l) => (
                <button key={l} aria-pressed={lang === l} onClick={() => setLang(l)} className={`min-h-9 rounded-full border px-4 text-[13px] font-medium ${lang === l ? "border-accent bg-accent/15 text-ink" : "border-line text-muted hover:text-ink"}`}>{l === "en" ? "English" : "Italian"}</button>
              ))}
            </div>
            <div key={lang} className="no-scrollbar mt-3 flex snap-x snap-mandatory gap-2 overflow-x-auto">
              {slides.map((s, i) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={s} src={s} alt={`Slide ${i + 1} of ${slides.length}`} loading={i > 1 ? "lazy" : undefined} className="aspect-[4/5] w-[86%] shrink-0 snap-center rounded-xl bg-elev object-cover" />
              ))}
            </div>
            <p className="tabular mt-2 text-[12.5px] text-muted">{slides.length} slides · {nice(c.format)}{post?.views != null ? ` · ${compact(post.views)} views, ${compact(post.likes)} likes, ${compact(post.saves)} saves` : ""}</p>
            {post?.url && <a href={post.url} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1.5 text-[13px] text-accent hover:underline">Open on Instagram <ExternalLink className="size-3.5" /></a>}
            <label className="mt-4 block text-[13px] font-semibold" htmlFor="carousel-caption">Caption</label>
            {waiting ? (
              <>
                <textarea id="carousel-caption" className="field mt-1.5 min-h-40 text-[13.5px]" maxLength={2200} value={caption[lang]} onChange={(e) => setCaption({ ...caption, [lang]: e.target.value })} />
                {caption[lang].trim() !== saved && <Button size="sm" className="mt-2" loading={busy} onClick={() => run({ [lang === "en" ? "captionEn" : "captionIt"]: caption[lang] }, "Caption saved")}>Save caption</Button>}
              </>
            ) : <p className="mt-1.5 text-[13.5px] whitespace-pre-line text-ink/90">{saved}</p>}
          </>
        )}
        {waiting && (
          <>
            <label className="mt-4 block text-[13px] font-semibold" htmlFor="carousel-note">What should change?</label>
            <textarea id="carousel-note" className="field mt-1.5 min-h-20 text-[13.5px]" maxLength={1000} placeholder="Needed to make it again. Later carousels learn from it too." value={note} onChange={(e) => setNote(e.target.value)} />
          </>
        )}
        {!!c.feedback.length && <Block title="Asked to change">{c.feedback.map((f, i) => <li key={i}>{f.note}</li>)}</Block>}
        {!!c.inspiredBy.length && (
          <Block title="Idea from">
            {c.inspiredBy.map((r, i) => (
              <li key={i}>
                {r.url?.startsWith("https://www.instagram.com/") ? <a href={r.url} target="_blank" rel="noreferrer" className="text-accent hover:underline">@{r.handle ?? "post"}</a> : <span>@{r.handle ?? "post"}</span>}
                {r.likes != null && <span className="text-muted"> · {compact(r.likes)} likes</span>}
                {r.whatWeTook && <span className="block text-muted">{r.whatWeTook}</span>}
              </li>
            ))}
          </Block>
        )}
        {!!c.claims.length && <Block title="Facts and where they come from">{c.claims.map((x, i) => <li key={i}>{x.text}<span className="block text-muted">{x.source || "No source given"}</span></li>)}</Block>}
      </div>
    </Modal>
  );
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="mt-5"><h3 className="text-[13px] font-semibold">{title}</h3><ul className="mt-1.5 space-y-2 text-[13.5px]">{children}</ul></section>;
}

function SettingsBar({ config: c, groups, accounts, save }: { config: CarouselConfig; groups: Props["groups"]; accounts: number; save: (b: Partial<CarouselConfig>) => void }) {
  const row = "flex min-h-11 items-center justify-between gap-3";
  const select = "field !w-auto min-w-0 max-w-[60%] !py-2 text-[13.5px]";
  return (
    <section className="mb-10 rounded-2xl border border-line bg-surface p-4 sm:p-5" aria-label="Settings">
      <div className="grid gap-x-10 gap-y-2 md:grid-cols-2">
        <div className={row}><span className="text-[14.5px] font-semibold">Make carousels every day</span><Toggle tone="ok" checked={c.on} onChange={(on) => save({ on })} label="Make carousels every day" /></div>
        <div className={row}><span className="text-[14.5px] font-semibold">Wait for a yes before posting</span><Toggle checked={c.review} onChange={(review) => save({ review })} label="Wait for a yes before posting" /></div>
        <label className={row}><span className="text-[13.5px] text-muted">Ideas a day, each in both languages</span>
          <select className={select} value={c.perDay} onChange={(e) => save({ perDay: Number(e.target.value) })}>{Array.from({ length: MAX_PER_DAY }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</select></label>
        <div className={row}><span className="text-[13.5px] text-muted">First and last post</span>
          <span className="flex items-center gap-2">
            <input aria-label="First post" type="time" step={300} className="field !w-auto !px-2.5 !py-2 text-[13.5px]" defaultValue={clock(c.first)} onBlur={(e) => e.target.value && minutes(e.target.value) !== c.first && save({ first: minutes(e.target.value) })} />
            <input aria-label="Last post" type="time" step={300} className="field !w-auto !px-2.5 !py-2 text-[13.5px]" defaultValue={clock(c.last)} onBlur={(e) => e.target.value && minutes(e.target.value) !== c.last && save({ last: minutes(e.target.value) })} />
          </span></div>
        {([["enGroupId", "English goes to"], ["itGroupId", "Italian goes to"]] as const).map(([k, label]) => (
          <label key={k} className={row}><span className="text-[13.5px] text-muted">{label}</span>
            <select className={select} value={c[k] ?? ""} onChange={(e) => save({ [k]: e.target.value || null })}><option value="">Pick a group</option>{groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></label>
        ))}
      </div>
      <p className="tabular mt-3 text-[13px] text-faint">Italy time: {dayMinutes(c).map(clock).join(", ")}. Italian follows {c.gapMin} minutes after English. {accounts ? `${accounts} reference accounts are read once a week.` : "No reference accounts yet: add them to the \"carousels\" group in Research."}</p>
    </section>
  );
}

export function CarouselsClient({ config, groups, accounts, list }: Props) {
  const router = useRouter(), toast = useToast();
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const current = list.find((c) => c.id === open);

  async function act(url: string, init: Parameters<typeof api>[1], done: string, close = true) {
    setBusy(true);
    try {
      await api(url, init);
      toast(done);
      if (close) setOpen(null);
      router.refresh();
    } catch (e) { toast((e as Error).message, "error"); } finally { setBusy(false); }
  }

  const over = (c: CarouselDTO) => c.status === "scheduled" && c.postStatus === "published";
  const asc = [...list].reverse();
  const waiting = asc.filter((c) => c.status === "review");
  const sections = [
    { title: "Needs a yes", items: waiting, empty: null },
    { title: "Coming up", items: asc.filter((c) => c.status !== "review" && c.status !== "rejected" && !over(c)), empty: config.on ? "Tomorrow's carousels appear here after 20:00 Italy time." : "Nothing planned. Switch on daily carousels above." },
    { title: "Posted", items: list.filter(over), empty: null },
    { title: "Not used", items: list.filter((c) => c.status === "rejected" && c.topic), empty: null },
  ].filter((s) => s.items.length || s.empty);

  return (
    <div className="mx-auto max-w-[1240px] px-4 py-8 md:px-10 md:py-12">
      <PageHeader title="Carousels" sub="New ideas from what already works, made with Matteo's own photos and posted in English and Italian." />
      <SettingsBar key={JSON.stringify(config)} config={config} groups={groups} accounts={accounts} save={(json) => act("/api/carousels", { method: "PATCH", json }, "Saved", false)} />
      {sections.map((s) => (
        <section key={s.title} className="mb-12">
          <div className="mb-4 flex min-h-10 items-center justify-between gap-3">
            <h2 className="text-[17px] font-semibold">{s.title} {!!s.items.length && <span className="tabular font-normal text-faint">{s.items.length}</span>}</h2>
            {s.items === waiting && waiting.length > 1 && <Button variant="primary" loading={busy} onClick={() => act("/api/carousels", { method: "POST" }, "All scheduled")}>Approve all</Button>}
          </div>
          {s.items.length ? (
            <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 lg:grid-cols-5">{s.items.map((c) => <Card key={c.id} c={c} onOpen={() => setOpen(c.id)} />)}</div>
          ) : <p className="rounded-2xl border border-line px-6 py-10 text-center text-[14px] text-muted">{s.empty}</p>}
        </section>
      ))}
      <AnimatePresence>
        {current && <Details key={current.id} c={current} onClose={() => setOpen(null)} busy={busy} run={(json, done) => act(`/api/carousels/${current.id}`, { method: "POST", json }, done, "action" in json)} />}
      </AnimatePresence>
    </div>
  );
}
