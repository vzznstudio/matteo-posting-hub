"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { ArrowDown, ArrowUp, ExternalLink, FolderPlus, Link2, Pencil, Plus, RefreshCw, Search, Trash2, X } from "lucide-react";
import type { AccountDTO, FolderDTO, GroupDTO } from "@/lib/types";
import { PLATFORM_LABEL, PLATFORM_ORDER, profileLink } from "@/lib/types";
import { api, Avatar, Button, PageHeader, useEscape, useFinePointer, useToast } from "./ui";

export function SetupClient({ groups, accounts, folders }: { groups: GroupDTO[]; accounts: AccountDTO[]; folders: FolderDTO[] }) {
  const router = useRouter();
  const toast = useToast();
  const [editing, setEditing] = useState<GroupDTO | null>(null);
  const [newName, setNewName] = useState("");
  const [folderName, setFolderName] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [dropOver, setDropOver] = useState<string | null>(null);
  const fine = useFinePointer();

  const membership = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const g of groups) for (const a of g.accounts) m.set(a.id, [...(m.get(a.id) ?? []), g.name]);
    return m;
  }, [groups]);

  async function run(label: string, fn: () => Promise<unknown>, ok?: string) {
    setBusy(label);
    try {
      await fn();
      if (ok) toast(ok);
      router.refresh();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }

  async function refresh() {
    setBusy("refresh");
    try {
      const r = await api<{ count: number; errors: string[] }>("/api/accounts", { method: "POST" });
      if (r.errors.length) toast(`Refreshed with problems: ${r.errors[0]}`, "error");
      else toast(`${r.count} accounts up to date`);
      router.refresh();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }

  async function createGroup(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    setBusy("create");
    try {
      const g = await api<{ id: string; name: string }>("/api/groups", { method: "POST", json: { name: newName } });
      setNewName("");
      router.refresh();
      setEditing({ id: g.id, name: g.name, folderId: null, hidden: false, accounts: [] });
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }

  function createFolder(e: React.FormEvent) {
    e.preventDefault();
    if (!folderName.trim()) return;
    run("folder", () => api("/api/folders", { method: "POST", json: { name: folderName } }), `Folder "${folderName.trim()}" created. Drag groups into it`);
    setFolderName("");
  }

  function moveGroup(groupId: string, folderId: string | null) {
    const g = groups.find((x) => x.id === groupId);
    if (!g || g.folderId === folderId) return;
    run("move", () => api(`/api/groups/${groupId}`, { method: "PATCH", json: { folderId } }), `${g.name} moved`);
  }

  function renameFolder(f: FolderDTO) {
    const name = prompt("Rename folder", f.name)?.trim();
    if (name && name !== f.name) run("rename", () => api(`/api/folders/${f.id}`, { method: "PATCH", json: { name } }), "Folder renamed");
  }

  function deleteFolder(f: FolderDTO) {
    if (confirm(`Delete the folder "${f.name}"? Its groups are kept and move to Ungrouped.`)) {
      run("delfolder", () => api(`/api/folders/${f.id}`, { method: "DELETE" }), "Folder deleted");
    }
  }

  function setLink(a: AccountDTO) {
    const v = prompt(`Profile link for ${a.name} (${PLATFORM_LABEL[a.platform]}). Leave empty to use the automatic one.`, a.profileUrl ?? "");
    if (v !== null) run("link", () => api(`/api/accounts/${a.id}`, { method: "PATCH", json: { profileUrl: v } }), "Link saved");
  }

  // Drop zone props shared by folder sections and "Ungrouped".
  const dropZone = (key: string, folderId: string | null) => ({
    onDragOver: (e: React.DragEvent) => {
      e.preventDefault();
      setDropOver(key);
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropOver(null);
    },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      setDropOver(null);
      const id = e.dataTransfer.getData("text/group");
      if (id) moveGroup(id, folderId);
    },
  });

  const sections: { key: string; folder: FolderDTO | null; list: GroupDTO[] }[] = [
    ...folders.map((f) => ({ key: f.id, folder: f, list: groups.filter((g) => g.folderId === f.id) })),
    { key: "none", folder: null, list: groups.filter((g) => !g.folderId || !folders.some((f) => f.id === g.folderId)) },
  ];

  return (
    <div className="mx-auto max-w-[1180px] px-4 py-8 md:px-10 md:py-12">
      <PageHeader
        title="Setup"
        sub={`Put each brand's channels in one group, and related groups in a folder. ${fine ? "Drag a group onto a folder to move it." : "Tap a group to open its profiles or move it to a folder."}`}
        actions={
          <form onSubmit={createFolder} className="flex w-full gap-2 sm:w-auto">
            <input value={folderName} onChange={(e) => setFolderName(e.target.value)} placeholder="New folder, e.g. GTA 6" className="field h-11 min-w-0 flex-1 py-1.5 sm:w-[200px] sm:flex-none" aria-label="New folder name" />
            <Button size="sm" className="h-11" disabled={!folderName.trim()} loading={busy === "folder"}>
              <FolderPlus className="size-3.5" /> Add folder
            </Button>
          </form>
        }
      />

      {sections.map(({ key, folder, list }) => (
        <section
          key={key}
          {...dropZone(key, folder?.id ?? null)}
          className={`mb-10 rounded-[32px] transition-[background,box-shadow] duration-200 ${
            dropOver === key ? "bg-accent/6 shadow-[0_0_0_2px_var(--color-accent)]" : ""
          } ${folder ? "border border-line p-4 md:p-6" : ""}`}
        >
          <div className="mb-4 flex items-center gap-2">
            <h2 className={folder ? "text-[17px] font-semibold" : "text-[13px] font-semibold text-muted"}>
              {folder ? folder.name : folders.length ? "Ungrouped" : "Groups"}
              <span className="tabular ml-2 text-[13px] font-normal text-faint">{list.length}</span>
            </h2>
            {folder && (
              <span className="ml-auto flex gap-1">
                <button onClick={() => renameFolder(folder)} aria-label={`Rename ${folder.name}`} className="flex size-11 shrink-0 items-center justify-center rounded-xl text-muted hover:bg-elev hover:text-ink">
                  <Pencil className="size-4" />
                </button>
                <button onClick={() => deleteFolder(folder)} aria-label={`Delete ${folder.name}`} className="flex size-11 shrink-0 items-center justify-center rounded-xl text-muted hover:bg-elev hover:text-danger">
                  <Trash2 className="size-4" />
                </button>
              </span>
            )}
          </div>
          <div className="grid gap-4 md:grid-cols-2 md:gap-5">
            {list.map((g, i) => (
              <GroupBox key={g.id} group={g} index={i} folders={folders} onEdit={() => setEditing(g)} onMove={(f) => moveGroup(g.id, f)} />
            ))}
            {folder && !list.length && (
              <p className="col-span-full rounded-[24px] border border-dashed border-line-strong px-6 py-10 text-center text-muted">
                {fine ? "Drag groups here, or tap a group name and pick this folder." : "Tap a group and choose Move to folder."}
              </p>
            )}
            {!folder && (
              <form
                onSubmit={createGroup}
                className="flex min-h-[260px] flex-col items-center justify-center gap-4 rounded-[28px] border border-dashed border-line-strong p-6"
              >
                <span className="font-display text-[20px] text-muted">New group</span>
                <div className="flex w-full max-w-sm gap-2">
                  <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="e.g. GTA Dreamin" className="field" aria-label="New group name" />
                  <Button variant="primary" loading={busy === "create"} disabled={!newName.trim()}>
                    <Plus className="size-4" /> Create
                  </Button>
                </div>
              </form>
            )}
          </div>
        </section>
      ))}

      <section aria-labelledby="accounts-h" className="mt-16">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 id="accounts-h" className="text-[13px] font-semibold text-muted">
            Connected accounts <span className="tabular text-faint">· {accounts.length}</span>
          </h2>
          <Button size="sm" onClick={refresh} loading={busy === "refresh"}>
            {busy !== "refresh" && <RefreshCw className="size-3.5" />} Refresh
          </Button>
        </div>
        <div className="overflow-hidden rounded-2xl border border-line">
          {accounts.length === 0 && <p className="px-5 py-10 text-center text-muted">No accounts yet. Press Refresh to pull them from your connectors.</p>}
          {accounts.map((a) => {
            const link = profileLink(a);
            return (
              <div key={a.id} className="flex items-center gap-4 border-b border-line px-4 py-3 last:border-b-0 md:px-5">
                <Avatar account={a} size={44} />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold">{a.name}</div>
                  <div className="truncate text-[12.5px] text-muted">
                    {PLATFORM_LABEL[a.platform] ?? a.platform}
                    {a.handle ? ` · ${a.handle}` : ""}
                    {membership.get(a.id) ? ` · in ${membership.get(a.id)!.join(", ")}` : ""}
                  </div>
                </div>
                {a.status !== "connected" && <span className="rounded-full bg-danger/12 px-2.5 py-1 text-[12px] text-danger">Reconnect needed</span>}
                <button onClick={() => setLink(a)} aria-label={`Set profile link for ${a.name}`} title="Set profile link" className="flex size-11 shrink-0 items-center justify-center rounded-xl text-muted hover:bg-elev hover:text-ink">
                  <Link2 className="size-4" />
                </button>
                <a href={link.url} target="_blank" rel="noreferrer" aria-label={`Open ${a.name}`} title={link.direct ? "Open profile" : "Search (set a link for a direct one)"} className="flex size-11 shrink-0 items-center justify-center rounded-xl text-muted hover:bg-elev hover:text-ink">
                  {link.direct ? <ExternalLink className="size-4" /> : <Search className="size-4" />}
                </a>
              </div>
            );
          })}
        </div>
        <p className="mt-3 text-[12.5px] text-faint">
          Refresh pulls Instagram, Facebook and YouTube from Postiz and TikTok from Postforme. Facebook pages have no link in the API: use the link button to set one.
        </p>
      </section>

      <AnimatePresence>
        {editing && (
          <GroupEditor
            key={editing.id}
            group={groups.find((g) => g.id === editing.id) ?? editing}
            accounts={accounts}
            folders={folders}
            onClose={() => setEditing(null)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

/* The group box: overlapping profile circles over a name plate.
   Mouse: hover fans the circles and shows a popover, drag to move into a folder.
   Touch (iPad/phone): one tap opens a bottom sheet with profiles, move-to-folder and edit. */
function GroupBox({ group, index, folders, onEdit, onMove }: {
  group: GroupDTO; index: number; folders: FolderDTO[]; onEdit: () => void; onMove: (folderId: string | null) => void;
}) {
  const fine = useFinePointer();
  const [hover, setHover] = useState(false);
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const shown = group.accounts.slice(0, 5);

  const later = (fn: () => void, ms: number) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(fn, ms);
  };

  useEffect(() => {
    if (!open || !fine) return; // the touch sheet closes via its own backdrop
    const outside = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", outside);
    window.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", outside);
      window.removeEventListener("keydown", esc);
    };
  }, [open, fine]);

  const menu = (
    <GroupMenu
      group={group}
      folders={folders}
      onEdit={() => { setOpen(false); onEdit(); }}
      onMove={(f) => { setOpen(false); onMove(f); }}
    />
  );

  return (
    <motion.div
      ref={box}
      draggable={fine}
      onDragStart={(e) => {
        const ev = e as unknown as React.DragEvent;
        ev.dataTransfer.setData("text/group", group.id);
        ev.dataTransfer.effectAllowed = "move";
        setOpen(false);
      }}
      onMouseEnter={fine ? () => { setHover(true); if (group.accounts.length) later(() => setOpen(true), 350); } : undefined}
      onMouseLeave={fine ? () => { setHover(false); later(() => setOpen(false), 200); } : undefined}
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.6, delay: index * 0.06, ease: [0.16, 1, 0.3, 1] }}
      className={`group relative flex min-h-[240px] flex-col items-center justify-center gap-6 rounded-[28px] border border-line bg-surface px-4 py-7 transition-colors hover:border-line-strong md:min-h-[260px] md:gap-7 ${
        fine ? "cursor-grab active:cursor-grabbing" : ""
      } ${open && fine ? "z-30" : ""}`}
    >
      <button
        onClick={onEdit}
        aria-label={`Edit group ${group.name}`}
        className={`absolute top-3 right-3 flex size-11 items-center justify-center rounded-xl text-faint transition hover:bg-elev hover:text-ink ${fine ? "opacity-0 group-hover:opacity-100 focus-visible:opacity-100" : ""}`}
      >
        <Pencil className="size-[18px]" />
      </button>

      <button
        onClick={fine ? onEdit : () => setOpen(true)}
        aria-label={fine ? `Edit group ${group.name}` : `Open ${group.name}`}
        className="flex max-w-full items-center justify-center rounded-full"
      >
        {shown.length === 0 && (
          <span className="flex">
            {[0, 1, 2, 3].map((i) => (
              <span key={i} className="-ml-4 size-[64px] rounded-full border border-dashed border-line-strong bg-bg first:ml-0 sm:size-[76px]" />
            ))}
          </span>
        )}
        {shown.map((a, i) => (
          <motion.span
            key={a.id}
            className="relative"
            style={{ zIndex: shown.length - i }}
            animate={{ marginLeft: i === 0 ? 0 : hover ? 2 : -18, y: hover ? (i % 2 ? -6 : 4) : 0 }}
            transition={{ type: "spring", stiffness: 260, damping: 22, delay: hover ? i * 0.025 : 0 }}
          >
            <Avatar account={a} size={fine ? 76 : 68} />
          </motion.span>
        ))}
        {group.accounts.length > 5 && (
          <span className="-ml-3 flex size-[48px] items-center justify-center rounded-full bg-elev2 text-[13px] font-semibold text-muted">
            +{group.accounts.length - 5}
          </span>
        )}
      </button>

      <div className="relative">
        <button
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-haspopup="true"
          className="min-h-11 rounded-full border border-line bg-elev px-7 py-2.5 font-display text-[18px] leading-none transition-colors hover:bg-elev2"
        >
          {group.name}
        </button>
        {fine && (
          <AnimatePresence>
            {open && (
              <motion.div
                role="menu"
                initial={{ opacity: 0, y: -6, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -4, scale: 0.98 }}
                transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                onMouseEnter={() => timer.current && clearTimeout(timer.current)}
                className="absolute top-full left-1/2 z-40 mt-3 w-[300px] -translate-x-1/2 overflow-hidden rounded-2xl border border-line-strong bg-elev2 p-1.5 shadow-[0_24px_60px_-12px_rgba(0,0,0,0.95)]"
              >
                {menu}
              </motion.div>
            )}
          </AnimatePresence>
        )}
      </div>

      {!fine && (
        <AnimatePresence>
          {open && (
            <>
              <motion.div className="fixed inset-0 z-40 bg-black/70" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setOpen(false)} />
              <motion.div
                role="dialog"
                aria-label={group.name}
                initial={{ y: "100%" }}
                animate={{ y: 0 }}
                exit={{ y: "100%" }}
                transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
                drag="y"
                dragConstraints={{ top: 0, bottom: 0 }}
                dragElastic={{ top: 0, bottom: 0.6 }}
                onDragEnd={(_, info) => info.offset.y > 90 && setOpen(false)}
                className="fixed inset-x-0 bottom-0 z-50 mx-auto max-h-[85dvh] w-full max-w-[560px] overflow-y-auto rounded-t-[28px] border border-line bg-elev2 px-2 pt-2"
                style={{ paddingBottom: "max(12px, env(safe-area-inset-bottom))" }}
              >
                <div className="mx-auto mb-2 h-1.5 w-10 rounded-full bg-line-strong" />
                <div className="flex items-center justify-between px-3 pb-1">
                  <span className="text-[18px] font-semibold">{group.name}</span>
                  <button onClick={() => setOpen(false)} aria-label="Close" className="flex size-11 items-center justify-center rounded-full hover:bg-elev">
                    <X className="size-5" />
                  </button>
                </div>
                {menu}
              </motion.div>
            </>
          )}
        </AnimatePresence>
      )}
    </motion.div>
  );
}

/** Shared content of the desktop popover and the touch sheet. */
function GroupMenu({ group, folders, onEdit, onMove }: { group: GroupDTO; folders: FolderDTO[]; onEdit: () => void; onMove: (folderId: string | null) => void }) {
  const targets = [...folders.map((f) => ({ id: f.id as string | null, name: f.name })), { id: null, name: "No folder" }];
  return (
    <>
      <div className="px-3 pt-2 pb-1.5 text-[12px] font-semibold text-faint">Open a profile</div>
      {group.accounts.length === 0 && <p className="px-3 pb-3 text-[13px] text-muted">No profiles in this group yet.</p>}
      {group.accounts.map((a) => {
        const link = profileLink(a);
        return (
          <a
            key={a.id}
            role="menuitem"
            href={link.url}
            target="_blank"
            rel="noreferrer"
            draggable={false}
            className="flex min-h-[52px] items-center gap-3 rounded-xl px-3 py-2 transition-colors hover:bg-[#2a2a2a] active:bg-[#2a2a2a]"
          >
            <Avatar account={a} size={36} ring={false} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14px] font-medium">{a.name}</span>
              <span className="block truncate text-[12.5px] text-muted">
                {PLATFORM_LABEL[a.platform]} · {link.direct ? a.handle || "profile" : "search"}
              </span>
            </span>
            {link.direct ? <ExternalLink className="size-4 text-muted" /> : <Search className="size-4 text-muted" />}
          </a>
        );
      })}

      {folders.length > 0 && (
        <>
          <div className="mt-2 border-t border-line px-3 pt-3 pb-2 text-[12px] font-semibold text-faint">Move to folder</div>
          <div className="flex flex-wrap gap-2 px-3 pb-2">
            {targets.map((t) => {
              const here = (group.folderId ?? null) === t.id;
              return (
                <button
                  key={t.id ?? "none"}
                  onClick={() => !here && onMove(t.id)}
                  aria-pressed={here}
                  className={`min-h-10 rounded-full border px-4 text-[13px] font-medium transition-colors ${
                    here ? "border-accent bg-accent/15 text-ink" : "border-line text-muted hover:bg-elev active:bg-elev"
                  }`}
                >
                  {t.name}
                </button>
              );
            })}
          </div>
        </>
      )}

      <div className="mt-1 border-t border-line p-1.5">
        <button onClick={onEdit} className="flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-left text-[14px] font-medium hover:bg-[#2a2a2a] active:bg-[#2a2a2a]">
          <Pencil className="size-4 text-muted" /> Edit group
        </button>
      </div>
    </>
  );
}

