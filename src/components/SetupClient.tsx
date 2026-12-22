"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { ArrowDown, ArrowUp, Ban, ChevronDown, ChevronRight, ExternalLink, Folder as FolderIcon, FolderPlus, Link2, Pencil, Plus, RefreshCw, Search, Trash2, X } from "lucide-react";
import type { AccountDTO, FolderDTO, GroupDTO } from "@/lib/types";
import { byPlatform, PLATFORM_LABEL, PLATFORM_ORDER, profileLink } from "@/lib/types";
import Link from "next/link";
import { api, Avatar, Button, Modal, PageHeader, Toggle, useEscape, useFinePointer, useToast } from "./ui";

export function SetupClient({ groups, accounts, folders }: { groups: GroupDTO[]; accounts: AccountDTO[]; folders: FolderDTO[] }) {
  const router = useRouter();
  const toast = useToast();
  const [editing, setEditing] = useState<GroupDTO | null>(null);
  const [newName, setNewName] = useState("");
  const [folderName, setFolderName] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [dropOver, setDropOver] = useState<string | null>(null);
  const [linkFor, setLinkFor] = useState<AccountDTO | null>(null);
  const [deleting, setDeleting] = useState<AccountDTO | null>(null);
  const fine = useFinePointer();
  // Collapsed folders/sections, remembered on this device.
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  useEffect(() => {
    try {
      setCollapsed(new Set(JSON.parse(localStorage.getItem("hub:setup:collapsed") || "[]")));
    } catch {}
  }, []);
  function toggleSection(key: string) {
    setCollapsed((c) => {
      const n = new Set(c);
      if (n.has(key)) n.delete(key);
      else n.add(key);
      localStorage.setItem("hub:setup:collapsed", JSON.stringify([...n]));
      return n;
    });
  }

  // On/off switches show the new state at once; the page data catches up after the save.
  const [switching, setSwitching] = useState<Map<string, boolean>>(new Map());
  const isOn = (a: AccountDTO) => switching.get(a.id) ?? a.active;
  async function setActive(a: AccountDTO, active: boolean) {
    const what = `${a.name} on ${PLATFORM_LABEL[a.platform] ?? a.platform}`;
    setSwitching((m) => new Map(m).set(a.id, active));
    try {
      const r = await api<{ upcoming: number; errors: string[] }>(`/api/accounts/${a.id}`, { method: "PATCH", json: { active } });
      const n = `${r.upcoming} upcoming post${r.upcoming === 1 ? "" : "s"}`;
      if (r.errors.length) toast(`${what} is ${active ? "on" : "off"}, but ${r.errors.length} upcoming post${r.errors.length === 1 ? "" : "s"} couldn't be ${active ? "sent" : "pulled"}: ${r.errors[0]}`, "error");
      else toast(`${what} is ${active ? "on" : "off"}${r.upcoming ? ` · ${n} ${active ? "sent to it again" : "pulled from it"}` : ""}`);
    } catch (e) {
      setSwitching((m) => { const n = new Map(m); n.delete(a.id); return n; });
      toast((e as Error).message, "error");
    }
    router.refresh();
  }
  useEffect(() => setSwitching(new Map()), [accounts]);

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
      const r = await api<{ count: number; removed?: number; errors: string[] }>("/api/accounts", { method: "POST" });
      if (r.errors.length) toast(`Refreshed with problems: ${r.errors[0]}`, "error");
      else toast(`${r.count} accounts up to date${r.removed ? `, ${r.removed} removed` : ""}`);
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
      setEditing({ id: g.id, name: g.name, folderId: null, hidden: false, tiktokDraft: false, blendSound: true, niche: null, persona: null, character: "", mix: [], accounts: [], sheets: [], sheetOn: false, outfitsUrl: null });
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
    setLinkFor(a);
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
        title={
          <span className="flex flex-wrap items-center gap-3">
            Setup
            <Link
              href="/setup/links"
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-line px-3 text-[13px] font-medium tracking-normal text-muted transition-colors hover:border-line-strong hover:text-ink"
            >
              <Link2 className="size-3.5" /> Setup links
            </Link>
          </span>
        }
        sub={`Put each brand's channels in one group, and related groups in a folder. ${fine ? "Drag a group onto a folder to move it." : "Tap a group to open its profiles or move it to a folder."}`}
        actions={
          <form onSubmit={createFolder} className="flex w-full gap-2 sm:w-auto">
            <input value={folderName} onChange={(e) => setFolderName(e.target.value)} placeholder="New folder, e.g. Drama" className="field h-11 min-w-0 flex-1 py-1.5 sm:w-[200px] sm:flex-none" aria-label="New folder name" />
            <Button size="sm" className="h-11" disabled={!folderName.trim()} loading={busy === "folder"}>
              <FolderPlus className="size-3.5" /> Add folder
            </Button>
          </form>
        }
      />

      {sections.map(({ key, folder, list }) => {
        const open = !collapsed.has(key);
        return (
          <section
            key={key}
            {...dropZone(key, folder?.id ?? null)}
            className={`mb-3 rounded-2xl border transition-[background,border-color] duration-200 ${
              dropOver === key ? "border-accent bg-accent/6" : "border-line"
            }`}
          >
            <div className="flex items-center gap-1 pr-1">
              <button
                onClick={() => toggleSection(key)}
                aria-expanded={open}
                className="flex min-h-12 min-w-0 flex-1 items-center gap-2.5 rounded-2xl px-3 text-left"
              >
                <ChevronRight className={`size-4 shrink-0 text-muted transition-transform duration-200 ${open ? "rotate-90" : ""}`} />
                {folder ? <FolderIcon className="size-4 shrink-0 text-muted" /> : null}
                <span className="truncate text-[15px] font-semibold">{folder ? folder.name : folders.length ? "Ungrouped" : "Groups"}</span>
                <span className="tabular text-[13px] text-faint">{list.length}</span>
                {!open && (
                  <span className="ml-1 flex min-w-0 overflow-hidden">
                    {list.flatMap((g) => g.accounts).slice(0, 8).map((a, i) => (
                      <span key={a.id + i} className={i ? "-ml-1.5" : ""}>
                        <Avatar account={a} size={22} ring={false} badge={false} />
                      </span>
                    ))}
                  </span>
                )}
              </button>
              {folder && (
                <>
                  <button onClick={() => renameFolder(folder)} aria-label={`Rename ${folder.name}`} className="flex size-10 shrink-0 items-center justify-center rounded-xl text-muted hover:bg-elev hover:text-ink">
                    <Pencil className="size-4" />
                  </button>
                  <button onClick={() => deleteFolder(folder)} aria-label={`Delete ${folder.name}`} className="flex size-10 shrink-0 items-center justify-center rounded-xl text-muted hover:bg-elev hover:text-danger">
                    <Trash2 className="size-4" />
                  </button>
                </>
              )}
            </div>
            <AnimatePresence initial={false}>
              {open && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
                  className="overflow-hidden"
                >
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] items-start gap-2 px-2 pb-2">
                    {list.map((g) => (
                      <GroupBox key={g.id} group={g} folders={folders} draggable={fine} onEdit={() => setEditing(g)} onMove={(f) => moveGroup(g.id, f)} isOn={isOn} onActive={setActive} />
                    ))}
                    {folder && !list.length && (
                      <p className="col-span-full rounded-xl border border-dashed border-line-strong px-4 py-3 text-[13px] text-muted">
                        {fine ? "Drag groups here, or open a group and pick this folder." : "Open a group and choose Move to folder."}
                      </p>
                    )}
                    {!folder && (
                      <form onSubmit={createGroup} className="flex min-h-[60px] items-center gap-2 rounded-xl border border-dashed border-line-strong p-2">
                        <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="New group name" className="field h-10 min-w-0 flex-1 py-1.5" aria-label="New group name" />
                        <Button size="sm" variant="primary" className="h-10" loading={busy === "create"} disabled={!newName.trim()}>
                          <Plus className="size-4" /> Add
                        </Button>
                      </form>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </section>
        );
      })}

      <section aria-labelledby="accounts-h" className="mt-8">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <button onClick={() => toggleSection("accounts")} aria-expanded={!collapsed.has("accounts")} className="flex min-h-11 items-center gap-2.5 rounded-xl px-1">
            <ChevronRight className={`size-4 text-muted transition-transform duration-200 ${collapsed.has("accounts") ? "" : "rotate-90"}`} />
            <h2 id="accounts-h" className="text-[15px] font-semibold">
              Connected accounts <span className="tabular text-[13px] font-normal text-faint">{accounts.length}</span>
            </h2>
          </button>
          <Button size="sm" onClick={refresh} loading={busy === "refresh"}>
            {busy !== "refresh" && <RefreshCw className="size-3.5" />} Refresh
          </Button>
        </div>
        {!collapsed.has("accounts") && accounts.length === 0 && (
          <p className="rounded-2xl border border-line px-5 py-10 text-center text-muted">No accounts yet. Press Refresh to pull them from your connectors.</p>
        )}
        {!collapsed.has("accounts") && PLATFORM_ORDER.map((p) => {
          const list = accounts.filter((a) => a.platform === p);
          if (!list.length) return null;
          return (
        <div key={p} className="mb-3">
        <div className="mb-1.5 px-1 text-[12px] font-semibold text-faint">
          {PLATFORM_LABEL[p]} <span className="tabular font-normal">{list.length}</span>
        </div>
        <div className="overflow-hidden rounded-2xl border border-line">
          {list.map((a) => {
            if (a.offPanel) return <OffPanelRow key={a.id} account={a} />;
            const link = profileLink(a);
            return (
              <div key={a.id} className="flex items-center gap-3 border-b border-line px-3 py-1.5 last:border-b-0">
                <Avatar account={{ ...a, active: isOn(a) }} size={34} />
                <div className="min-w-0 flex-1">
                  <div className={`truncate font-semibold ${isOn(a) ? "" : "text-muted"}`}>{a.name}</div>
                  <div className="truncate text-[12.5px] text-muted">
                    {a.handle || PLATFORM_LABEL[a.platform] || a.platform}
                    {membership.get(a.id) ? ` · in ${membership.get(a.id)!.join(", ")}` : ""}
                  </div>
                </div>
                {a.status !== "connected" && (
                  <>
                    <span className="hidden rounded-full bg-danger/12 px-2.5 py-1 text-[12px] text-danger sm:inline">Reconnect needed</span>
                    <button
                      onClick={() => setDeleting(a)}
                      aria-label={`Remove ${a.name}`}
                      title="Remove this account"
                      className="flex size-11 shrink-0 items-center justify-center rounded-xl text-danger hover:bg-danger/12"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </>
                )}
                {membership.has(a.id) ? (
                  <span role="img" aria-label="In a group" title={`In ${membership.get(a.id)!.join(", ")}`} className="size-2 shrink-0 rounded-full bg-ok shadow-[0_0_6px_rgba(88,195,34,0.6)]" />
                ) : (
                  <span className="size-2 shrink-0" aria-hidden />
                )}
                <button onClick={() => setLink(a)} aria-label={`Set profile link for ${a.name}`} title="Set profile link" className="flex size-11 shrink-0 items-center justify-center rounded-xl text-muted hover:bg-elev hover:text-ink">
                  <Link2 className="size-4" />
                </button>
                <a href={link.url} target="_blank" rel="noreferrer" aria-label={`Open ${a.name}`} title={link.direct ? "Open profile" : "Search (set a link for a direct one)"} className="flex size-11 shrink-0 items-center justify-center rounded-xl text-muted hover:bg-elev hover:text-ink">
                  {link.direct ? <ExternalLink className="size-4" /> : <Search className="size-4" />}
                </a>
                <Toggle size="sm" tone="ok" label={`Post to ${a.name} on ${PLATFORM_LABEL[a.platform] ?? a.platform}`} checked={isOn(a)} onChange={(v) => setActive(a, v)} />
              </div>
            );
          })}
        </div>
        </div>
          );
        })}
        <p className="mt-3 text-[12.5px] text-faint">
          Refresh pulls Instagram, Facebook and YouTube from Postiz and TikTok from Postforme. Manage every link in Setup links.
        </p>
      </section>

      <AnimatePresence>{linkFor && <LinkDialog account={linkFor} onClose={() => setLinkFor(null)} />}</AnimatePresence>
      <AnimatePresence>
        {deleting && (
          <Modal
            title={`Remove ${deleting.name}?`}
            onClose={() => setDeleting(null)}
            footer={
              <>
                <Button variant="ghost" onClick={() => setDeleting(null)}>Cancel</Button>
                <Button
                  variant="danger"
                  loading={busy === "delacc"}
                  onClick={() =>
                    run("delacc", () => api(`/api/accounts/${deleting.id}`, { method: "DELETE" }), `${deleting.name} removed`).then(() => setDeleting(null))
                  }
                >
                  <Trash2 className="size-4" /> Remove
                </Button>
              </>
            }
          >
            <div className="flex items-center gap-3">
              <Avatar account={deleting} size={40} />
              <p className="text-[13.5px] text-muted">
                This {PLATFORM_LABEL[deleting.platform]} account needs reconnecting. Removing it takes it out of its group
                {membership.get(deleting.id) ? ` (${membership.get(deleting.id)!.join(", ")})` : ""} and from the hub. If you reconnect it later, Refresh brings it back.
              </p>
            </div>
          </Modal>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {editing && (
          <GroupEditor
            key={editing.id}
            group={groups.find((g) => g.id === editing.id) ?? editing}
            accounts={accounts.filter((a) => !a.offPanel)}
            folders={folders}
            takenIds={new Set(groups.filter((g) => g.id !== editing.id).flatMap((g) => g.accounts.map((a) => a.id)))}
            onClose={() => setEditing(null)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

/** An account another system posts to: greyed out, with a disabled sign where the switch would be. */
function OffPanelRow({ account: a }: { account: AccountDTO }) {
  const why = `${a.name} is disabled here: another system handles it`;
  return (
    <div aria-disabled className="flex items-center gap-3 border-b border-line px-3 py-1.5 last:border-b-0">
      <span className="flex min-w-0 flex-1 items-center gap-3 opacity-45 grayscale">
        <Avatar account={a} size={34} />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold text-muted">{a.name}</span>
          <span className="block truncate text-[12.5px] text-muted">{a.handle || PLATFORM_LABEL[a.platform] || a.platform}</span>
        </span>
      </span>
      <span role="img" aria-label={why} title={why} className="flex h-11 w-[38px] shrink-0 cursor-not-allowed items-center justify-center text-faint">
        <Ban className="size-[18px]" />
      </span>
    </div>
  );
}

/* Compact group card: avatar stack + name. Tap to expand its profiles, move-to-folder and edit inline. */
type Switches = { isOn: (a: AccountDTO) => boolean; onActive: (a: AccountDTO, active: boolean) => void };

function GroupBox({ group, folders, draggable, onEdit, onMove, isOn, onActive }: {
  group: GroupDTO; folders: FolderDTO[]; draggable: boolean; onEdit: () => void; onMove: (folderId: string | null) => void;
} & Switches) {
  const [open, setOpen] = useState(false);
  return (
    <motion.div
      layout="position"
      draggable={draggable}
      onDragStart={(e) => {
        const ev = e as unknown as React.DragEvent;
        ev.dataTransfer.setData("text/group", group.id);
        ev.dataTransfer.effectAllowed = "move";
      }}
      className={`overflow-hidden rounded-xl border bg-surface transition-colors ${open ? "border-line-strong" : "border-line hover:border-line-strong"} ${draggable ? "cursor-grab active:cursor-grabbing" : ""}`}
    >
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex min-h-[60px] w-full items-center gap-3 px-3 py-2 text-left">
        <span className="flex shrink-0">
          {group.accounts.length === 0 && <span className="size-9 rounded-full border border-dashed border-line-strong" />}
          {group.accounts.slice(0, 5).map((a, i) => (
            <span key={a.id} className={i ? "-ml-2.5" : ""} style={{ zIndex: 5 - i }}>
              <Avatar account={{ ...a, active: isOn(a) }} size={36} />
            </span>
          ))}
        </span>
        <span className="min-w-0 flex-1 truncate font-medium">{group.name}</span>
        {group.accounts.length > 5 && <span className="tabular text-[12px] text-faint">+{group.accounts.length - 5}</span>}
        <ChevronDown className={`size-4 shrink-0 text-muted transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
            className="overflow-hidden border-t border-line"
          >
            <div className="p-1">
              <GroupMenu group={group} folders={folders} onEdit={onEdit} onMove={onMove} isOn={isOn} onActive={onActive} />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

/** Shared content of the desktop popover and the touch sheet. */
function GroupMenu({ group, folders, onEdit, onMove, isOn, onActive }: { group: GroupDTO; folders: FolderDTO[]; onEdit: () => void; onMove: (folderId: string | null) => void } & Switches) {
  const targets = [...folders.map((f) => ({ id: f.id as string | null, name: f.name })), { id: null, name: "No folder" }];
  return (
    <>
      <div className="px-2 pt-1.5 pb-1 text-[11.5px] font-semibold text-faint">Profiles · green posts, grey is skipped</div>
      {group.accounts.length === 0 && <p className="px-3 pb-3 text-[13px] text-muted">No profiles in this group yet.</p>}
      {group.accounts.map((a) => {
        const link = profileLink(a);
        const on = isOn(a);
        return (
          <div key={a.id} className="flex items-center gap-2.5 rounded-lg pr-2 transition-colors hover:bg-elev">
            <a href={link.url} target="_blank" rel="noreferrer" draggable={false} className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 rounded-lg py-1.5 pl-2 active:bg-elev">
              <Avatar account={{ ...a, active: on }} size={28} ring={false} />
              <span className="min-w-0 flex-1">
                <span className={`block truncate text-[13px] font-medium ${on ? "" : "text-muted"}`}>{a.name}</span>
                <span className="block truncate text-[12.5px] text-muted">
                  {PLATFORM_LABEL[a.platform]} · {on ? (link.direct ? a.handle || "profile" : "search") : "off"}
                </span>
              </span>
              {link.direct ? <ExternalLink className="size-4 shrink-0 text-muted" /> : <Search className="size-4 shrink-0 text-muted" />}
            </a>
            <Toggle size="sm" tone="ok" label={`Post to ${a.name} on ${PLATFORM_LABEL[a.platform] ?? a.platform}`} checked={on} onChange={(v) => onActive(a, v)} />
          </div>
        );
      })}

      {folders.length > 0 && (
        <>
          <div className="mt-1 border-t border-line px-2 pt-2 pb-1.5 text-[11.5px] font-semibold text-faint">Move to folder</div>
          <div className="flex flex-wrap gap-1.5 px-2 pb-1.5">
            {targets.map((t) => {
              const here = (group.folderId ?? null) === t.id;
              return (
                <button
                  key={t.id ?? "none"}
                  onClick={() => !here && onMove(t.id)}
                  aria-pressed={here}
                  className={`min-h-9 rounded-full border px-3 text-[12.5px] font-medium transition-colors ${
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

      <div className="mt-1 border-t border-line pt-1">
        <button onClick={onEdit} className="flex min-h-11 w-full items-center gap-2.5 rounded-lg px-2 text-left text-[13px] font-medium hover:bg-elev active:bg-elev">
          <Pencil className="size-4 text-muted" /> Edit group
        </button>
      </div>
    </>
  );
}

function GroupEditor({ group, accounts, folders, takenIds, onClose }: { group: GroupDTO; accounts: AccountDTO[]; folders: FolderDTO[]; takenIds: Set<string>; onClose: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const [name, setName] = useState(group.name);
  const [folderId, setFolderId] = useState(group.folderId ?? "");
  const [members, setMembers] = useState<AccountDTO[]>(group.accounts);
  const [tiktokDraft, setTiktokDraft] = useState(group.tiktokDraft);
  const [blendSound, setBlendSound] = useState(group.blendSound);
  const [saving, setSaving] = useState(false);
  // One account belongs to one group: accounts used elsewhere are not offered.
  const available = accounts.filter((a) => !members.some((m) => m.id === a.id) && !takenIds.has(a.id));
  useEscape(onClose);

  function move(i: number, d: number) {
    setMembers((m) => {
      const next = [...m];
      const j = i + d;
      if (next[j]?.platform !== next[i].platform) return m;
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  }

  async function save() {
    setSaving(true);
    try {
      const r = await api<{ resent?: number }>(`/api/groups/${group.id}`, { method: "PATCH", json: { name, folderId: folderId || null, accountIds: members.map((m) => m.id), tiktokDraft, blendSound } });
      toast(r.resent ? `${name} saved · ${r.resent} upcoming TikTok post${r.resent > 1 ? "s" : ""} updated` : `${name} saved`);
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
        className="fixed inset-x-0 bottom-0 z-50 flex max-h-[88dvh] flex-col sheet rounded-t-[34px] border border-line md:inset-y-0 md:right-0 md:left-auto md:max-h-none md:w-[460px] md:rounded-none md:rounded-l-[28px]"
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

          <div className="divide-y divide-line overflow-hidden rounded-2xl border border-line">
            {([
              [tiktokDraft, setTiktokDraft, "TikTok as draft", "Posts land in the TikTok app's drafts at their time; you publish them there. Use it when TikTok mutes API posts. Changing it updates this group's upcoming TikTok posts."],
              [blendSound, setBlendSound, "Blend sound", "Mix the picked reel sound into the video for TikTok, Facebook and YouTube. Instagram always attaches it itself. Applies to posts made after you change it."],
            ] as const).map(([on, set, label, hint]) => (
              <div key={label} className="flex items-center gap-3 px-4 py-3">
                <span className="min-w-0 flex-1">
                  <span className="block text-[14px] font-semibold">{label}</span>
                  <span className="block text-[12px] text-muted">{hint}</span>
                </span>
                <Toggle label={label} checked={on} onChange={set} />
              </div>
            ))}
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
                    <ProfileAvatar account={a} size={36} />
                    <span className="min-w-0 flex-1 truncate">
                      {a.name} <span className="text-[12px] text-muted">· {PLATFORM_LABEL[a.platform]}</span>
                    </span>
                    {/* Lists go Instagram, Facebook, YouTube, TikTok; the arrows order accounts of the same platform. */}
                    {members.filter((x) => x.platform === a.platform).length > 1 && (
                      <>
                        <button aria-label="Move up" onClick={() => move(i, -1)} className="flex size-10 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-elev2 hover:text-ink">
                          <ArrowUp className="size-4" />
                        </button>
                        <button aria-label="Move down" onClick={() => move(i, 1)} className="flex size-10 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-elev2 hover:text-ink">
                          <ArrowDown className="size-4" />
                        </button>
                      </>
                    )}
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
                      <div key={a.id} className="flex items-center gap-1 rounded-xl pl-1.5 transition-colors hover:bg-elev">
                        <ProfileAvatar account={a} size={32} />
                        <button onClick={() => setMembers((m) => [...m, a].sort(byPlatform))} className="flex min-h-11 min-w-0 flex-1 items-center gap-3 px-2 text-left" aria-label={`Add ${a.name}`}>
                          <span className="min-w-0 flex-1 truncate">{a.name}</span>
                          <Plus className="size-4 shrink-0 text-accent" />
                        </button>
                      </div>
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

/** Avatar that opens the profile in a new tab. */
function ProfileAvatar({ account, size }: { account: AccountDTO; size: number }) {
  const link = profileLink(account);
  return (
    <a
      href={link.url}
      target="_blank"
      rel="noreferrer"
      aria-label={`Open ${account.name} on ${PLATFORM_LABEL[account.platform] ?? account.platform}`}
      title={link.direct ? "Open profile" : "Search for this profile"}
      className="shrink-0 rounded-full transition-transform hover:scale-105 active:scale-95"
    >
      <Avatar account={account} size={size} />
    </a>
  );
}

/** Popup to view, paste, fetch or reset an account's profile link. */
function LinkDialog({ account, onClose }: { account: AccountDTO; onClose: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const auto = profileLink({ ...account, profileUrl: null });
  const [value, setValue] = useState(account.profileUrl ?? "");
  const [busy, setBusy] = useState<null | "save" | "fetch" | "reset">(null);

  async function go(kind: "save" | "fetch" | "reset") {
    setBusy(kind);
    try {
      if (kind === "fetch") {
        const { url } = await api<{ url: string }>(`/api/accounts/${account.id}`, { method: "POST" });
        toast(`Link fetched: ${url}`);
      } else {
        await api(`/api/accounts/${account.id}`, { method: "PATCH", json: { profileUrl: kind === "reset" ? "" : value } });
        toast(kind === "reset" ? "Using the automatic link" : "Link saved");
      }
      router.refresh();
      onClose();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }

  return (
    <Modal
      title={
        <span className="flex items-center gap-2.5">
          <Avatar account={account} size={28} ring={false} />
          <span className="truncate">{account.name}</span>
        </span>
      }
      onClose={onClose}
      footer={
        <>
          {account.profileUrl && (
            <Button variant="ghost" onClick={() => go("reset")} loading={busy === "reset"} disabled={!!busy} className="mr-auto">
              Use automatic
            </Button>
          )}
          <Button onClick={() => go("fetch")} loading={busy === "fetch"} disabled={!!busy}>
            <RefreshCw className="size-4" /> Fetch automatically
          </Button>
          <Button variant="primary" onClick={() => go("save")} loading={busy === "save"} disabled={!!busy || !value.trim() || value.trim() === (account.profileUrl ?? "")}>
            Save
          </Button>
        </>
      }
    >
      <form onSubmit={(e) => { e.preventDefault(); if (value.trim()) go("save"); }}>
        <label className="block">
          <span className="mb-2 block text-[13px] text-muted">{PLATFORM_LABEL[account.platform]} profile link</span>
          <input
            autoFocus
            type="url"
            inputMode="url"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={auto.direct ? auto.url : "https://…"}
            className="field"
          />
        </label>
      </form>
      <p className="mt-3 text-[12.5px] text-faint">
        {auto.direct ? <>Automatic: <span className="break-all text-muted">{auto.url}</span></> : "No automatic link yet. Fetch it or paste one."}
      </p>
    </Modal>
  );
}
