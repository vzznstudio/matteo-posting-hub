"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { DndContext, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, horizontalListSortingStrategy, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ArrowUpDown, Check, Lock, LockOpen, Clapperboard, Eye, EyeOff, GalleryHorizontalEnd, GripVertical, ImagePlus, Images, Music2, Pause, Play, RotateCcw, Scissors, Search, Send, Upload, User, Users, X } from "lucide-react";
import type { FolderDTO, GroupDTO, MediaDTO, Track } from "@/lib/types";
import { PLATFORM_LABEL, isCutOff } from "@/lib/types";
import { CAROUSEL_MAX, musicApplies, supports, type Format } from "@/lib/rules";
import { api, Avatar, Button, fmtTime, PageHeader, RangeSlider, Toggle, toLocalInput, useEscape, useToast } from "./ui";
import { PhonePreview } from "./PhonePreview";
import dynamic from "next/dynamic";
// Timeline editor is heavy and browser-only; load it when opened.
const VideoEditor = dynamic(() => import("./VideoEditor").then((m) => m.VideoEditor), { ssr: false });
import { MediaTile } from "./MediaTile";
import { ACCEPT, uploadFile } from "./upload";

type Uploading = { key: string; name: string; pct: number };

// Unsent work survives reloads on this device.
const STORE = "hub:compose:v1";

