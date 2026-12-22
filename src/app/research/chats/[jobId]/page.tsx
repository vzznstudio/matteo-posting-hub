import Link from "next/link";
import { notFound } from "next/navigation";
import { Shell } from "@/components/Shell";
import { PageHeader } from "@/components/ui";
import { db } from "@/lib/db";
import { readChat, type ChatItem } from "@/lib/chats";
import { jobTitles, minutes, stamp } from "@/lib/chatView";

export const dynamic = "force-dynamic";

const time = (at?: string) => (at ? <span className="tabular shrink-0 text-[11.5px] text-faint">{at.slice(11, 19)}</span> : null);
const pre = "whitespace-pre-wrap break-words [overflow-wrap:anywhere]";

function Item({ i }: { i: ChatItem }) {
  if (i.t === "claude") {
    return <div className="flex gap-3"><div className={`min-w-0 flex-1 text-[14.5px] leading-relaxed ${pre}`}>{i.text}</div>{time(i.at)}</div>;
  }
  // The job's instructions are long: one line, open on tap.
  const label = i.t === "user" ? "Instructions" : i.t === "tool" ? i.name?.split("__").pop() || "Tool" : i.error ? "Error" : "Output";
  return (
    <details className={`rounded-xl border bg-surface ${i.error ? "border-danger/50" : "border-line"} ${i.t === "result" ? "ml-4 md:ml-8" : ""}`}>
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 px-4 py-2 text-[13px]">
        <span className={`max-w-[50%] shrink-0 truncate font-semibold ${i.error ? "text-danger" : i.t === "tool" ? "text-accent" : "text-muted"}`}>{label}</span>
        <span className="min-w-0 flex-1 truncate text-muted">{i.text.slice(0, 200)}</span>
        {time(i.at)}
      </summary>
      <div className={`max-h-[60vh] overflow-y-auto border-t border-line px-4 py-3 font-mono text-[12px] leading-relaxed text-ink/85 ${pre}`}>{i.text || "Nothing"}</div>
    </details>
  );
}

/** One job's chat. A job that was tried again has one per run. */
export default async function ChatPage({ params, searchParams }: { params: Promise<{ jobId: string }>; searchParams: Promise<{ run?: string }> }) {
  const [{ jobId }, { run }] = await Promise.all([params, searchParams]);
  const runs = await db.jobChat.findMany({ where: { jobId }, orderBy: { startedAt: "asc" } });
  if (!runs.length) notFound();
  const at = runs.find((r) => r.sessionId === run) ?? runs[runs.length - 1];
  const [chat, titles] = await Promise.all([readChat(at.sessionId), jobTitles([jobId])]);
  const job = titles.get(jobId);
  const main = chat?.items.filter((i) => !i.sub) ?? [];
  const subs = [...new Set((chat?.items ?? []).flatMap((i) => (i.sub ? [i.sub] : [])))];
  return (
    <Shell>
      <div className="mx-auto max-w-[960px] px-4 py-8 md:px-10 md:py-12">
        <PageHeader
          title={[job?.kind ?? "Job", job?.group].filter(Boolean).join(" · ")}
          sub={job?.label}
          actions={<Link href="/research/chats" className="text-[13px] text-muted hover:text-ink">All chats</Link>}
        />
        <p className="tabular text-[13px] text-muted">{stamp(at.startedAt)}{minutes(at.startedAt, at.endedAt)}{at.model ? ` · ${at.model}` : ""}</p>
        {job?.note && <p className="mt-2 text-[14px]">{job.note}</p>}
        {job?.error && <p className="mt-2 text-[14px] text-danger">{job.error}</p>}
        {runs.length > 1 && (
          <div className="mt-4 flex flex-wrap gap-1.5">
            {runs.map((r, n) => (
              <Link key={r.id} href={`/research/chats/${jobId}?run=${r.sessionId}`} className={`rounded-full border px-3 py-1.5 text-[12.5px] font-medium ${r.id === at.id ? "border-accent bg-accent/15 text-ink" : "border-line text-muted hover:text-ink"}`}>Run {n + 1}</Link>
            ))}
          </div>
        )}
        {!chat && <p className="mt-6 rounded-2xl border border-line px-6 py-14 text-center text-muted">This chat&rsquo;s file is missing from the hub. The full one may still be on the server.</p>}
        <div className="mt-6 space-y-3">{main.map((i, n) => <Item key={n} i={i} />)}</div>
        {subs.map((s, n) => (
          <details key={s} className="mt-6 rounded-2xl border border-line p-4">
            <summary className="cursor-pointer text-[14px] font-semibold">Helper {n + 1}</summary>
            <div className="mt-4 space-y-3">{chat!.items.filter((i) => i.sub === s).map((i, k) => <Item key={k} i={i} />)}</div>
          </details>
        ))}
      </div>
    </Shell>
  );
}
