"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import type { CreditWeekDTO } from "@/lib/credits";
import type { HfConfig } from "@/lib/higgsfield";
import { useRouter } from "next/navigation";
import { api, formatWhen, PageHeader, Toggle, useToast } from "./ui";

const fmt = (n: number) => n.toLocaleString("en-GB", { maximumFractionDigits: 1 });

function Versus({ actual, planned, extra }: { actual: number; planned: number; extra: number }) {
  const over = planned > 0 && actual > planned;
  return (
    <span className="tabular whitespace-nowrap">
      <span className={`font-semibold ${over ? "text-warn" : "text-ink"}`}>{fmt(actual)}</span>
      <span className="text-muted"> / {fmt(planned)} planned</span>
      {extra > 0 && <span className="text-faint"> ({fmt(extra)} extra)</span>}
    </span>
  );
}

/** What is left on Matteo's two Higgsfield accounts, as the last video job read it, and whether the second is used. */
function HfAccounts({ config: c }: { config: HfConfig }) {
  const toast = useToast();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function save(second: boolean) {
    setBusy(true);
    try {
      await api("/api/higgsfield", { method: "PATCH", json: { second } });
      router.refresh();
    } catch (e) { toast((e as Error).message, "error"); }
    setBusy(false);
  }
  return (
    <section className="mb-6 rounded-2xl border border-line bg-surface p-4 sm:p-5">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-[16px] font-semibold">Higgsfield accounts</h2>
        <span className="flex items-center gap-2.5 text-[13.5px]"><span className="text-muted">Use the second account</span><Toggle tone="ok" checked={c.second} disabled={busy} onChange={save} label="Use the second account" /></span>
      </div>
      <dl className="grid gap-3 sm:grid-cols-2">
        {([1, 2] as const).map((a) => (
          <div key={a} className="rounded-xl border border-line px-3 py-2.5">
            <dt className="text-[13px] text-muted">Account {a}{a === 2 && !c.second ? " (not used)" : ""}</dt>
            <dd className="tabular text-[20px] font-semibold">{c.balances[a] ? fmt(c.balances[a].credits) : "-"}<span className="ml-1.5 text-[13px] font-normal text-muted">{c.balances[a] ? `credits left, read ${formatWhen(c.balances[a].at)}` : "no balance read yet"}</span></dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-[13px] text-muted">Each video is made on one account from start to finish. Videos use account 1 until it has less than {c.floor} credits, then account 2.</p>
    </section>
  );
}

/** Credits actually spent on Higgsfield per week and day, against the Planner; open a day to see every generation. */
export function CreditsClient({ weeks, higgsfield }: { weeks: CreditWeekDTO[]; higgsfield: HfConfig }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="mx-auto max-w-[1180px] px-4 py-8 md:px-10 md:py-12">
      <PageHeader
        title="Credits"
        sub="Higgsfield credits Claude actually spent, per week and day, against what the Planner plans. The plan uses what each account's videos really cost over the last 30 days: they often run longer than the planned length, so they cost more than the price list says. Posts added on top of the weekly plan are counted in the plan and shown as extra. The page updates by itself every minute; open a day to see every generation."
      />
      <HfAccounts config={higgsfield} />
      {!weeks.some((w) => w.actual) && <p className="mb-6 text-[13.5px] text-muted">Nothing spent yet: rows appear here as soon as Claude reports its first generation.</p>}
      <div className="space-y-6">
        {weeks.map((w) => (
          <section key={w.key} className="rounded-2xl border border-line bg-surface p-4 sm:p-5">
            <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-[16px] font-semibold">{w.label}{w.current && <span className="ml-2 text-[12.5px] font-normal text-accent">This week</span>}</h2>
              <Versus actual={w.actual} planned={w.planned} extra={w.extra} />
            </div>

            <div className="divide-y divide-line rounded-xl border border-line">
              {w.days.map((d) => {
                const id = `${w.key}:${d.key}`;
                const isOpen = open === id;
                return (
                  <div key={d.key}>
                    <button
                      type="button"
                      onClick={() => setOpen(isOpen ? null : id)}
                      disabled={!d.rows.length}
                      aria-expanded={isOpen}
                      className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left text-[13.5px] transition-colors hover:bg-elev disabled:cursor-default disabled:hover:bg-transparent"
                    >
                      <span className="flex items-center gap-2">
                        <ChevronDown className={`size-4 text-muted transition-transform ${isOpen ? "rotate-180" : ""} ${d.rows.length ? "" : "opacity-0"}`} />
                        <span className="font-medium">{d.label}</span>
                        <span className="text-muted">{d.rows.length ? [d.videos && `${d.videos} video clip${d.videos > 1 ? "s" : ""}`, d.images && `${d.images} image${d.images > 1 ? "s" : ""}`].filter(Boolean).join(", ") : "nothing spent"}{d.extraPosts.length > 0 && <span title={d.extraPosts.join(", ")}> · {d.extraPosts.length} extra {d.extraPosts.length === 1 ? "post" : "posts"}</span>}</span>
                      </span>
                      <Versus actual={d.actual} planned={d.planned} extra={d.extra} />
                    </button>
                    {isOpen && (
                      <div className="overflow-x-auto px-3 pb-3">
                        {d.rows.some((r) => r.url) && (
                          <div className="mb-3 flex flex-wrap gap-2.5">
                            {d.rows.filter((r) => r.url).map((r) => (
                              <a key={r.id} href={r.url!} target="_blank" rel="noreferrer" title={`${r.group} · ${r.what || r.kind} · ${fmt(r.credits)} credits`}
                                className="group block w-[96px] overflow-hidden rounded-lg border border-line bg-elev">
                                {r.kind === "image"
                                  // eslint-disable-next-line @next/next/no-img-element
                                  ? <img src={r.url!} alt={`${r.group}: ${r.what || "generated image"}`} loading="lazy" className="aspect-[9/16] w-full object-cover" />
                                  : <video src={r.url!} muted playsInline preload="metadata" className="aspect-[9/16] w-full object-cover" />}
                                <span className="block truncate px-1.5 py-1 text-[11px] text-muted">{r.group}</span>
                              </a>
                            ))}
                          </div>
                        )}
                        <table className="w-full min-w-[620px] text-[13px]">
                          <thead className="text-left text-muted">
                            <tr><th className="py-1.5 font-medium">Time</th><th className="font-medium">Account</th><th className="font-medium">What</th><th className="font-medium">Type</th><th className="font-medium">Model</th><th className="text-right font-medium">Seconds</th><th className="text-right font-medium">Credits</th></tr>
                          </thead>
                          <tbody className="divide-y divide-line">
                            {d.rows.map((r) => (
                              <tr key={r.id}>
                                <td className="tabular py-1.5">{r.time}</td>
                                <td>{r.group}</td>
                                <td className="text-muted">{r.url ? <a href={r.url} target="_blank" rel="noreferrer" className="underline decoration-line underline-offset-2 hover:text-ink">{r.what || r.kind}</a> : r.what || r.kind}{r.account === 2 && " · Higgsfield account 2"}</td>
                                <td>{r.kind === "image" ? "Image" : "Video"}</td>
                                <td>{r.model}</td>
                                <td className="tabular text-right">{r.seconds ?? "-"}</td>
                                <td className="tabular text-right font-medium">{fmt(r.credits)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {w.accounts.length > 0 && (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[560px] text-[13px]">
                  <thead className="text-left text-muted">
                    <tr><th className="py-1.5 font-medium">Account</th><th className="text-right font-medium">Videos made</th><th className="text-right font-medium">Spent</th><th className="text-right font-medium">Planned this week</th><th className="text-right font-medium">Average per video</th><th className="text-right font-medium">Spent per video</th></tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {w.accounts.map((a) => (
                      <tr key={a.group}>
                        <td className="py-1.5">{a.group}</td>
                        <td className="tabular text-right">{a.videos}</td>
                        <td className={`tabular text-right font-medium ${a.videos && a.actual / a.videos > a.perVideoPlanned * 1.15 ? "text-warn" : ""}`}>{fmt(a.actual)}</td>
                        <td className="tabular text-right text-muted">{fmt(a.planned)}{a.extraPosts > 0 && <span className="text-faint"> ({a.extraPosts} extra)</span>}</td>
                        <td className="tabular text-right text-muted">{fmt(a.perVideoPlanned)}</td>
                        <td className="tabular text-right">{a.videos ? fmt(a.actual / a.videos) : "-"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}
