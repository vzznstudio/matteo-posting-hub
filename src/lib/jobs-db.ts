import { db, getSettings } from "./db";
import { log } from "./log";
import { cleanPlanner, folderRank } from "./planner";
import { AUTO_ACCOUNTS_PER_RUN, generationDue, groupSlots, pickHandles, plannedGroupIds, researchDue } from "./pipeline";
import { createPost } from "./createPost";
import { publicMediaUrl } from "./storage";
import { carouselContext } from "./carousels";
import { accountOf, assignHfAccount } from "./higgsfieldData";

const LEASE_MIN = 90; // a run that goes quiet this long is treated as crashed and retried
export const MAX_ATTEMPTS = 3;


/**
 * Approve a reference for some groups: each group gets its next free planned slot, and a generate
 * job due on that slot's generation day (now, if that day has passed).
 */
export async function approveReference(referenceId: string, groupIds: string[]) {
  const [ref, groups, folders, s] = await Promise.all([
    db.reference.findUnique({ where: { id: referenceId } }),
    db.group.findMany({ orderBy: { position: "asc" }, select: { id: true, name: true, folderId: true } }),
    db.folder.findMany({ orderBy: { position: "asc" }, select: { id: true } }),
    getSettings(),
  ]);
  if (!ref) throw new Error("That reference no longer exists");
  const planner = cleanPlanner(s.planner);
  const planned = plannedGroupIds(groups, folders.map((f) => f.id), planner);
  const now = new Date();
  const made: { groupId: string; slotAt: Date }[] = [];
  for (const groupId of groupIds) {
    const g = groups.find((x) => x.id === groupId);
    if (!g) continue;
    if (await db.job.findFirst({ where: { kind: "generate", referenceId, groupId, status: { notIn: ["cancelled", "failed"] } } })) continue; // already approved for it
    const [jobs, posts] = await Promise.all([
      db.job.findMany({ where: { kind: "generate", groupId, status: { notIn: ["cancelled", "failed"] }, slotAt: { gte: now } }, select: { slotAt: true } }),
      db.post.findMany({ where: { groupId, scheduledAt: { gte: now }, referenceId: { not: null } }, select: { scheduledAt: true } }), // not the manual ones
    ]);
    const taken = new Set([...jobs.map((j) => j.slotAt!.getTime()), ...posts.map((p) => p.scheduledAt!.getTime())]);
    if (!planned.includes(groupId)) { await log("warn", "pipeline", `"${g.name}" is not in the Planner's posting plan (planned folder, not manual, posts a week above 0), so it has no slots`); continue; }
    const slotAt = groupSlots(groupId, planned, planner, s.timezone, now).find((t) => !taken.has(t.getTime()));
    if (!slotAt) { await log("warn", "pipeline", `No free slot in the next 3 weeks for "${g.name}"; raise its posts a week in the Planner`); continue; }
    const job = await db.job.create({ data: { kind: "generate", referenceId, groupId, slotAt, dueAt: generationDue(slotAt, s.timezone, now) } });
    // Logged in the character's queue too, so the weekly fill never gives it this reel again.
    await db.assignment.upsert({
      where: { groupId_referenceId: { groupId, referenceId } },
      create: { groupId, referenceId, referenceGroup: ref.niche, status: "planned", slotAt, jobId: job.id },
      update: { status: "planned", slotAt, jobId: job.id },
    });
    made.push({ groupId, slotAt });
    await log("info", "pipeline", `Approved "${ref.summary.slice(0, 60) || ref.url}" for "${g.name}": posts ${slotAt.toISOString()}`);
  }
  await db.reference.update({
    where: { id: referenceId },
    data: { status: "approved", decidedAt: now, approvedFor: [...new Set([...ref.approvedFor, ...made.map((m) => m.groupId)])] },
  });
  return made;
}

/**
 * The next due job, claimed for the runner. A running job whose lease ran out crashed: it is
 * retried, or failed after MAX_ATTEMPTS. One job at a time per lane: carousels have their own (Codex makes
 * them, not Higgsfield or the research browser), so they never hold up the videos, nor the videos them.
 */
