"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Check, CheckCircle2, ExternalLink, GripVertical, PencilLine, Plus, RefreshCw, Repeat2, RotateCw, Send, Trash2, X } from "lucide-react";
import type { FolderDTO, GroupDTO, PostDTO } from "@/lib/types";
import { PLATFORM_LABEL } from "@/lib/types";
import { isSwitchedOff, reassignSlots } from "@/lib/rules";
import { api, Avatar, Button, formatWhen, Modal, PageHeader, STATUS_STYLE, Toggle, toLocalInput, useEscape, useToast } from "./ui";
import { PhonePreview } from "./PhonePreview";
import { MediaTile } from "./MediaTile";

const STORY_LABEL: Record<string, string> = { waiting: "Story coming up", sending: "Story being posted", posted: "Story posted", failed: "Story failed", skipped: "No story" };

export function QueueClient({ posts: initial, groups, folders }: { posts: PostDTO[]; groups: GroupDTO[]; folders: FolderDTO[] }) {
  const router = useRouter();
  const toast = useToast();
  const [posts, setPosts] = useState(initial);
  // Filter: one folder (or all), then any number of its groups (none picked = all of them).
  const [folder, setFolder] = useState<string | null>(null);
  const [pickedGroups, setPickedGroups] = useState<Set<string>>(new Set());
  const [openId, setOpenId] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  // Select mode: tap rows to pick them, then remove them from the hub only (platforms untouched).
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [removing, setRemoving] = useState(false);
  const [retrying, setRetrying] = useState(false);
  useEffect(() => setPosts(initial), [initial]);
  const pick = (id: string) => setPicked((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });

  async function removeFromHub(ids: string[]) {
    const stillLive = posts.filter((p) => ids.includes(p.id) && p.enabled && p.status !== "published" && p.scheduledAt && new Date(p.scheduledAt) > new Date()).length;
    const n = ids.length;
    const msg = `Remove ${n} post${n > 1 ? "s" : ""} from the hub? Nothing is deleted on Instagram, TikTok, Facebook or YouTube.`
      + (stillLive ? `\n\n${stillLive} of them ${stillLive > 1 ? "are" : "is"} still scheduled and will STILL go out on the platforms.` : "");
    if (!confirm(msg)) return false;
    setRemoving(true);
    try {
      for (const id of ids) await api(`/api/posts/${id}?local=1`, { method: "DELETE" });
      setPosts((all) => all.filter((p) => !ids.includes(p.id)));
      setPicked(new Set());
      setSelecting(false);
      toast(`Removed ${n} from the hub`);
      router.refresh();
      return true;
    } catch (e) {
      toast((e as Error).message, "error");
      router.refresh();
      return false;
    } finally {
      setRemoving(false);
    }
  }

  // Same rule as the server: posts of the last 14 days that are switched on and have a failed channel.
  const failedPosts = posts.filter((p) => p.enabled && p.scheduledAt && Date.now() - new Date(p.scheduledAt).getTime() < 14 * 864e5 && p.targets.some((t) => t.enabled && t.status === "failed"));

  async function retryAll() {
    const n = failedPosts.length;
    if (!confirm(`Send the failed channels of ${n} post${n > 1 ? "s" : ""} again? One post every 2.5 minutes${n > 1 ? `, about ${Math.ceil((n - 1) * 2.5)} minutes in all` : ""}. Channels that already went out are not posted twice.`)) return;
    setRetrying(true);
    try {
      const r = await api<{ posts: number; channels: number; minutes: number }>("/api/posts/retry-failed", { method: "POST" });
      toast(r.posts ? `Retrying ${r.channels} channel${r.channels > 1 ? "s" : ""} on ${r.posts} post${r.posts > 1 ? "s" : ""}${r.minutes ? `, done in about ${r.minutes} min` : ""}` : "Nothing has failed");
      setTimeout(() => sync(true), 60_000);
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setRetrying(false);
    }
  }

  async function sync(silent = false) {
    setSyncing(true);
    try {
      const r = await api<{ updated: number }>("/api/sync", { method: "POST" });
      if (r.updated) router.refresh();
      if (!silent) toast(r.updated ? `${r.updated} posts updated` : "Everything is up to date");
    } catch (e) {
      if (!silent) toast((e as Error).message, "error");
    } finally {
      setSyncing(false);
    }
  }
  useEffect(() => { sync(true); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const folderOf = new Map(groups.map((g) => [g.id, g.folderId]));
  const inFolder = (gid: string | null) => !folder || (!!gid && folderOf.get(gid) === folder);
  const visible = posts.filter((p) => inFolder(p.groupId) && (!pickedGroups.size || (!!p.groupId && pickedGroups.has(p.groupId))));
  const postCount = (gid: string) => posts.filter((p) => p.groupId === gid).length;
  // Only folders and groups that have posts, so the filter stays short.
  const groupChips = groups.filter((g) => postCount(g.id) && inFolder(g.id));
  const folderChips = folders.filter((f) => groups.some((g) => g.folderId === f.id && postCount(g.id)));
  const chip = (on: boolean) => `flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-[13px] font-medium transition-colors ${on ? "border-ink bg-ink text-bg" : "border-line text-muted hover:text-ink"}`;
  const isDone = (p: PostDTO) => p.status === "published" || p.status === "failed" || (p.status === "partial" && !!p.scheduledAt && new Date(p.scheduledAt) < new Date());
  const upcoming = visible.filter((p) => !isDone(p));
  const history = visible.filter(isDone).reverse();
  const open = posts.find((p) => p.id === openId) ?? null;

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  async function onDragEnd(e: DragEndEvent) {
    if (!e.over || e.active.id === e.over.id) return;
    const from = upcoming.findIndex((p) => p.id === e.active.id);
    const to = upcoming.findIndex((p) => p.id === e.over!.id);
    const reordered = arrayMove(upcoming, from, to);
    const timed = reordered.filter((p) => p.scheduledAt);
    const slots = new Map(reassignSlots(timed.map((p) => ({ id: p.id, at: new Date(p.scheduledAt!).getTime() }))).map((s) => [s.id, s.at]));
    setPosts((all) => all.map((p) => (slots.has(p.id) ? { ...p, scheduledAt: new Date(slots.get(p.id)!).toISOString() } : p)));
    try {
      const r = await api<{ errors: string[] }>("/api/posts/reorder", { method: "POST", json: { ids: timed.map((p) => p.id) } });
      toast(r.errors.length ? `Reordered, but: ${r.errors[0]}` : "Queue reordered on every platform", r.errors.length ? "error" : "ok");
      router.refresh();
    } catch (err) {
      toast((err as Error).message, "error");
      setPosts(initial);
    }
  }

  async function toggle(p: PostDTO, enabled: boolean) {
    setPosts((all) => all.map((x) => (x.id === p.id ? { ...x, enabled } : x)));
    try {
      await api(`/api/posts/${p.id}`, { method: "PATCH", json: { enabled } });
      toast(enabled ? "Back on the schedule everywhere" : "Paused and pulled from every platform");
      router.refresh();
    } catch (e) {
      toast((e as Error).message, "error");
      setPosts((all) => all.map((x) => (x.id === p.id ? { ...x, enabled: !enabled } : x)));
    }
  }

  // Upcoming list sorted by time; undated drafts last.
  const sortedUpcoming = useMemo(
    () => [...upcoming].sort((a, b) => (a.scheduledAt ? new Date(a.scheduledAt).getTime() : Infinity) - (b.scheduledAt ? new Date(b.scheduledAt).getTime() : Infinity)),
    [upcoming],
  );

  return (
    <div className="mx-auto max-w-[1000px] px-4 py-8 md:px-10 md:py-12">
      <PageHeader
        title="Queue"
        sub="Drag to swap time slots. Switch a post off to pull it from every platform without deleting it."
        actions={
          <>
            <Button size="sm" onClick={() => { setSelecting((s) => !s); setPicked(new Set()); }}>
              {selecting ? <X className="size-3.5" /> : <CheckCircle2 className="size-3.5" />} {selecting ? "Cancel" : "Select"}
            </Button>
            {failedPosts.length > 0 && (
              <Button size="sm" onClick={retryAll} loading={retrying}>{!retrying && <RotateCw className="size-3.5" />} Retry all failed ({failedPosts.length})</Button>
            )}
            <Button size="sm" onClick={() => sync()} loading={syncing}>{!syncing && <RefreshCw className="size-3.5" />} Check status</Button>
            <Button size="sm" variant="primary" onClick={() => router.push("/")}><Plus className="size-3.5" /> New post</Button>
          </>
        }
      />

      <div className="mb-8 space-y-2">
        {folderChips.length > 0 && (
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Folder">
            <button className={chip(!folder)} aria-pressed={!folder} onClick={() => { setFolder(null); setPickedGroups(new Set()); }}>All folders</button>
            {folderChips.map((f) => (
              <button key={f.id} className={chip(folder === f.id)} aria-pressed={folder === f.id} onClick={() => { setFolder(folder === f.id ? null : f.id); setPickedGroups(new Set()); }}>
                {f.name}
              </button>
            ))}
          </div>
        )}
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Groups">
          {groupChips.map((g) => {
            const on = pickedGroups.has(g.id);
            return (
              <button
                key={g.id}
                aria-pressed={on}
                onClick={() => setPickedGroups((s) => { const n = new Set(s); if (!n.delete(g.id)) n.add(g.id); return n; })}
                className={`flex h-8 items-center gap-1.5 rounded-full border px-3 text-[12.5px] font-medium transition-colors ${on ? "border-accent bg-accent/15 text-ink" : "border-line text-muted hover:text-ink"}`}
              >
                {g.name} <span className="tabular text-faint">{postCount(g.id)}</span>
              </button>
            );
          })}
          {pickedGroups.size > 0 && (
            <button onClick={() => setPickedGroups(new Set())} className="flex h-8 items-center gap-1 px-2 text-[12.5px] text-muted hover:text-ink">
              <X className="size-3.5" /> Clear
            </button>
          )}
        </div>
      </div>

      <h2 className="mb-3 text-[13px] font-semibold text-muted">Up next <span className="tabular text-faint">· {sortedUpcoming.length}</span></h2>
      {sortedUpcoming.length === 0 ? (
        <div className="rounded-[24px] border border-line px-6 py-14 text-center">
          <p className="font-display text-[20px] ">Nothing queued</p>
          <p className="mt-1 text-muted">Scheduled posts line up here.</p>
        </div>
      ) : (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={sortedUpcoming.map((p) => p.id)} strategy={verticalListSortingStrategy}>
            <ul className="space-y-2">
              {sortedUpcoming.map((p) => (
                <Row key={p.id} post={p} draggable={!!p.scheduledAt && !selecting} onOpen={() => (selecting ? pick(p.id) : setOpenId(p.id))} onToggle={selecting ? undefined : (v) => toggle(p, v)} selected={selecting ? picked.has(p.id) : undefined} />
              ))}
            </ul>
          </SortableContext>
        </DndContext>
      )}

      {history.length > 0 && (
        <>
          <h2 className="mt-14 mb-3 text-[13px] font-semibold text-muted">History <span className="tabular text-faint">· {history.length}</span></h2>
          <ul className="space-y-2">
            {history.map((p) => (
              <Row key={p.id} post={p} draggable={false} onOpen={() => (selecting ? pick(p.id) : setOpenId(p.id))} selected={selecting ? picked.has(p.id) : undefined} />
            ))}
          </ul>
        </>
      )}

      <AnimatePresence>
        {selecting && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 20 }}
            className="fixed inset-x-4 bottom-28 z-30 mx-auto flex max-w-[520px] items-center gap-3 rounded-2xl border border-line-strong bg-elev/95 px-4 py-3 shadow-[0_24px_48px_-12px_rgba(0,0,0,0.9)] backdrop-blur-xl md:bottom-8"
          >
            <span className="flex-1 text-[13px] text-muted">{picked.size ? `${picked.size} selected · stays on the platforms` : "Tap posts to select them"}</span>
            <Button size="sm" variant="danger" disabled={!picked.size} loading={removing} onClick={() => removeFromHub([...picked])}>
              <Trash2 className="size-3.5" /> Remove from hub
            </Button>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>{open && <Detail key={open.id} post={open} onClose={() => setOpenId(null)} onRemove={() => removeFromHub([open.id]).then((ok) => ok && setOpenId(null))} />}</AnimatePresence>
    </div>
  );
}

function Row({ post: p, draggable, onOpen, onToggle, selected }: { post: PostDTO; draggable: boolean; onOpen: () => void; onToggle?: (v: boolean) => void; selected?: boolean }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: p.id, disabled: !draggable });
  const cover = p.media[0];
  const st = STATUS_STYLE[p.enabled ? p.status : "draft"] ?? STATUS_STYLE.draft;
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      title={p.research ? "Made by research" : undefined}
      className={`group flex items-center gap-3 rounded-2xl border ${p.research ? "bg-[rgba(40,78,190,0.14)]" : "bg-surface"} p-2.5 pr-4 transition-[border-color,box-shadow,opacity] md:gap-4 ${
        isDragging ? "relative z-10 border-line-strong shadow-[0_24px_48px_-12px_rgba(0,0,0,0.9)]" : "border-line hover:border-line-strong"
      } ${!p.enabled && onToggle ? "opacity-55" : ""} ${selected ? "border-accent! bg-accent/10" : ""}`}
    >
      {selected !== undefined && (
        <span aria-hidden className={`ml-1 flex size-5 shrink-0 items-center justify-center rounded-full border-2 ${selected ? "border-accent bg-accent text-white" : "border-line-strong"}`}>
          {selected && <Check className="size-3" strokeWidth={3} />}
        </span>
      )}
      {onToggle && (
        <button
          {...attributes}
          {...listeners}
          aria-label="Drag to reorder"
          disabled={!draggable}
          className="cursor-grab touch-none rounded-lg p-1 text-faint hover:text-ink active:cursor-grabbing disabled:invisible"
        >
          <GripVertical className="size-4" />
        </button>
      )}
      <button onClick={onOpen} aria-pressed={selected} className="flex min-w-0 flex-1 items-center gap-3 text-left md:gap-4">
        <span className="relative h-[72px] w-[56px] shrink-0 overflow-hidden rounded-lg bg-elev">
          {cover && (cover.mime.startsWith("video/") ? (
            <MediaTile m={cover} badges={false} />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={cover.url} alt="" className="size-full object-cover" loading="lazy" />
          ))}
          {p.format === "carousel" && <span className="tabular absolute right-1 bottom-1 rounded bg-black/70 px-1 text-[10px]">{p.media.length}</span>}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{p.caption.split("\n")[0] || "No caption"}</span>
          <span className="mt-0.5 block truncate text-[12.5px] text-muted">
            {/* Server and phone can be in different time zones; the phone's local time wins. */}
            <span className="tabular" suppressHydrationWarning>{formatWhen(p.scheduledAt)}</span>
            {" · "}{p.format === "reel" ? "Reel" : "Carousel"}
            {p.groupName ? ` · ${p.groupName}` : ""}
            {p.research && <span className="text-[#8fa8ff]"> · Research{p.researchLabel ? ` · ${p.researchLabel}` : ""}</span>}
          </span>
          <span className="mt-1.5 flex items-center gap-2">
            <span className="flex">
              {p.targets.filter((t) => t.status !== "skipped").map((t, i) => (
                <span key={t.accountId} className={`${i ? "-ml-1.5" : ""} ${t.enabled ? "" : "opacity-30"}`}>
                  <Avatar account={t.account} size={22} ring={false} badge={false} />
                </span>
              ))}
            </span>
            <span className={`flex items-center gap-1.5 text-[12px] ${st.text}`}>
              <span className={`size-1.5 rounded-full ${st.dot}`} /> {p.enabled || !onToggle ? st.label : "Paused"}
            </span>
          </span>
        </span>
      </button>
      {onToggle && <Toggle label={p.enabled ? "Pause post" : "Resume post"} checked={p.enabled} onChange={onToggle} />}
    </li>
  );
}

