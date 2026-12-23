// After a post goes live on Instagram, a story with the same video or picture follows on the same account.
// markPublished (publish.ts) adds the Story row; this file sends it through Postiz and follows it until it is up.
// Instagram gives outside tools no "share this post" sticker, so a story can't link to the post.
import fs from "node:fs";
import { db, getSettings } from "./db";
import { log } from "./log";
import { postiz } from "./postiz";
import { filePath } from "./storage";
import { fitsStory, makeStory, probe, videoCodec } from "./video";

const TRIES = 3;
const LATE_MS = 12 * 3600_000; // a story this long after its post would look out of place
const LOST_MS = 30 * 60_000; // being sent for this long: the panel stopped halfway
let busy = false;

const loadWaiting = () => db.story.findMany({
  where: { status: "waiting" },
  orderBy: { createdAt: "asc" },
  include: { target: { include: { account: true, post: { include: { media: { include: { media: true }, orderBy: { position: "asc" } } } } } } },
});
type Waiting = Awaited<ReturnType<typeof loadWaiting>>[number];

const who = (t: { account: { handle: string | null; name: string } }) => `@${(t.account.handle ?? t.account.name).replace(/^@/, "")}`;

/** The post's video (with its mixed-in sound, if any) or first picture in Postiz, as a 9:16 file Instagram takes as a story. */
async function storyFile(s: Waiting) {
  const { post } = s.target;
  const first = post.media[0]?.media;
  if (!first) throw new Error("The post's file is gone");
  const video = first.mime.startsWith("video/");
  const src = filePath(video && post.bakedFile ? post.bakedFile : first.fileName);
  const p = await probe(src);
  if (video && src.endsWith(".mp4") && fitsStory(p, fs.statSync(src).size) && (await videoCodec(src)) === "h264") {
    if (!post.bakedFile && first.postizPath) return { id: first.postizId ?? first.id, path: first.postizPath };
    return postiz.upload(post.bakedFile ?? first.fileName, "story.mp4", "video/mp4");
  }
  const out = `story-${s.id}.${video ? "mp4" : "jpg"}`;
  try {
    await makeStory(src, filePath(out), { video, hasAudio: p.hasAudio });
    return await postiz.upload(out, `story.${video ? "mp4" : "jpg"}`, video ? "video/mp4" : "image/jpeg");
  } finally {
    fs.rmSync(filePath(out), { force: true });
  }
}

async function send(s: Waiting) {
  const { target: t } = s;
  // Taken first, so nothing sends the same story twice.
  if (!(await db.story.updateMany({ where: { id: s.id, status: "waiting" }, data: { status: "sending", tries: { increment: 1 } } })).count) return;
  let image: { id: string; path: string };
  try {
    image = await storyFile(s);
  } catch (e) {
    // Nothing has reached Instagram yet, so trying again is safe.
    const error = (e as Error).message.slice(0, 500), last = s.tries + 1 >= TRIES;
    await db.story.update({ where: { id: s.id }, data: { status: last ? "failed" : "waiting", error } });
    await log(last ? "error" : "warn", "story", `${who(t)}: couldn't prepare the story${last ? "" : ", trying again"}: ${error}`, t.postId);
    return;
  }
  try {
    const res = await postiz.createPost({
      type: "now", date: new Date().toISOString(), shortLink: false, tags: [],
      posts: [{ integration: { id: t.account.externalId }, value: [{ content: "", image: [image] }], settings: { __type: "instagram", post_type: "story", collaborators: [] } }],
    });
    if (!res[0]?.postId) throw new Error("Postiz gave no id for the story");
    await db.story.update({ where: { id: s.id }, data: { remoteId: res[0].postId, error: null } });
    await log("info", "story", `${who(t)}: story sent to Postiz`, t.postId);
  } catch (e) {
    // It may have gone out anyway: not sent again.
    const error = (e as Error).message.slice(0, 500);
    await db.story.update({ where: { id: s.id }, data: { status: "failed", error } });
    await log("error", "story", `${who(t)}: story failed: ${error}`, t.postId);
  }
}

/** Asks Postiz what became of the stories it was given. */
async function follow() {
  const sent = await db.story.findMany({ where: { status: "sending" }, include: { target: { include: { account: true } } } });
  if (!sent.length) return;
  const from = Math.min(...sent.map((s) => s.createdAt.getTime()));
  const { posts } = await postiz.listPosts(new Date(from - 864e5), new Date(Date.now() + 864e5));
  for (const s of sent) {
    const p = s.remoteId ? posts.find((x) => x.id === s.remoteId) : undefined;
    if (p?.state === "PUBLISHED") {
      await db.story.update({ where: { id: s.id }, data: { status: "posted", url: p.releaseURL ?? null, error: null } });
      await log("info", "story", `${who(s.target)}: story is up${p.releaseURL ? ` ${p.releaseURL}` : ""}`, s.target.postId);
    } else if (p?.state === "ERROR" || Date.now() - s.updatedAt.getTime() > LOST_MS) {
      const error = p?.state === "ERROR" ? p.error || "Instagram rejected the story" : "No answer about this story. Look on Instagram whether it's up";
      await db.story.update({ where: { id: s.id }, data: { status: "failed", error: error.slice(0, 500) } });
      await log("error", "story", `${who(s.target)}: story failed: ${error}`, s.target.postId);
    }
  }
}

/** Sends the waiting stories one by one, then checks the ones already sent. */
export async function runStories() {
  if (busy) return;
  busy = true;
  try {
    const on = (await getSettings()).stories;
    for (const s of await loadWaiting()) {
      const why = !on ? "Stories were switched off" : !s.target.account.active ? "The account is switched off" : Date.now() - s.createdAt.getTime() > LATE_MS ? "Too long after the post" : null;
      if (why) await db.story.update({ where: { id: s.id }, data: { status: "skipped", error: why } });
      else await send(s);
    }
    await follow();
  } finally {
    busy = false;
  }
}