export async function claimJob(lane: "main" | "carousel" = "main") {
  const kind = lane === "carousel" ? "carousel" : { not: "carousel" };
  const now = new Date();
  const stale = await db.job.findMany({ where: { kind, status: "running", leaseUntil: { lt: now } } });
  for (const j of stale) {
    const failed = j.attempts >= MAX_ATTEMPTS;
    await db.job.update({ where: { id: j.id }, data: { status: failed ? "failed" : "queued", leaseUntil: null, error: failed ? "Stopped responding too many times" : j.error } });
    await log(failed ? "error" : "warn", "pipeline", `${j.kind} job ${j.id} stopped responding; ${failed ? "gave up" : "will retry"}`);
  }
  if (await db.job.count({ where: { kind, status: "running" } })) return null;
  const due = await db.job.findMany({ where: { kind, status: { in: ["queued", "deferred"] }, dueAt: { lte: now } }, orderBy: [{ dueAt: "asc" }, { createdAt: "asc" }] });
  const job = due[0]?.kind === "generate" ? await firstVideo(due.filter((j) => j.kind === "generate")) : due[0];
  if (!job) return null;
  const claimed = await db.job.updateMany({
    where: { id: job.id, status: job.status },
    data: { status: "running", attempts: { increment: 1 }, leaseUntil: new Date(now.getTime() + LEASE_MIN * 60_000), error: null },
  });
  if (!claimed.count) return null;
  await assignHfAccount(job.id);
  return db.job.findUnique({ where: { id: job.id } });
}

/** Of the videos that are due (longest due first), one for the folder that comes first in the Planner's priority. */
async function firstVideo<T extends { groupId: string | null }>(jobs: T[]) {
  const planner = cleanPlanner((await getSettings()).planner);
  const folder = new Map((await db.group.findMany({ select: { id: true, folderId: true } })).map((g) => [g.id, g.folderId]));
  const rank = (j: T) => folderRank(planner, folder.get(j.groupId ?? "") ?? null);
  return jobs.reduce((a, b) => (rank(b) < rank(a) ? b : a));
}

/** Everything Claude needs for a job, in one object. */
export async function jobContext(jobId: string) {
  const job = await db.job.findUnique({ where: { id: jobId }, include: { reference: true } });
  if (!job) return null;
  const group = job.groupId
    ? await db.group.findUnique({ where: { id: job.groupId }, include: { accounts: { include: { account: { select: { platform: true, name: true, handle: true } } } } } })
    : null;
  // Character references, only while the group has them turned on: every generation uses them.
  const sheets = group?.sheetOn && group.sheets.length ? await db.media.findMany({ where: { id: { in: group.sheets }, trashedAt: null } }) : [];
  const sheetUrls = (group?.sheets ?? []).map((id) => sheets.find((m) => m.id === id)).filter((m) => m != null).map((m) => publicMediaUrl(m.id, m.fileName));
  const clip = job.reference?.clipMediaId ? await db.media.findUnique({ where: { id: job.reference.clipMediaId } }) : null;
  const mixes = await db.groupMix.findMany({ where: { weight: { gt: 0 } } });
  const groups = (await db.group.findMany({ where: { id: { in: [...new Set(mixes.map((m) => m.groupId))] } }, select: { id: true, name: true, persona: true, character: true } }))
    .map((g) => ({ ...g, mix: mixes.filter((m) => m.groupId === g.id).map((m) => ({ referenceGroup: m.referenceGroup, weight: m.weight })) }));
  // The Planner's choice for this group: model and length.
  const planner = cleanPlanner((await getSettings()).planner);
  const allot = group ? planner.allot[group.id] ?? null : null; // keyed by group id
  // Caption jobs: the post that needs a caption, with its files.
  const post = job.kind === "caption" && job.postId
    ? await db.post.findUnique({ where: { id: job.postId }, include: { media: { include: { media: true }, orderBy: { position: "asc" } }, targets: { include: { account: { select: { platform: true, name: true, handle: true } } } } } })
    : null;
  const carousel = job.kind === "carousel" ? await carouselContext(job.id) : {};
  return {
    ...carousel,
    higgsfield: job.kind === "generate" ? { account: accountOf(job.payload) } : null,
    job: { id: job.id, kind: job.kind, status: job.status, slotAt: job.slotAt, attempts: job.attempts, note: job.note, payload: job.payload },
    post: post && {
      id: post.id, format: post.format, caption: post.caption, title: post.title, scheduledAt: post.scheduledAt, status: post.status,
      media: post.media.map((m) => ({ url: publicMediaUrl(m.media.id, m.media.fileName), mime: m.media.mime })),
      platforms: post.targets.filter((t) => t.enabled).map((t) => t.account.platform),
    },
    reference: job.reference && { ...job.reference, clipUrl: clip ? publicMediaUrl(clip.id, clip.fileName) : null },
    group: group && { id: group.id, name: group.name, mix: groups.find((g) => g.id === group.id)?.mix ?? [], persona: group.persona, character: group.character, sheets: sheetUrls, outfits: sheetUrls.length ? group.outfitsUrl : null, platforms: group.accounts.map((a) => a.account.platform), plan: allot },
    niches: [...new Set(mixes.map((m) => m.referenceGroup))],
    // The accounts research watches, per reference group (= niche).
    referenceGroups: (await db.referenceGroup.findMany({ orderBy: { position: "asc" } })).map((r) => ({ name: r.name, rankBy: r.rankBy, handles: r.handles, groups: groups.filter((g) => g.mix.some((m) => m.referenceGroup === r.name)).map((g) => g.name) })),
    groups,
  };
}