function Detail({ post, onClose, onRemove }: { post: PostDTO; onClose: () => void; onRemove: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const [when, setWhen] = useState(post.scheduledAt ? toLocalInput(new Date(post.scheduledAt)) : "");
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [caption, setCaption] = useState(post.caption);
  const [title, setTitle] = useState(post.title);
  const failed = post.targets.filter((t) => t.status === "failed" && t.enabled);
  const editable = post.status !== "published";
  const preview = post.targets.find((t) => t.account.platform === "instagram")?.account ?? post.targets[0]?.account;
  useEscape(onClose);

  async function run(label: string, fn: () => Promise<unknown>, ok: string, close = false) {
    setBusy(label);
    try {
      await fn();
      toast(ok);
      router.refresh();
      if (close) onClose();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <motion.div className="fixed inset-0 z-40 bg-black/70" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
      <motion.aside
        role="dialog"
        aria-label="Post details"
        className="fixed inset-x-0 bottom-0 z-50 flex max-h-[92dvh] flex-col sheet rounded-t-[34px] border border-line md:inset-y-0 md:right-0 md:left-auto md:max-h-none md:w-[520px] md:rounded-none md:rounded-l-[28px]"
        initial={{ y: "100%" }}
        animate={{ y: 0 }}
        exit={{ y: "100%" }}
        transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
      >
        <div className="flex items-center justify-between border-b border-line px-6 py-4">
          <span className="font-display text-[18px] ">{post.format === "reel" ? "Reel" : "Carousel"}{post.groupName ? ` · ${post.groupName}` : ""}</span>
          <button onClick={onClose} aria-label="Close" className="rounded-full p-2 hover:bg-elev"><X className="size-5" /></button>
        </div>
        <div className="flex-1 space-y-8 overflow-y-auto px-6 py-6">
          <div className="max-w-[280px] mx-auto">
            <PhonePreview format={post.format} media={post.media} account={preview} caption={post.caption} music={post.music} />
          </div>

          {editable && (
            <div>
              <span className="mb-2 block text-[13px] text-muted">Publish time</span>
              <div className="flex gap-2">
                <input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} className="field tabular" aria-label="Publish time" />
                <Button
                  variant="primary"
                  disabled={!when || busy !== null}
                  loading={busy === "time"}
                  onClick={() => run("time", () => api(`/api/posts/${post.id}`, { method: "PATCH", json: { scheduledAt: new Date(when).toISOString(), enabled: true } }), "Updated on every platform")}
                >
                  Update
                </Button>
              </div>
              <p className="mt-2 text-[12px] text-faint">Changing the time moves this post on every channel.</p>
            </div>
          )}

          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-[13px] text-muted">Channels</span>
              <span className="flex flex-wrap gap-2">
              {failed.length > 0 && (
                <Button size="sm" disabled={busy !== null} onClick={() => { setCaption(post.caption); setTitle(post.title); setEditing(true); }}>
                  <PencilLine className="size-3.5" /> Retry with edits
                </Button>
              )}
              {failed.length > 1 && (
                <Button
                  size="sm"
                  disabled={busy !== null}
                  loading={busy === "retry"}
                  onClick={() => run("retry", () => api(`/api/posts/${post.id}`, { method: "POST", json: { retry: true } }), "Retrying the failed channels")}
                >
                  <RotateCw className="size-3.5" /> Retry all failed
                </Button>
              )}
              </span>
            </div>
            <div className="overflow-hidden rounded-2xl border border-line">
              {post.targets.map((t) => {
                const st = STATUS_STYLE[t.status] ?? STATUS_STYLE.pending;
                return (
                  <div key={t.accountId} className="flex items-start gap-3 border-b border-line px-4 py-3 last:border-b-0">
                    <Avatar account={t.account} size={36} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-semibold">{t.account.name}</div>
                      <div className={`flex items-center gap-1.5 text-[12px] ${st.text}`}>
                        <span className={`size-1.5 rounded-full ${st.dot}`} /> {st.label} · <span className="text-muted">{PLATFORM_LABEL[t.account.platform]}</span>
                      </div>
                      {t.error && <p className={`mt-1 text-[12px] break-words ${isSwitchedOff(t) ? "text-faint" : "text-warn"}`}>{t.error}</p>}
                      {t.story && (
                        <p className={`mt-1 text-[12px] break-words ${t.story.status === "failed" ? "text-warn" : "text-muted"}`}>
                          {STORY_LABEL[t.story.status] ?? "Story"}{t.story.error ? `: ${t.story.error}` : ""}
                        </p>
                      )}
                      {/* Skipped while its account was off, and the account is on again: send it now if its time has passed. */}
                      {isSwitchedOff(t) && t.enabled && t.account.active && (
                        <Button
                          size="sm"
                          className="mt-2"
                          disabled={busy !== null}
                          loading={busy === `retry-${t.accountId}`}
                          onClick={() => run(`retry-${t.accountId}`, () => api(`/api/posts/${post.id}`, { method: "POST", json: { retry: true, accountId: t.accountId } }), `Sending to ${t.account.name}`)}
                        >
                          <Send className="size-3.5" /> Send now
                        </Button>
                      )}
                      {t.status === "failed" && t.enabled && (
                        <Button
                          size="sm"
                          className="mt-2"
                          disabled={busy !== null}
                          loading={busy === `retry-${t.accountId}`}
                          onClick={() => run(`retry-${t.accountId}`, () => api(`/api/posts/${post.id}`, { method: "POST", json: { retry: true, accountId: t.accountId } }), `Retrying ${t.account.name}`)}
                        >
                          <RotateCw className="size-3.5" /> Retry
                        </Button>
                      )}
                    </div>
                    {t.url && (
                      <a href={t.url} target="_blank" rel="noreferrer" className="rounded-lg p-1.5 text-muted hover:bg-elev hover:text-ink" aria-label="Open published post">
                        <ExternalLink className="size-4" />
                      </a>
                    )}
                    {editable && t.status !== "published" && t.status !== "skipped" && (
                      <Toggle
                        label={`Post to ${t.account.name}`}
                        checked={t.enabled}
                        disabled={busy !== null}
                        onChange={(v) => run("target", () => api(`/api/posts/${post.id}`, { method: "PATCH", json: { targets: [{ accountId: t.accountId, enabled: v }] } }), v ? `${t.account.name} back on` : `${t.account.name} removed from this post`)}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {post.caption && (
            <div>
              <span className="mb-2 block text-[13px] text-muted">Caption</span>
              <p className="rounded-2xl bg-elev px-4 py-3 text-[13.5px] leading-relaxed whitespace-pre-line">{post.caption}</p>
            </div>
          )}

          <button type="button" onClick={onRemove} disabled={busy !== null} className="flex w-full items-center gap-3 rounded-2xl border border-line px-4 py-3 text-left hover:border-line-strong disabled:opacity-50">
            <Trash2 className="size-4 shrink-0 text-muted" />
            <span>
              <span className="block text-[13.5px] font-semibold">Remove from hub only</span>
              <span className="block text-[12px] text-muted">Clears it from this queue. Nothing is deleted or changed on the platforms.</span>
            </span>
          </button>
        </div>
        <AnimatePresence>
          {editing && (
            <Modal
              title="Retry with edits"
              onClose={() => setEditing(false)}
              footer={
                <>
                  <Button variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
                  <Button
                    variant="primary"
                    loading={busy === "edit"}
                    disabled={busy !== null}
                    onClick={() => run("edit", () => api(`/api/posts/${post.id}`, { method: "PATCH", json: { caption, title, retry: true } }), `Retrying ${failed.length} channel${failed.length > 1 ? "s" : ""} with your edits`).then(() => setEditing(false))}
                  >
                    <RotateCw className="size-4" /> Save and retry
                  </Button>
                </>
              }
            >
              <div className="space-y-4">
                <p className="text-[13px] text-muted">
                  Retries {failed.map((t) => `${t.account.name} (${PLATFORM_LABEL[t.account.platform]})`).join(", ")} with the text below. The video stays. To change the video or the sound, use Repost: it opens Create with everything filled in.
                </p>
                <label className="block">
                  <span className="mb-1.5 block text-[13px] text-muted">Caption</span>
                  <textarea className="field min-h-[120px] w-full" rows={5} value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="TikTok needs a caption: even a line and a few hashtags" />
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-[13px] text-muted">Title (YouTube, TikTok)</span>
                  <input className="field w-full" value={title} maxLength={100} onChange={(e) => setTitle(e.target.value)} />
                </label>
              </div>
            </Modal>
          )}
        </AnimatePresence>
        <div className="flex items-center justify-between gap-2 border-t border-line px-6 py-4" style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}>
          <Button
            variant="danger"
            disabled={busy !== null}
            loading={busy === "delete"}
            onClick={() => confirm("Delete this post from the hub and every platform it's scheduled on?") && run("delete", () => api(`/api/posts/${post.id}`, { method: "DELETE" }), "Post deleted", true)}
          >
            <Trash2 className="size-4" /> Delete
          </Button>
          <Button
            variant="ghost"
            className="ml-auto"
            disabled={busy !== null}
            onClick={() => {
              // Same key the Composer restores from; it drops media that is no longer in the gallery.
              // Repost: opens Create with this post's groups, media, caption, title, sound and channel choices.
              if (localStorage.getItem("hub:compose:v1") && !confirm("Replace the unsent post on the Create page with this one?")) return;
              localStorage.setItem("hub:compose:v1", JSON.stringify({
                groupIds: post.groupId ? [post.groupId] : [], format: post.format, media: post.media, caption: post.caption,
                title: post.title, music: post.music, excluded: post.targets.filter((t) => !t.enabled).map((t) => t.accountId), locked: false,
              }));
              router.push("/");
            }}
          >
            <Repeat2 className="size-4" /> Repost
          </Button>
          {editable && (
            <Button
              disabled={busy !== null}
              loading={busy === "now"}
              onClick={() => confirm("Publish this post now on every channel?") && run("now", () => api(`/api/posts/${post.id}`, { method: "POST" }), "Publishing now")}
            >
              <Send className="size-4" /> Post now
            </Button>
          )}
        </div>
      </motion.aside>
    </>
  );
}
