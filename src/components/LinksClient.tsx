"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, ExternalLink, Loader2, RefreshCw } from "lucide-react";
import type { AccountDTO } from "@/lib/types";
import { PLATFORM_LABEL, PLATFORM_ORDER, profileLink } from "@/lib/types";
import { api, Avatar, Button, PageHeader, useToast } from "./ui";

/** See, set and auto-fetch the profile link for every connected account. */
export function LinksClient({ accounts }: { accounts: AccountDTO[] }) {
  const router = useRouter();
  const toast = useToast();
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<Record<string, "fetch" | "save">>({});
  const [all, setAll] = useState<{ done: number; total: number } | null>(null);

  const mark = (id: string, v?: "fetch" | "save") =>
    setBusy((b) => {
      const n = { ...b };
      if (v) n[id] = v;
      else delete n[id];
      return n;
    });

  async function fetchOne(a: AccountDTO, quiet = false) {
    mark(a.id, "fetch");
    try {
      const { url } = await api<{ url: string }>(`/api/accounts/${a.id}`, { method: "POST" });
      setDraft((d) => {
        const n = { ...d };
        delete n[a.id];
        return n;
      });
      if (!quiet) toast(`${a.name}: ${url}`);
      return true;
    } catch (e) {
      toast(`${a.name}: ${(e as Error).message}`, "error");
      return false;
    } finally {
      mark(a.id);
    }
  }

  async function fetchAll() {
    setAll({ done: 0, total: accounts.length });
    let ok = 0;
    for (const [i, a] of accounts.entries()) {
      if (await fetchOne(a, true)) ok++;
      setAll({ done: i + 1, total: accounts.length });
    }
    setAll(null);
    toast(`${ok} of ${accounts.length} links fetched`);
    router.refresh();
  }

  async function save(a: AccountDTO) {
    mark(a.id, "save");
    try {
      await api(`/api/accounts/${a.id}`, { method: "PATCH", json: { profileUrl: draft[a.id] ?? "" } });
      setDraft((d) => {
        const n = { ...d };
        delete n[a.id];
        return n;
      });
      toast(`${a.name} link saved`);
      router.refresh();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      mark(a.id);
    }
  }

  return (
    <div className="mx-auto max-w-[900px] px-4 py-8 md:px-10 md:py-12">
      <Link href="/setup" className="mb-4 inline-flex min-h-10 items-center gap-1.5 rounded-lg pr-2 text-[13px] text-muted hover:text-ink">
        <ArrowLeft className="size-4" /> Setup
      </Link>
      <PageHeader
        title="Profile links"
        sub="Where each account opens. Fetch reads the link from Postiz or Postforme; or paste your own."
        actions={
          <Button size="sm" variant="primary" onClick={fetchAll} disabled={!!all}>
            {all ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
            {all ? `Fetching ${all.done}/${all.total}` : "Fetch all"}
          </Button>
        }
      />

      {PLATFORM_ORDER.map((p) => {
        const list = accounts.filter((a) => a.platform === p);
        if (!list.length) return null;
        return (
          <section key={p} className="mb-6">
            <h2 className="mb-2 px-1 text-[13px] font-semibold text-muted">
              {PLATFORM_LABEL[p]} <span className="tabular font-normal text-faint">{list.length}</span>
            </h2>
            <div className="overflow-hidden rounded-2xl border border-line">
              {list.map((a) => {
                const auto = profileLink({ ...a, profileUrl: null });
                const current = profileLink(a);
                const value = draft[a.id] ?? a.profileUrl ?? "";
                const dirty = draft[a.id] !== undefined && draft[a.id] !== (a.profileUrl ?? "");
                const kind = a.profileUrl ? "Saved" : auto.direct ? "Auto" : "Search only";
                return (
                  <div key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line px-3 py-2.5 last:border-b-0 sm:flex-nowrap">
                    <a href={current.url} target="_blank" rel="noreferrer" aria-label={`Open ${a.name}`} className="shrink-0 rounded-full">
                      <Avatar account={a} size={34} />
                    </a>
                    <div className="min-w-0 flex-1 sm:w-44 sm:flex-none">
                      <div className="truncate text-[14px] font-medium">{a.name}</div>
                      <div className={`text-[12px] ${kind === "Search only" ? "text-warn" : "text-muted"}`}>{kind}</div>
                    </div>
                    <input
                      value={value}
                      onChange={(e) => setDraft((d) => ({ ...d, [a.id]: e.target.value }))}
                      placeholder={auto.direct ? auto.url : "Paste profile link (https://…)"}
                      className="field order-last h-10 min-w-0 basis-full py-1.5 text-[13px] sm:order-none sm:basis-auto sm:flex-1"
                      aria-label={`Profile link for ${a.name}`}
                    />
                    <div className="flex shrink-0 items-center gap-1">
                      {dirty ? (
                        <Button size="sm" variant="primary" className="h-10" onClick={() => save(a)} loading={busy[a.id] === "save"}>
                          <Check className="size-3.5" /> Save
                        </Button>
                      ) : (
                        <button
                          onClick={() => fetchOne(a).then((ok) => ok && router.refresh())}
                          disabled={!!busy[a.id] || !!all}
                          aria-label={`Fetch link for ${a.name}`}
                          title="Fetch automatically"
                          className="flex size-10 items-center justify-center rounded-xl text-muted hover:bg-elev hover:text-ink disabled:opacity-40"
                        >
                          <RefreshCw className={`size-4 ${busy[a.id] === "fetch" ? "animate-spin" : ""}`} />
                        </button>
                      )}
                      <a
                        href={current.url}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={`Open ${a.name}`}
                        className="flex size-10 items-center justify-center rounded-xl text-muted hover:bg-elev hover:text-ink"
                      >
                        <ExternalLink className="size-4" />
                      </a>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}