type Output = { mediaId: string; caption?: string; title?: string };
const payloadOf = (p: unknown) => (p && typeof p === "object" && !Array.isArray(p) ? (p as Record<string, unknown>) : {});

/** Generate job finished: Claude uploaded the video. It waits on Research > Output approval until a person approves it. */
export async function finishGenerate(jobId: string, b: Output) {
  const job = await db.job.findUnique({ where: { id: jobId } });
  if (!job || job.kind !== "generate" || !job.groupId || !job.slotAt) throw new Error("Not a generate job");
  if (job.postId) return { waiting: false }; // already approved and posted: a retried call
  if (!(await db.media.findUnique({ where: { id: b.mediaId } }))) throw new Error("No such upload: upload the video first");
  const p = payloadOf(job.payload);
  await db.job.update({
    where: { id: jobId },
    data: { status: "review", leaseUntil: null, error: null, note: "Ready: waiting for approval on Research > Output approval", payload: { ...p, output: { mediaId: b.mediaId, caption: b.caption ?? "", title: b.title ?? "" } } as never },
  });
  // Autopilot: no approval step, the video goes straight to its slot (a person can still delete the post).
  if ((await getSettings()).autopilot) {
    await approveOutput(jobId);
    await log("info", "pipeline", `Video of job ${jobId} is ready and scheduled (autopilot)`);
    return { waiting: false };
  }
  await log("info", "pipeline", `Video of job ${jobId} is ready and waiting for approval`);
  return { waiting: true };
}

/** A person rejected the video: Claude makes it again with their note, then it comes back for approval. */
export async function remakeOutput(jobId: string, note: string) {
  const job = await db.job.findUnique({ where: { id: jobId } });
  if (!job || job.status !== "review") throw new Error("This video isn't waiting for approval");
  const p = payloadOf(job.payload);
  const feedback = [...(Array.isArray(p.feedback) ? p.feedback : []), { note: note.trim().slice(0, 1000), at: new Date().toISOString(), output: p.output ?? null }];
  await db.job.update({ where: { id: jobId }, data: { status: "queued", dueAt: new Date(), attempts: 0, error: null, note: `Remaking: ${note.trim().slice(0, 200)}`, payload: { ...p, output: undefined, render: undefined, feedback } as never } });
  await log("info", "pipeline", `Video of job ${jobId} sent back to remake: ${note.trim().slice(0, 200)}`);
}

