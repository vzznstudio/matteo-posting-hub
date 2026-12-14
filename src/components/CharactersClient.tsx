"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ImagePlus, X } from "lucide-react";
import type { FolderDTO, GroupDTO } from "@/lib/types";
import { api, Avatar, PageHeader, Toggle, useToast } from "./ui";
import { uploadFile } from "./upload";

const MAX_SHEETS = 20;

/** Character references per posting group: while on, every video Claude makes for the group uses them. */
export function CharactersClient({ groups, folders }: { groups: GroupDTO[]; folders: FolderDTO[] }) {
  const sections = [
    ...folders.map((f) => ({ key: f.id, name: f.name, list: groups.filter((g) => g.folderId === f.id) })),
    { key: "none", name: "No folder", list: groups.filter((g) => !g.folderId || !folders.some((f) => f.id === g.folderId)) },
  ].filter((s) => s.list.length);
  return (
    <div className="mx-auto max-w-[1180px] px-4 py-8 md:px-10 md:py-12">
      <PageHeader
        title="Character references"
        sub="Add up to 20 reference images per character (front, back, side, outfits, expressions) and turn them on. For each video Claude picks the ones that fit: the face always, and an outfit when one matches the video (otherwise the clothing follows the original video). A missing outfit or angle it makes with Seedream 5.5. Turn it off to make videos without them."
      />
      {sections.map((s) => (
        <section key={s.key} className="mb-8">
          <h2 className="mb-3 text-[13px] font-semibold tracking-wide text-muted uppercase">{s.name}</h2>
          <div className="grid gap-3 lg:grid-cols-2">
            {s.list.map((g) => <SheetCard key={g.id} g={g} />)}
          </div>
        </section>
      ))}
    </div>
  );
}

function SheetCard({ g }: { g: GroupDTO }) {
  const router = useRouter();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [pct, setPct] = useState(0);
  const [outfits, setOutfits] = useState(g.outfitsUrl ?? "");
  async function saveOutfits() {
    if (outfits.trim() === (g.outfitsUrl ?? "")) return;
    setBusy("outfits");
    try {
      await save({ outfitsUrl: outfits.trim() }, outfits.trim() ? `${g.name}: outfit ideas saved` : `${g.name}: outfit ideas removed`);
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }

  async function save(json: { sheets?: string[]; sheetOn?: boolean; outfitsUrl?: string }, done: string) {
    await api(`/api/groups/${g.id}`, { method: "PATCH", json });
    toast(done);
    router.refresh();
  }
  async function add(files: FileList | null) {
    const list = [...(files ?? [])].filter((f) => f.type.startsWith("image/")).slice(0, MAX_SHEETS - g.sheets.length);
    if (!list.length) return;
    setBusy("upload");
    try {
      const ids: string[] = [];
      for (const [i, f] of list.entries()) {
        const m = await uploadFile(f, (p) => setPct(Math.round((i * 100 + p) / list.length)), "sheet");
        ids.push(m.id);
      }
      // The first image turns the feature on; later ones keep whatever was chosen.
      await save({ sheets: [...g.sheets.map((s) => s.id), ...ids], ...(g.sheets.length ? {} : { sheetOn: true }) }, `Added ${list.length > 1 ? `${list.length} images` : "the image"} to ${g.name}`);
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(null);
      setPct(0);
      if (input.current) input.current.value = "";
    }
  }
  async function remove(id: string) {
    setBusy(id);
    try {
      await save({ sheets: g.sheets.map((s) => s.id).filter((s) => s !== id) }, `Removed an image from ${g.name}`);
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }
  async function turn(on: boolean) {
    setBusy("toggle");
    try {
      await save({ sheetOn: on }, on ? `${g.name}: references on for every video` : `${g.name}: references off`);
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }

  const on = g.sheetOn && g.sheets.length > 0;
  return (
    <div className={`rounded-2xl border bg-surface p-4 transition-colors ${on ? "border-accent/50" : "border-line"}`}>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="truncate text-[15px] font-semibold">{g.name}</div>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            {g.accounts.map((a) => <Avatar key={a.id} account={a} size={22} ring={false} />)}
            {!g.accounts.length && <span className="text-[12.5px] text-muted">No accounts</span>}
          </div>
        </div>
        <div className="flex items-center gap-2.5">
          <span className={`text-[12.5px] ${on ? "text-ink" : "text-muted"}`}>{on ? "On" : "Off"}</span>
          <Toggle checked={on} disabled={!g.sheets.length || busy !== null} onChange={turn} label={`Use character references for ${g.name}`} />
        </div>
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        {g.sheets.map((s, i) => (
          <div key={s.id} className="group relative">
            <a href={s.url} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-xl border border-line bg-elev">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={s.url} alt={`${g.name} character reference ${i + 1}`} className={`h-[104px] w-[104px] object-contain ${on ? "" : "opacity-55"}`} />
            </a>
            <button
              type="button"
              onClick={() => remove(s.id)}
              disabled={busy !== null}
              aria-label={`Remove character reference ${i + 1} of ${g.name}`}
              className="absolute -top-2 -right-2 grid size-7 place-items-center rounded-full border border-line-strong bg-bg text-muted shadow transition-colors hover:text-ink disabled:opacity-40"
            >
              <X className="size-3.5" />
            </button>
          </div>
        ))}
        {g.sheets.length < MAX_SHEETS && (
          <button
            type="button"
            onClick={() => input.current?.click()}
            disabled={busy !== null}
            className="grid h-[104px] w-[104px] place-items-center rounded-xl border border-dashed border-line-strong text-muted transition-colors hover:border-accent hover:text-ink disabled:opacity-50"
          >
            <span className="flex flex-col items-center gap-1.5 text-[12.5px]">
              <ImagePlus className="size-5" />
              {busy === "upload" ? `${pct}%` : g.sheets.length ? "Add another" : "Add image"}
            </span>
          </button>
        )}
        <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={(e) => add(e.target.files)} />
      </div>
      <p className="mt-3 text-[12.5px] text-muted">
        {!g.sheets.length ? "No reference images yet: videos use the character description on Research > Characters, or a new cast." : on ? "Every new video for this group picks from these images." : "Off: new videos are made without these images."}
      </p>
      <label className="mt-4 block">
        <span className="text-[12.5px] font-medium">Outfit ideas (Pinterest link)</span>
        <input
          type="url"
          inputMode="url"
          className="field mt-1.5 w-full"
          placeholder="https://pinterest.com/pin/…"
          value={outfits}
          onChange={(e) => setOutfits(e.target.value)}
          onBlur={saveOutfits}
          onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
          disabled={busy === "outfits"}
        />
        <span className="mt-1 block text-[12px] text-muted">For each video Claude picks a random outfit from this page and dresses {g.name} in it with Seedream 5.5, so the clothes change from video to video. Needs reference images turned on.</span>
      </label>
    </div>
  );
}