export function Composer({ groups, folders, library, defaultTime }: { groups: GroupDTO[]; folders: FolderDTO[]; library: MediaDTO[]; defaultTime: string }) {
  const router = useRouter();
  const toast = useToast();
  const visibleGroups = groups.filter((g) => !g.hidden);
  // Several groups can be picked; each gets its own post with the same content.
  const [groupIds, setGroupIds] = useState<string[]>([]);
  // Picking is a flow: choose one or many, pick, then the list collapses to the picks so scrolling can't add one by mistake.
  const [sendMode, setSendMode] = useState<"one" | "many" | null>(null);
  const [picked, setPicked] = useState(false);
  const resetSelection = () => { setGroupIds([]); setPicked(false); };
  const [format, setFormat] = useState<Format | null>(null);
  const [media, setMedia] = useState<MediaDTO[]>([]);
  const [uploading, setUploading] = useState<Uploading[]>([]);
  const [caption, setCaption] = useState("");
  const [title, setTitle] = useState("");
  const [music, setMusic] = useState<Track | null>(null);
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const defaultWhen = () => {
    const d = new Date(Date.now() + 864e5);
    const [h, m] = defaultTime.split(":").map(Number);
    d.setHours(h || 18, m || 0, 0, 0);
    return toLocalInput(d);
  };
  const [when, setWhen] = useState(defaultWhen);
  const [uploaded, setUploaded] = useState<MediaDTO[]>([]);
  const [restored, setRestored] = useState(false);
  const [arranging, setArranging] = useState(false);
  // Lock freezes group + post type so a stray tap can't change them.
  const [locked, setLocked] = useState(false);
  const [picker, setPicker] = useState(false);
  const [editingVideo, setEditingVideo] = useState<MediaDTO | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [mobileTab, setMobileTab] = useState<"edit" | "preview">("edit");
  const fileInput = useRef<HTMLInputElement>(null);

  const chosen = groups.filter((g) => groupIds.includes(g.id));
  const accounts = chosen.flatMap((g) => g.accounts);
  const mimes = media.map((m) => m.mime);
  const previewAccount = accounts.find((a) => a.platform === "instagram") ?? accounts[0] ?? null;
  const igAccount = accounts.find((a) => a.platform === "instagram" && a.provider === "postiz");
  const hasYouTube = accounts.some((a) => a.platform === "youtube");
  const showMusic = format === "reel" && !!igAccount;
  const maxItems = format === "reel" ? 1 : CAROUSEL_MAX;

  const targetFits = useMemo(
    () => accounts.map((a) => ({ account: a, fit: format && media.length ? supports(a.platform, format, mimes) : null })),
    [groupIds.join(), groups, format, media.length, mimes.join()], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const liveTargets = targetFits.filter((t) => !excluded.has(t.account.id) && (t.fit?.ok ?? true) && t.account.status === "connected");

  // Switching format trims media that no longer fits.
  useEffect(() => {
    if (format === "reel" && (media.length > 1 || (media[0] && !media[0].mime.startsWith("video/")))) {
      const firstVideo = media.find((m) => m.mime.startsWith("video/"));
      setMedia(firstVideo ? [firstVideo] : []);
      toast("A reel holds one video, so extra items were removed");
    }
    if (format !== "reel") setMusic(null);
  }, [format]); // eslint-disable-line react-hooks/exhaustive-deps

  // Restore after the format effect above, so restored music is not wiped on mount.
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORE) || "null");
      if (saved) {
        const alive = new Set(library.map((m) => m.id));
        const ids: string[] = (saved.groupIds ?? (saved.groupId ? [saved.groupId] : [])).filter((id: string) => visibleGroups.some((g) => g.id === id));
        if (ids.length) setGroupIds(ids);
        // Older drafts (and Duplicate) carry no mode: infer it and show the picks collapsed.
        setSendMode(saved.sendMode ?? (ids.length ? (ids.length > 1 ? "many" : "one") : null));
        setPicked(saved.picked ?? ids.length > 0);
        setFormat(saved.format ?? null);
        setMedia((saved.media ?? []).filter((m: MediaDTO) => alive.has(m.id)));
        setCaption(saved.caption ?? "");
        setTitle(saved.title ?? "");
        setMusic(saved.music ?? null);
        setExcluded(new Set(saved.excluded ?? []));
        setLocked(!!saved.locked);
        if (saved.when) setWhen(saved.when);
      }
    } catch {
      localStorage.removeItem(STORE);
    }
    setRestored(true);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!restored) return;
    localStorage.setItem(STORE, JSON.stringify({ groupIds, sendMode, picked, format, media, caption, title, music, excluded: [...excluded], when, locked }));
  }, [restored, groupIds, sendMode, picked, format, media, caption, title, music, excluded, when, locked]);

  // A group hidden via Arrange can't stay selected.
  useEffect(() => {
    if (!restored) return;
    const keep = groupIds.filter((id) => visibleGroups.some((g) => g.id === id));
    if (keep.length !== groupIds.length) { setGroupIds(keep); if (!keep.length) setPicked(false); }
  }, [groups, restored]); // eslint-disable-line react-hooks/exhaustive-deps

  function clearAll() {
    localStorage.removeItem(STORE);
    setGroupIds([]);
    setSendMode(null);
    setPicked(false);
    setFormat(null);
    setMedia([]);
    setCaption("");
    setTitle("");
    setMusic(null);
    setExcluded(new Set());
    setWhen(defaultWhen());
    setLocked(false);
    toast("Cleared");
  }

  function addMedia(items: MediaDTO[]) {
    setMedia((cur) => {
      let next = [...cur, ...items.filter((i) => !cur.some((c) => c.id === i.id))];
      if (format === "reel") next = next.filter((m) => m.mime.startsWith("video/")).slice(-1);
      if (next.length > maxItems) toast(`A carousel takes up to ${CAROUSEL_MAX} items`, "error");
      return next.slice(0, maxItems);
    });
  }

  async function onFiles(files: FileList | File[]) {
    const list = Array.from(files);
    if (format === "reel" && list.some((f) => !f.type.startsWith("video/"))) toast("Reels need a video file", "error");
    for (const file of list) {
      const key = `${file.name}-${Date.now()}-${Math.random()}`;
      setUploading((u) => [...u, { key, name: file.name, pct: 0 }]);
      try {
        const m = await uploadFile(file, (pct) => setUploading((u) => u.map((x) => (x.key === key ? { ...x, pct } : x))));
        addMedia([m]);
        setUploaded((u) => [m, ...u]);
      } catch (e) {
        toast(`${file.name}: ${(e as Error).message}`, "error");
      } finally {
        setUploading((u) => u.filter((x) => x.key !== key));
      }
    }
  }

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  function onDragEnd(e: DragEndEvent) {
    if (!e.over || e.active.id === e.over.id) return;
    setMedia((m) => arrayMove(m, m.findIndex((x) => x.id === e.active.id), m.findIndex((x) => x.id === e.over!.id)));
  }

  const problem =
    !chosen.length ? "Pick a group" :
    !format ? "Choose Reel or Carousel" :
    !media.length ? "Add media" :
    uploading.length ? "Wait for uploads to finish" :
    format === "carousel" && media.length < 2 ? "A carousel needs at least 2 items" :
    !liveTargets.length ? "No selected channel can take this post" : null;

  async function submit(mode: "schedule" | "now" | "draft") {
    if (problem) return toast(problem, "error");
    if (mode === "schedule" && new Date(when).getTime() < Date.now()) return toast("Pick a time in the future", "error");
    setBusy(mode);
    try {
      // One post per group, so each group keeps its own queue entry and status.
      const done: string[] = [];
      for (const g of chosen) {
        if (!liveTargets.some((t) => g.accounts.some((a) => a.id === t.account.id))) continue;
        try {
          await api("/api/posts", {
            method: "POST",
            json: {
              groupId: g.id, format, caption, title, music: showMusic ? music : null,
              mediaIds: media.map((m) => m.id),
              scheduledAt: mode === "now" ? null : new Date(when).toISOString(),
              mode,
              excludedAccountIds: [...excluded],
            },
          });
          done.push(g.id);
        } catch (e) {
          // Keep only the groups that failed selected, so a retry doesn't double-post.
          if (done.length) setGroupIds(groupIds.filter((id) => !done.includes(id)));
          throw new Error(`${g.name}: ${(e as Error).message}${done.length ? ` (${done.length} other group${done.length > 1 ? "s" : ""} already sent)` : ""}`);
        }
      }
      localStorage.removeItem(STORE);
      toast(mode === "now" ? `Publishing to ${liveTargets.length} channels` : mode === "draft" ? "Saved as draft" : `Scheduled on ${liveTargets.length} channels`);
      router.push("/queue");
      router.refresh();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }

  if (!groups.length) {
    return (
      <div className="mx-auto max-w-[1180px] px-4 py-8 md:px-10 md:py-12">
        <PageHeader title="Create" />
        <div className="rounded-[28px] border border-line bg-surface px-6 py-16 text-center">
          <p className="font-display text-[20px] ">Start with a group</p>
          <p className="mx-auto mt-2 max-w-[44ch] text-muted">Groups bundle a brand&rsquo;s Instagram, YouTube, Facebook and TikTok so one post reaches all of them.</p>
          <Button variant="primary" className="mt-6" onClick={() => router.push("/setup")}>Set up groups</Button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1180px] px-4 py-8 md:px-10 md:py-12">
      <PageHeader
        title="Create"
        sub="Pick one or more groups; every channel in them gets the post. Your work is saved on this device until you post it."
        actions={
          <Button size="sm" variant="ghost" onClick={() => confirm("Clear the group, media, caption and settings?") && clearAll()}>
            <RotateCcw className="size-3.5" /> Clear all
          </Button>
        }
      />

      <div className="sticky top-[52px] z-20 mb-6 grid grid-cols-2 rounded-full bg-elev/90 p-[3px] backdrop-blur-xl lg:hidden" role="tablist">
        {(["edit", "preview"] as const).map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={mobileTab === t}
            onClick={() => setMobileTab(t)}
            className={`relative rounded-full py-[7px] text-[13px] font-semibold capitalize transition-colors ${mobileTab === t ? "text-ink" : "text-muted"}`}
          >
            {mobileTab === t && <motion.span layoutId="create-seg" className="absolute inset-0 rounded-full bg-[#636366]/60 shadow-[0_2px_8px_rgba(0,0,0,0.4)]" transition={{ type: "spring", stiffness: 520, damping: 40 }} />}
            <span className="relative">{t}</span>
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_340px] xl:gap-16">
        <div className={`min-w-0 space-y-10 ${mobileTab === "preview" ? "hidden lg:block" : ""}`}>
          {/* Group */}
          <Section
            title={groupIds.length > 1 ? `Send to · ${groupIds.length} groups` : "Send to"}
            aside={
              <span className="flex items-center gap-1">
                {!locked && sendMode && (groupIds.length > 0 || picked) && (
                  <button onClick={resetSelection} className="flex min-h-10 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium text-muted hover:bg-elev hover:text-ink">
                    <RotateCcw className="size-3.5" /> Reset selection
                  </button>
                )}
                {!locked && !picked && (
                  <button onClick={() => setArranging(true)} className="flex min-h-10 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium text-muted hover:bg-elev hover:text-ink">
                    <ArrowUpDown className="size-3.5" /> Arrange
                  </button>
                )}
                <button
                  onClick={() => setLocked((l) => !l)}
                  aria-pressed={locked}
                  className={`flex min-h-10 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium transition-colors ${
                    locked ? "bg-accent/15 text-accent" : "text-muted hover:bg-elev hover:text-ink"
                  }`}
                >
                  {locked ? <Lock className="size-3.5" /> : <LockOpen className="size-3.5" />} {locked ? "Locked" : "Lock"}
                </button>
              </span>
            }
          >
            {!sendMode ? (
              <div className="grid grid-cols-2 gap-3">
                {([
                  { id: "one", icon: User, label: "Post to one account", hint: "Tap it and you're set" },
                  { id: "many", icon: Users, label: "Post to many accounts", hint: "Pick several, then Done" },
                ] as const).map(({ id, icon: Icon, label, hint }) => (
                  <button key={id} onClick={() => setSendMode(id)} className="flex flex-col items-start gap-2 rounded-2xl border border-line p-4 text-left transition-colors hover:border-line-strong">
                    <Icon className="size-5" />
                    <span className="text-[15px] font-semibold">{label}</span>
                    <span className="text-[12.5px] text-muted">{hint}</span>
                  </button>
                ))}
              </div>
            ) : (
            <>
            {!picked && !locked && (
              <div className="mb-3 flex items-center gap-2">
                <div role="tablist" aria-label="Post to" className="flex rounded-lg bg-elev p-0.5">
                  {([["one", "One account"], ["many", "Many accounts"]] as const).map(([id, label]) => (
                    <button
                      key={id}
                      role="tab"
                      aria-selected={sendMode === id}
                      onClick={() => { setSendMode(id); setGroupIds([]); }}
                      className={`h-8 rounded-md px-3 text-[12.5px] font-medium ${sendMode === id ? "bg-elev2 text-ink" : "text-muted hover:text-ink"}`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {sendMode === "many" && (
                  <Button size="sm" variant="primary" className="ml-auto" disabled={!groupIds.length} onClick={() => setPicked(true)}>
                    Done{groupIds.length ? ` · ${groupIds.length}` : ""}
                  </Button>
                )}
              </div>
            )}
            {[
              ...folders.map((f) => ({ key: f.id, label: f.name, list: visibleGroups.filter((g) => g.folderId === f.id) })),
              { key: "none", label: folders.length ? "Ungrouped" : "", list: visibleGroups.filter((g) => !g.folderId || !folders.some((f) => f.id === g.folderId)) },
            ].map((b) => ({ ...b, list: picked || locked ? b.list.filter((g) => groupIds.includes(g.id)) : b.list })).filter((b) => b.list.length).map((b) => (
            <motion.div key={b.key} layout className="mb-3 last:mb-0">
            {b.label && !picked && !locked && <div className="mb-1.5 text-[11.5px] font-semibold text-faint">{b.label}</div>}
            <div className={`gap-2 ${picked || locked ? "flex flex-wrap" : "grid grid-cols-2 sm:flex sm:flex-wrap"}`}>
              <AnimatePresence initial={false} mode="popLayout">
              {b.list.map((g) => {
                const on = groupIds.includes(g.id);
                return (
                  <motion.button
                    key={g.id}
                    layout
                    initial={{ opacity: 0, scale: 0.92 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.92 }}
                    transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
                    onClick={() => {
                      if (locked || picked) return;
                      if (sendMode === "one") { setGroupIds([g.id]); setPicked(true); }
                      else setGroupIds((ids) => (on ? ids.filter((id) => id !== g.id) : [...ids, g.id]));
                    }}
                    disabled={!g.accounts.length}
                    aria-pressed={on}
                    className={`flex min-h-11 min-w-0 items-center gap-2 rounded-xl border px-2 py-1.5 transition-[border-color,background] duration-200 disabled:opacity-40 sm:pr-3 ${
                      on ? "border-ink bg-elev" : "border-line hover:border-line-strong"
                    }`}
                  >
                    <span className="flex shrink-0">
                      {g.accounts.map((a, i) => (
                        <span key={a.id} className={i ? "-ml-2" : ""} style={{ zIndex: g.accounts.length - i }}>
                          <Avatar account={a} size={22} ring={false} badge={false} />
                        </span>
                      ))}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-left text-[13px] font-semibold">{g.name}</span>
                    {on && (locked ? <Lock className="size-3.5 shrink-0 text-accent" /> : <Check className="size-4 shrink-0 text-accent" />)}
                  </motion.button>
                );
              })}
              </AnimatePresence>
            </div>
            </motion.div>
            ))}
            </>
            )}
          </Section>

          {/* Format: asked before anything else about the post */}
          <Section title="What are you posting?">
            <div className="grid grid-cols-2 gap-3">
              {([
                { id: "reel", icon: Clapperboard, label: "Reel", hint: "One vertical video" },
                { id: "carousel", icon: GalleryHorizontalEnd, label: "Carousel", hint: `2–${CAROUSEL_MAX} photos or videos` },
              ] as const).map(({ id, icon: Icon, label, hint }) => {
                const on = format === id;
                return (
                  <button
                    key={id}
                    onClick={() => !locked && setFormat(id)}
                    aria-pressed={on}
                    disabled={locked && !on}
                    className={`relative flex flex-col items-start gap-6 overflow-hidden rounded-2xl border p-5 text-left transition-[border-color,background,opacity] duration-300 disabled:opacity-35 ${
                      on ? "border-ink bg-elev" : "border-line hover:border-line-strong hover:bg-surface"
                    }`}
                  >
                    <Icon className="size-7" strokeWidth={1.6} />
                    <span>
                      <span className="block font-display text-[20px] leading-none">{label}</span>
                      <span className="mt-1.5 block text-[13px] text-muted">{hint}</span>
                    </span>
                    {on && (
                      <motion.span layoutId="format-check" className="absolute top-4 right-4 flex size-6 items-center justify-center rounded-full bg-accent">
                        <Check className="size-3.5" strokeWidth={3} />
                      </motion.span>
                    )}
                  </button>
                );
              })}
            </div>
          </Section>

          <div className={`space-y-10 transition-opacity duration-500 ${format ? "" : "pointer-events-none opacity-30"}`} aria-disabled={!format}>
            {/* Media */}
            <Section title={format === "reel" ? "Video" : "Media"} aside={format === "carousel" ? `${media.length}/${CAROUSEL_MAX}` : undefined}>
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => { e.preventDefault(); if (format) onFiles(e.dataTransfer.files); }}
                className="rounded-2xl border border-dashed border-line-strong p-4"
              >
                {media.length > 0 && (
                  <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
                    <SortableContext items={media.map((m) => m.id)} strategy={horizontalListSortingStrategy}>
                      <div className="mb-4 flex gap-3 overflow-x-auto pb-1 no-scrollbar">
                        {media.map((m, i) => (
                          <Thumb key={m.id} m={m} index={i} showIndex={format === "carousel"} onEdit={format === "carousel" ? () => setEditingVideo(m) : undefined} onRemove={() => setMedia((x) => x.filter((y) => y.id !== m.id))} />
                        ))}
                      </div>
                    </SortableContext>
                  </DndContext>
                )}
                {format === "reel" && media[0]?.mime.startsWith("video/") && (
                  <Button onClick={() => setEditingVideo(media[0])} className="mb-1 w-full">
                    <Scissors className="size-4" /> Edit video <span className="font-normal text-muted">· trim, split, sound</span>
                  </Button>
                )}
                {uploading.map((u) => (
                  <div key={u.key} className="mb-3 rounded-xl bg-elev px-3 py-2.5 text-[12.5px]">
                    <div className="flex justify-between"><span className="truncate">{u.name}</span><span className="tabular text-muted">{u.pct}%</span></div>
                    <div className="mt-2 h-1 overflow-hidden rounded-full bg-elev2">
                      <div className="h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${u.pct}%` }} />
                    </div>
                  </div>
                ))}
                {media.length < maxItems && (
                  <div className="flex flex-col items-center gap-3 py-6 text-center sm:flex-row sm:justify-center">
                    <ImagePlus className="hidden size-6 text-faint sm:block" strokeWidth={1.5} />
                    <span className="text-[13px] text-muted">Drop files here or</span>
                    <div className="flex gap-2">
                      <Button size="sm" onClick={() => fileInput.current?.click()}><Upload className="size-3.5" /> Upload</Button>
                      <Button size="sm" onClick={() => setPicker(true)}><Images className="size-3.5" /> From gallery</Button>
                    </div>
                  </div>
                )}
                <input
                  ref={fileInput}
                  type="file"
                  hidden
                  multiple={format === "carousel"}
                  accept={format === "reel" ? "video/mp4,video/quicktime,video/webm" : ACCEPT}
                  onChange={(e) => { if (e.target.files) onFiles(e.target.files); e.target.value = ""; }}
                />
              </div>
              {format === "carousel" && media.length > 1 && <p className="mt-2 text-[12px] text-faint">Drag to reorder slides.</p>}
            </Section>

            {/* Caption */}
            <Section title="Caption" aside={<span className={`tabular ${caption.length > 2200 ? "text-danger" : ""}`}>{caption.length}/2200</span>}>
              <textarea
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                rows={5}
                placeholder="Write a caption… #hashtags work on every platform"
                className="field resize-y leading-relaxed"
              />
              {(caption.match(/#[\p{L}\p{N}_]+/gu)?.length ?? 0) > 30 && (
                <p className="mt-2 text-[12.5px] text-warn">Instagram allows at most 30 hashtags; it rejects posts with more.</p>
              )}
              {hasYouTube && format === "reel" && (
                <label className="mt-4 block">
                  <span className="mb-2 flex justify-between text-[13px] text-muted">
                    YouTube title <span className="tabular">{title.length}/100</span>
                  </span>
                  <input value={title} onChange={(e) => setTitle(e.target.value.slice(0, 100))} placeholder="Defaults to the first line of the caption" className="field" />
                </label>
              )}
            </Section>

            {/* Music: Instagram carousels only */}
            <AnimatePresence initial={false}>
              {showMusic && (
                <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }} className="overflow-hidden">
                  <Section title="Music" aside="Instagram only">
                    <MusicPicker accountId={igAccount!.id} value={music} onChange={setMusic} />
                  </Section>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Channels */}
            <Section title="Channels" aside={`${liveTargets.length} of ${targetFits.length} on`}>
              <div className="overflow-hidden rounded-2xl border border-line">
                {targetFits.map(({ account: a, fit }) => {
                  const off = a.status !== "connected";
                  const blocked = fit && !fit.ok;
                  return (
                    <div key={a.id} className="flex items-center gap-3 border-b border-line px-4 py-3 last:border-b-0">
                      <Avatar account={a} size={38} />
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-semibold">{a.name}</div>
                        <div className={`truncate text-[12px] ${blocked || off ? "text-warn" : "text-muted"}`}>
                          {off ? "Reconnect needed, will be skipped" : blocked ? fit.reason : PLATFORM_LABEL[a.platform]}
                          {!off && !blocked && musicApplies(a.platform, format ?? "reel") && music ? " · with music" : ""}
                        </div>
                      </div>
                      <Toggle
                        label={`Post to ${a.name}`}
                        checked={!excluded.has(a.id) && !blocked && !off}
                        disabled={!!blocked || off}
                        onChange={(v) => setExcluded((s) => { const n = new Set(s); if (v) n.delete(a.id); else n.add(a.id); return n; })}
                      />
                    </div>
                  );
                })}
              </div>
            </Section>

            {/* When */}
            <Section title="When">
              <div className="flex flex-col gap-3 sm:flex-row">
                <input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} className="field tabular sm:max-w-[260px]" aria-label="Publish date and time" />
                <div className="flex flex-1 flex-wrap gap-2">
                  <Button variant="primary" onClick={() => submit("schedule")} loading={busy === "schedule"} disabled={!!busy} className="flex-1 sm:flex-none">
                    Schedule
                  </Button>
                  <Button onClick={() => submit("now")} loading={busy === "now"} disabled={!!busy}>
                    <Send className="size-4" /> Post now
                  </Button>
                  <Button variant="ghost" onClick={() => submit("draft")} loading={busy === "draft"} disabled={!!busy}>
                    Save draft
                  </Button>
                </div>
              </div>
              {problem && <p className="mt-3 text-[12.5px] text-faint">{problem}.</p>}
            </Section>
          </div>
        </div>

        <aside className={`min-w-0 ${mobileTab === "edit" ? "hidden lg:block" : ""}`}>
          <div className="lg:sticky lg:top-10">
            <PhonePreview format={format ?? "reel"} media={media} account={previewAccount} caption={caption} music={showMusic ? music : null} />
            <p className="mt-1 text-center text-[12px] text-faint">Instagram preview{previewAccount ? ` · ${previewAccount.name}` : ""}</p>
          </div>
        </aside>
      </div>

      <AnimatePresence>
        {editingVideo && (
          <VideoEditor
            m={editingVideo}
            onClose={() => setEditingVideo(null)}
            onSaved={(n) => {
              setMedia((list) => list.map((x) => (x.id === editingVideo.id ? n : x)));
              setUploaded((u) => [n, ...u]);
              setEditingVideo(null);
              toast(`Saved, now ${fmtTime(n.duration ?? 0)}. The original stays in the gallery.`);
            }}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>{arranging && <GroupArranger groups={groups} folders={folders} onClose={() => setArranging(false)} />}</AnimatePresence>

      <AnimatePresence>
        {picker && (
          <GalleryPicker
            library={[...uploaded, ...library.filter((m) => !uploaded.some((u) => u.id === m.id))]}
            selected={media.map((m) => m.id)}
            filter={format === "reel" ? "video" : null}
            onClose={() => setPicker(false)}
            onPick={(items) => { addMedia(items); setPicker(false); }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

function Section({ title, aside, children }: { title: string; aside?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section>
      <div className="mb-3 flex items-baseline justify-between">
        <h2 className="text-[13px] font-semibold text-muted">{title}</h2>
        {aside && <span className="text-[12px] text-faint">{aside}</span>}
      </div>
      {children}
    </section>
  );
}

function Thumb({ m, index, showIndex, onRemove, onEdit }: { m: MediaDTO; index: number; showIndex: boolean; onRemove: () => void; onEdit?: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: m.id });
  const isVideo = m.mime.startsWith("video/");
  return (
    // Sortable wrapper holds the tile and, for videos, a full Edit button under it (not a drag handle).
    <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition, zIndex: isDragging ? 10 : undefined }} className="flex w-[96px] shrink-0 flex-col gap-2">
    <div
      className={`relative h-[124px] w-full cursor-grab touch-none overflow-hidden rounded-xl bg-elev active:cursor-grabbing ${isDragging ? "scale-105 shadow-[0_16px_32px_-8px_rgba(0,0,0,0.9)]" : ""}`}
      {...attributes}
      {...listeners}
    >
      <MediaTile m={m} />
      {isCutOff(m) && <span className="absolute inset-x-1.5 top-8 rounded-md bg-danger px-1 py-0.5 text-center text-[10.5px] font-semibold text-white">Cut off, re-upload</span>}
      {showIndex && <span className="tabular absolute top-1.5 left-1.5 rounded-md bg-black/70 px-1.5 text-[11px] font-semibold">{index + 1}</span>}

      <button
        aria-label="Remove"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={onRemove}
        className="absolute top-1.5 right-1.5 flex size-6 items-center justify-center rounded-full bg-black/75 hover:bg-black"
      >
        <X className="size-3.5" />
      </button>
    </div>
    {isVideo && onEdit && (
      <Button size="sm" onClick={onEdit} className="w-full">
        <Scissors className="size-3.5" /> Edit
      </Button>
    )}
    </div>
  );
}

function MusicPicker({ accountId, value, onChange }: { accountId: string; value: Track | null; onChange: (t: Track | null) => void }) {
  const [q, setQ] = useState("");
  // "music" = songs cleared for apps (few hits); "sound" = other creators' reel audio, where popular songs live.
  const [kind, setKind] = useState<"music" | "sound">("music");
  const [tracks, setTracks] = useState<Track[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // One player for the whole list: tapping another song's play stops the current one.
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  useEffect(() => () => audio.current?.pause(), []);
  const toggle = (t: Track) => {
    audio.current ??= new Audio();
    const a = audio.current;
    if (playing === t.id) { a.pause(); setPlaying(null); return; }
    a.src = t.previewUrl!;
    a.onended = a.onerror = () => setPlaying(null);
    a.play().then(() => setPlaying(t.id)).catch(() => setPlaying(null));
  };
  const play = (t: Track) =>
    t.previewUrl ? (
      <button
        type="button"
        onClick={() => toggle(t)}
        aria-label={playing === t.id ? `Stop ${t.title}` : `Play ${t.title}`}
        className="flex size-9 shrink-0 items-center justify-center rounded-full bg-elev2 text-ink transition-colors hover:bg-[#3a3a3c]"
      >
        {playing === t.id ? <Pause className="size-4" /> : <Play className="size-4 translate-x-px" />}
      </button>
    ) : null;

  useEffect(() => {
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const r = await api<{ tracks: Track[] }>(`/api/music?accountId=${accountId}&type=${kind}&q=${encodeURIComponent(q)}`, { signal: ctrl.signal });
        setTracks(r.tracks);
      } catch (e) {
        if (!ctrl.signal.aborted) setError((e as Error).message);
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
    }, 350);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [q, accountId, kind]);

  return (
    <div className="rounded-2xl border border-line p-3">
      {value && (
        <div className="mb-3 flex items-center gap-3 rounded-xl bg-elev px-3 py-2.5">
          <TrackArt t={value} />
          <div className="min-w-0 flex-1">
            <div className="truncate font-semibold">{value.title}</div>
            <div className="truncate text-[12px] text-muted">{value.artist}</div>
          </div>
          {play(value)}
          <Button size="sm" variant="ghost" onClick={() => onChange(null)}>Remove</Button>
        </div>
      )}
      {value && (
        <div className="mb-3 grid gap-1 rounded-xl bg-elev px-3 py-2">
          {([["audio_volume", "Music", 50], ["video_volume", "Original sound", 100]] as const).map(([k, label, def]) => (
            <div key={k} className="flex items-center gap-3">
              <span className="w-[104px] shrink-0 text-[12.5px] text-muted">{label}</span>
              <RangeSlider label={`${label} volume`} value={[value[k] ?? def]} onChange={([v]) => onChange({ ...value, [k]: v })} />
              <span className="tabular w-10 shrink-0 text-right text-[12.5px] font-semibold">{value[k] ?? def}%</span>
              {k === "audio_volume" && (
                <button
                  type="button"
                  onClick={() => onChange({ ...value, audio_volume: 1 })}
                  aria-pressed={value.audio_volume === 1}
                  className={`h-8 shrink-0 rounded-full px-3 text-[12px] font-semibold transition-colors ${value.audio_volume === 1 ? "bg-accent text-white" : "bg-elev2 text-muted hover:text-ink"}`}
                >
                  1%
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      <div role="tablist" aria-label="Audio type" className="mb-2 flex rounded-lg bg-elev p-0.5">
        {([["music", "Music"], ["sound", "Reel sounds"]] as const).map(([k, label]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={kind === k}
            onClick={() => { setKind(k); setTracks(null); }}
            className={`h-8 flex-1 rounded-md text-[12.5px] font-medium ${kind === k ? "bg-elev2 text-ink" : "text-muted hover:text-ink"}`}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-faint" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={kind === "music" ? "Search songs, or browse trending" : "Search reel sounds, e.g. One Dance"}
          className="field pl-10"
          aria-label="Search music"
        />
      </div>
      <div className="mt-2 max-h-[260px] overflow-y-auto">
        {loading && !tracks && <p className="px-2 py-4 text-[13px] text-muted">Loading music…</p>}
        {error && <p className="px-2 py-4 text-[13px] text-warn">Music unavailable: {error}</p>}
        {tracks?.length === 0 && !error && <p className="px-2 py-4 text-[13px] text-muted">No songs match “{q}”.</p>}
        {!q && tracks?.length && !tracks.some((t) => t.previewUrl) ? (
          <p className="px-2 pb-1 text-[12px] text-faint">Instagram has no previews for trending songs. Search a song, or try Reel sounds for popular tracks.</p>
        ) : null}
        {tracks?.map((t) => (
          <div key={t.id} className={`flex items-center gap-2 rounded-xl pr-2 transition-colors hover:bg-elev ${value?.id === t.id ? "bg-elev" : ""}`}>
            <button
              onClick={() => onChange({ ...t, audio_volume: value?.audio_volume ?? 50, video_volume: value?.video_volume ?? 100 })}
              className="flex min-w-0 flex-1 items-center gap-3 px-2 py-2 text-left"
            >
              <TrackArt t={t} />
              <span className="min-w-0 flex-1">
                <span className="block truncate">{t.title}</span>
                <span className="block truncate text-[12px] text-muted">{t.artist}</span>
              </span>
              {value?.id === t.id && <Check className="size-4 text-accent" />}
            </button>
            {play(t)}
          </div>
        ))}
      </div>
    </div>
  );
}

function TrackArt({ t }: { t: Track }) {
  return t.image ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={t.image} alt="" className="size-10 shrink-0 rounded-lg object-cover" />
  ) : (
    <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-elev2"><Music2 className="size-4 text-muted" /></span>
  );
}

function GalleryPicker({ library, selected, filter, onClose, onPick }: {
  library: MediaDTO[]; selected: string[]; filter: "video" | null; onClose: () => void; onPick: (m: MediaDTO[]) => void;
}) {
  const [chosen, setChosen] = useState<string[]>([]);
  const items = library.filter((m) => !selected.includes(m.id) && (!filter || m.mime.startsWith("video/")));
  const single = filter === "video";
  return (
    <>
      <motion.div className="fixed inset-0 z-40 bg-black/75" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
      <motion.div
        role="dialog"
        aria-label="Choose from gallery"
        className="fixed inset-x-0 bottom-0 z-50 flex max-h-[85dvh] flex-col sheet rounded-t-[34px] border border-line md:inset-x-auto md:top-1/2 md:bottom-auto md:left-1/2 md:w-[760px] md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-[28px]"
        initial={{ opacity: 0, y: 40 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 40 }}
        transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
      >
        <div className="flex items-center justify-between border-b border-line px-6 py-4">
          <span className="font-display text-[18px] ">Gallery</span>
          <button onClick={onClose} aria-label="Close" className="rounded-full p-2 hover:bg-elev"><X className="size-5" /></button>
        </div>
        {/* Scroll box and grid stay separate: a grid that is itself the flex-1 scroller squeezes its rows and the tiles overlap. */}
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {items.length === 0 && <p className="col-span-full py-12 text-center text-muted">Nothing here yet. Upload from the Create page or the Gallery.</p>}
          {items.map((m) => {
            const on = chosen.includes(m.id);
            return (
              <button
                key={m.id}
                onClick={() => setChosen((c) => (single ? [m.id] : on ? c.filter((x) => x !== m.id) : [...c, m.id]))}
                className={`relative aspect-[4/5] overflow-hidden rounded-lg bg-elev ring-2 transition ${on ? "ring-accent" : "ring-transparent"}`}
              >
                <MediaTile m={m} />
                {on && (
                  <span className="tabular absolute top-1.5 right-1.5 flex size-6 items-center justify-center rounded-full bg-accent text-[12px] font-bold">
                    {single ? <Check className="size-3.5" /> : chosen.indexOf(m.id) + 1}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        </div>
        <div className="flex justify-end gap-2 border-t border-line px-6 py-4" style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!chosen.length} onClick={() => onPick(chosen.map((id) => library.find((m) => m.id === id)!))}>
            Add {chosen.length || ""}
          </Button>
        </div>
      </motion.div>
    </>
  );
}

/** Drag to set group order, eye to hide a group from the Create page. Works with touch via the grip handle. */
function GroupArranger({ groups, folders, onClose }: { groups: GroupDTO[]; folders: FolderDTO[]; onClose: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const [order, setOrder] = useState(groups);
  const [hidden, setHidden] = useState<Set<string>>(new Set(groups.filter((g) => g.hidden).map((g) => g.id)));
  const [saving, setSaving] = useState(false);
  useEscape(onClose);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));
  const folderName = (id: string | null) => folders.find((f) => f.id === id)?.name;

  function onDragEnd(e: DragEndEvent) {
    if (!e.over || e.active.id === e.over.id) return;
    setOrder((o) => arrayMove(o, o.findIndex((g) => g.id === e.active.id), o.findIndex((g) => g.id === e.over!.id)));
  }

  async function save() {
    setSaving(true);
    try {
      await api("/api/groups/order", { method: "POST", json: { ids: order.map((g) => g.id), hidden: [...hidden] } });
      toast("Groups arranged");
      router.refresh();
      onClose();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <motion.div className="fixed inset-0 z-40 bg-black/70" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
      <motion.div
        role="dialog"
        aria-label="Arrange groups"
        className="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[88dvh] w-full max-w-[560px] flex-col sheet rounded-t-[34px] border border-line md:top-1/2 md:bottom-auto md:-translate-y-1/2 md:rounded-[28px]"
        initial={{ opacity: 0, y: 40 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 40 }}
        transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
      >
        <div className="flex items-center justify-between border-b border-line px-5 py-3">
          <div>
            <div className="text-[17px] font-semibold">Arrange groups</div>
            <div className="text-[12.5px] text-muted">Drag to reorder. Hidden groups don&rsquo;t show on Create.</div>
          </div>
          <button onClick={onClose} aria-label="Close" className="flex size-11 items-center justify-center rounded-full hover:bg-elev">
            <X className="size-5" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-3">
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
            <SortableContext items={order.map((g) => g.id)} strategy={verticalListSortingStrategy}>
              <ul className="space-y-1.5">
                {order.map((g) => (
                  <ArrangeRow
                    key={g.id}
                    group={g}
                    folder={folderName(g.folderId)}
                    hidden={hidden.has(g.id)}
                    onToggle={() => setHidden((h) => { const n = new Set(h); if (n.has(g.id)) n.delete(g.id); else n.add(g.id); return n; })}
                  />
                ))}
              </ul>
            </SortableContext>
          </DndContext>
        </div>
        <div className="flex justify-end gap-2 border-t border-line px-5 py-3" style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={save} loading={saving}>Save</Button>
        </div>
      </motion.div>
    </>
  );
}

function ArrangeRow({ group, folder, hidden, onToggle }: { group: GroupDTO; folder?: string; hidden: boolean; onToggle: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: group.id });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`flex items-center gap-2 rounded-2xl border bg-elev py-1.5 pr-1.5 pl-1 ${isDragging ? "relative z-10 border-line-strong shadow-[0_16px_32px_-8px_rgba(0,0,0,0.9)]" : "border-transparent"}`}
    >
      <button {...attributes} {...listeners} aria-label={`Drag ${group.name}`} className="flex size-11 shrink-0 cursor-grab touch-none items-center justify-center rounded-xl text-faint active:cursor-grabbing">
        <GripVertical className="size-5" />
      </button>
      <span className={`flex ${hidden ? "opacity-35" : ""}`}>
        {group.accounts.slice(0, 4).map((a, i) => (
          <span key={a.id} className={i ? "-ml-2" : ""} style={{ zIndex: 4 - i }}>
            <Avatar account={a} size={28} badge={false} />
          </span>
        ))}
      </span>
      <span className={`min-w-0 flex-1 ${hidden ? "text-faint" : ""}`}>
        <span className="block truncate font-medium">{group.name}</span>
        {folder && <span className="block truncate text-[12px] text-faint">{folder}</span>}
      </span>
      <button
        onClick={onToggle}
        aria-pressed={!hidden}
        aria-label={hidden ? `Show ${group.name} on Create` : `Hide ${group.name} from Create`}
        className="flex size-11 shrink-0 items-center justify-center rounded-xl text-muted hover:bg-elev2 hover:text-ink"
      >
        {hidden ? <EyeOff className="size-5" /> : <Eye className="size-5" />}
      </button>
    </li>
  );
}