/** A person approved the video: schedule it at the job's slot through the normal post path. */
export async function approveOutput(jobId: string, edits: { caption?: string; title?: string } = {}) {
  const job = await db.job.findUnique({ where: { id: jobId } });
  if (!job || job.kind !== "generate" || !job.groupId || !job.slotAt) throw new Error("Not a generate job");
  if (job.postId) return db.post.findUnique({ where: { id: job.postId } }); // already posted: a double click
  if (job.status !== "review") throw new Error("This video isn't waiting for approval");
  const out = payloadOf(job.payload).output as Output | undefined;
  if (!out?.mediaId) throw new Error("No video on this job");
  const b = { mediaId: out.mediaId, caption: typeof edits.caption === "string" ? edits.caption : out.caption, title: typeof edits.title === "string" ? edits.title : out.title };
  // A slot that passed while generating moves to 20 minutes from now, rather than failing.
  const at = job.slotAt.getTime() > Date.now() + 10 * 60_000 ? job.slotAt : new Date(Date.now() + 20 * 60_000);
  try {
    const post = await createPost({
      groupId: job.groupId, format: "reel", caption: b.caption, title: b.title, mediaIds: [b.mediaId],
      scheduledAt: at, mode: "schedule", referenceId: job.referenceId,
    });
    // A send that failed on a platform still leaves the post in the Queue, where it can be retried.
    const sent = post && post.status !== "failed" && post.status !== "partial";
    // The character's log: this reel is made, with its post.
    await db.assignment.updateMany({ where: { jobId }, data: { status: "made", postId: post?.id ?? null } });
    await db.job.update({ where: { id: jobId }, data: { status: "done", postId: post?.id, leaseUntil: null, note: sent ? "Approved. " +  `Scheduled for ${at.toLocaleString("en-GB", { timeZone: (await getSettings()).timezone, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}` : "Made, but sending to a platform failed: retry it in the Queue" } });
    return post;
  } catch (e) {
    const id = (e as { id?: string }).id;
    if (id) await db.job.update({ where: { id: jobId }, data: { postId: id } }); // the post exists; a send failed (see Queue)
    throw e;
  }
}

export const MAX_ACCOUNTS_PER_RUN = 40; // viral-scout's own safety limit per collect run

/**
 * Queue research for one reference group: the `count` accounts researched longest ago, so a big list
 * rotates over several runs. Returns null when one is already waiting or running for that group.
 */
export async function queueResearch(referenceGroupId: string, count: number, dueAt = new Date(), pick = 10) {
  const rg = await db.referenceGroup.findUnique({ where: { id: referenceGroupId } });
  if (!rg) throw new Error("That reference group no longer exists");
  if (!rg.handles.length) throw new Error(`"${rg.name}" has no accounts to watch yet`);
  const open = await db.job.findMany({ where: { kind: "research", status: { in: ["queued", "running", "deferred"] } }, select: { payload: true } });
  if (open.some((j) => (j.payload as { referenceGroup?: string } | null)?.referenceGroup === rg.name)) return null;
  const n = Math.min(MAX_ACCOUNTS_PER_RUN, Math.max(1, Math.round(count)), rg.handles.length);
  const handles = pickHandles(rg.handles, (rg.researchedAt ?? {}) as Record<string, string>, n);
  const reels = Math.min(50, Math.max(1, Math.round(pick)));
  const job = await db.job.create({ data: { kind: "research", dueAt, payload: { referenceGroup: rg.name, handles, by: rg.rankBy, pick: reels } } });
  await log("info", "pipeline", `Research queued for "${rg.name}": ${handles.length} of ${rg.handles.length} accounts, ${reels} reels to find`);
  return job;
}

/**
 * What a job produced, kept on the job: a research run's every reel read (its accounts then count as
 * researched), or a generate job's prompts, settings and renders (so a best performer can be regenerated).
 */