function GroupEditor({ group, accounts, folders, onClose }: { group: GroupDTO; accounts: AccountDTO[]; folders: FolderDTO[]; onClose: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const [name, setName] = useState(group.name);
  const [folderId, setFolderId] = useState(group.folderId ?? "");
  const [members, setMembers] = useState<AccountDTO[]>(group.accounts);
  const [saving, setSaving] = useState(false);
  const available = accounts.filter((a) => !members.some((m) => m.id === a.id));
  useEscape(onClose);

  function move(i: number, d: number) {
    setMembers((m) => {
      const next = [...m];
      const j = i + d;
      if (j < 0 || j >= next.length) return m;
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  }

  async function save() {
    setSaving(true);
    try {
      await api(`/api/groups/${group.id}`, { method: "PATCH", json: { name, folderId: folderId || null, accountIds: members.map((m) => m.id) } });
      toast(`${name} saved`);
      router.refresh();
      onClose();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!confirm(`Delete the group "${group.name}"? Posts already scheduled stay scheduled.`)) return;
    await api(`/api/groups/${group.id}`, { method: "DELETE" });
    toast("Group deleted");
    router.refresh();
    onClose();
  }

  return (
    <>
      <motion.div className="fixed inset-0 z-40 bg-black/70" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
      <motion.aside
        role="dialog"
        aria-label={`Edit ${group.name}`}
        className="fixed inset-x-0 bottom-0 z-50 flex max-h-[88dvh] flex-col rounded-t-[28px] border border-line bg-surface md:inset-y-0 md:right-0 md:left-auto md:max-h-none md:w-[460px] md:rounded-none md:rounded-l-[28px]"
        initial={{ y: "100%", x: 0 }}
        animate={{ y: 0 }}
        exit={{ y: "100%" }}
        transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
      >
        <div className="flex items-center justify-between border-b border-line px-6 py-4">
          <span className="font-display text-[18px]">Edit group</span>
          <button onClick={onClose} aria-label="Close" className="rounded-full p-2 hover:bg-elev">
            <X className="size-5" />
          </button>
        </div>
        <div className="flex-1 space-y-7 overflow-y-auto px-6 py-6">
          <div className="grid gap-4 sm:grid-cols-[1fr_170px]">
            <label className="block">
              <span className="mb-2 block text-[13px] text-muted">Name</span>
              <input value={name} onChange={(e) => setName(e.target.value)} className="field" />
            </label>
            <label className="block">
              <span className="mb-2 block text-[13px] text-muted">Folder</span>
              <select value={folderId} onChange={(e) => setFolderId(e.target.value)} className="field">
                <option value="" className="bg-elev">No folder</option>
                {folders.map((f) => (
                  <option key={f.id} value={f.id} className="bg-elev">{f.name}</option>
                ))}
              </select>
            </label>
          </div>

          <div>
            <span className="mb-2 block text-[13px] text-muted">In this group · {members.length}</span>
            {members.length === 0 && <p className="rounded-xl bg-elev px-4 py-5 text-center text-[13px] text-muted">Add accounts from the list below.</p>}
            <ul className="space-y-1.5">
              <AnimatePresence initial={false}>
                {members.map((a, i) => (
                  <motion.li
                    layout
                    key={a.id}
                    initial={{ opacity: 0, scale: 0.96 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.96 }}
                    className="flex items-center gap-3 rounded-xl bg-elev px-3 py-2"
                  >
                    <Avatar account={a} size={36} />
                    <span className="min-w-0 flex-1 truncate">
                      {a.name} <span className="text-[12px] text-muted">· {PLATFORM_LABEL[a.platform]}</span>
                    </span>
                    <button aria-label="Move up" onClick={() => move(i, -1)} className="flex size-10 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-elev2 hover:text-ink">
                      <ArrowUp className="size-4" />
                    </button>
                    <button aria-label="Move down" onClick={() => move(i, 1)} className="flex size-10 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-elev2 hover:text-ink">
                      <ArrowDown className="size-4" />
                    </button>
                    <button aria-label={`Remove ${a.name}`} onClick={() => setMembers((m) => m.filter((x) => x.id !== a.id))} className="flex size-10 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-elev2 hover:text-danger">
                      <X className="size-4" />
                    </button>
                  </motion.li>
                ))}
              </AnimatePresence>
            </ul>
          </div>

          <div>
            <span className="mb-2 block text-[13px] text-muted">Add accounts</span>
            {PLATFORM_ORDER.map((p) => {
              const list = available.filter((a) => a.platform === p);
              if (!list.length) return null;
              return (
                <div key={p} className="mb-4">
                  <div className="mb-1.5 text-[12px] font-semibold text-faint">{PLATFORM_LABEL[p]}</div>
                  <div className="space-y-1">
                    {list.map((a) => (
                      <button key={a.id} onClick={() => setMembers((m) => [...m, a])} className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors hover:bg-elev">
                        <Avatar account={a} size={32} badge={false} />
                        <span className="min-w-0 flex-1 truncate">{a.name}</span>
                        <Plus className="size-4 text-accent" />
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-line px-6 py-4" style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}>
          <Button variant="danger" onClick={remove}>
            <Trash2 className="size-4" /> Delete
          </Button>
          <Button variant="primary" onClick={save} loading={saving} disabled={!name.trim()}>
            Save group
          </Button>
        </div>
      </motion.aside>
    </>
  );
}