export async function recordResult(jobId: string, result: unknown) {
  const job = await db.job.findUnique({ where: { id: jobId } });
  if (!job) throw new Error("No such job");
  await db.job.update({ where: { id: jobId }, data: { result: result as object } });
  if (job.kind !== "research" && job.kind !== "collect") return;
  const p = job.payload as { referenceGroup?: string; handles?: string[] } | null;
  if (!p?.referenceGroup || !p.handles?.length) return;
  const rg = await db.referenceGroup.findUnique({ where: { name: p.referenceGroup } });
  if (!rg) return;
  const at = { ...((rg.researchedAt ?? {}) as Record<string, string>) };
  // A collect run can stop early and says which accounts it got to; the others are due again.
  const got = job.kind === "collect" ? (result as { accounts?: unknown } | null)?.accounts : undefined;
  for (const h of p.handles) {
    if (Array.isArray(got) && !got.includes(h)) delete at[h];
    else at[h] = new Date().toISOString();
  }
  await db.referenceGroup.update({ where: { id: rg.id }, data: { researchedAt: at } });
}

/**
 * The weekly research runs, due Sunday 00:30: one per reference group that has accounts and posting
 * groups, three hours apart so viral-scout's runs don't pile up. Called by the background timer.
 */
export async function ensureWeeklyResearch() {
  const s = await getSettings();
  if (s.autopilot) return; // the daily run researches instead
  const due = researchDue(new Date(), s.timezone);
  if (due > new Date()) return;
  // Any research since Sunday 00:30 (weekly or by hand) counts as this week's.
  if (await db.job.findFirst({ where: { kind: "research", dueAt: { gte: due } } })) return;
  const mixes = await db.groupMix.findMany({ where: { weight: { gt: 0 } }, select: { referenceGroup: true } });
  const rgs = (await db.referenceGroup.findMany({ orderBy: { position: "asc" } })).filter((r) => r.handles.length && mixes.some((m) => m.referenceGroup === r.name));
  let i = 0;
  for (const rg of rgs) {
    const job = await queueResearch(rg.id, AUTO_ACCOUNTS_PER_RUN, new Date(due.getTime() + i * 3 * 3600_000)).catch(() => null);
    if (job) { await db.job.update({ where: { id: job.id }, data: { payload: { ...(job.payload as object), weekly: true } } }); i++; }
  }
  if (!rgs.length) await db.job.create({ data: { kind: "research", dueAt: due, status: "cancelled", note: "No reference group with accounts and posting groups", payload: { weekly: true } } });
}

/**
 * A caption job's result: fill the post's empty caption and/or title (never overwrite what a person wrote) and
 * send it again to every platform it hasn't published on yet, so the scheduled copies carry the new text.
 */
export async function finishCaption(jobId: string, b: { caption?: string; title?: string }) {
  const job = await db.job.findUnique({ where: { id: jobId } });
  if (!job || job.kind !== "caption" || !job.postId) throw new Error("Not a caption job");
  const post = await db.post.findUnique({ where: { id: job.postId } });
  if (!post) { await db.job.update({ where: { id: jobId }, data: { status: "cancelled", note: "The post was deleted" } }); return { ok: true, skipped: "post deleted" }; }
  const data: { caption?: string; title?: string } = {};
  if (!post.caption.trim() && b.caption?.trim()) data.caption = b.caption.trim().slice(0, 5000);
  if (!post.title.trim() && b.title?.trim()) data.title = b.title.trim().slice(0, 100);
  if (Object.keys(data).length) await db.post.update({ where: { id: post.id }, data });
  let resent = false;
  if (Object.keys(data).length && post.enabled && post.status !== "published" && post.scheduledAt && post.scheduledAt.getTime() > Date.now() + 2 * 60_000) {
    const { pushPost } = await import("./publish");
    await pushPost(post.id, "schedule");
    resent = true;
  }
  await db.job.update({ where: { id: jobId }, data: { status: "done", leaseUntil: null, note: Object.keys(data).length ? `Wrote the ${Object.keys(data).join(" and ")}${resent ? "; sent again to the platforms" : post.status === "published" ? " (already posted: kept for the record)" : ""}` : "Nothing to fill: a person had already written them" } });
  return { ok: true, filled: Object.keys(data), resent };
}
