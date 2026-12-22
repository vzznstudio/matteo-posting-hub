import { PrismaClient } from "@prisma/client";
import { db } from "./db";
import { postiz } from "./postiz";
import { postforme } from "./postforme";
import { isOffPanel } from "./rules";

const POSTIZ_PLATFORMS = new Set(["instagram", "instagram-standalone", "facebook", "youtube"]);

/** A newly found account another system handles starts locked off, so new GTA accounts never join this panel. */
const firstSeen = (a: { name: string; handle: string | null }) => (isOffPanel(a) ? { offPanel: true, active: false } : {});

/** Pull channels from both providers into the Account table. Missing ones are marked disconnected, never deleted. */
export async function syncAccounts() {
  const seen = new Set<string>();
  const errors: string[] = [];

  try {
    for (const i of await postiz.integrations()) {
      if (!POSTIZ_PLATFORMS.has(i.identifier)) continue;
      const platform = i.identifier.startsWith("instagram") ? "instagram" : i.identifier;
      const data = {
        provider: "postiz",
        platform,
        name: i.name.trim(),
        handle: i.profile || null,
        avatar: i.picture || null,
        status: i.disabled ? "disconnected" : "connected",
        lastSyncedAt: new Date(),
      };
      await db.account.upsert({ where: { externalId: i.id }, update: data, create: { externalId: i.id, ...data, ...firstSeen(data) } });
      seen.add(i.id);
    }
  } catch (e) {
    errors.push((e as Error).message);
  }

  try {
    const { data } = await postforme.accounts();
    for (const a of data) {
      if (a.platform !== "tiktok") continue;
      // username may be a display name; the feed's post URL carries the real @handle.
      const handle = (await postforme.handleFromFeed(a.id).catch(() => null)) ?? a.username;
      const row = {
        provider: "postforme",
        platform: "tiktok",
        name: a.username ?? "TikTok",
        handle,
        avatar: a.profile_photo_url,
        status: a.status === "connected" ? "connected" : "disconnected",
        lastSyncedAt: new Date(),
      };
      await db.account.upsert({ where: { externalId: a.id }, update: row, create: { externalId: a.id, ...row, ...firstSeen(row) } });
      seen.add(a.id);
    }
  } catch (e) {
    errors.push((e as Error).message);
  }

  // Both providers answered: safe to clean up accounts they no longer list.
  const providersOk = errors.length === 0;

  if (process.env.POSTIZ_DATABASE_URL) {
    try {
      for (const [id, pageId] of await facebookPageIds()) {
        await db.account.updateMany({ where: { externalId: id, profileUrl: null }, data: { profileUrl: facebookUrl(pageId) } });
      }
    } catch (e) {
      errors.push(`Facebook page links: ${(e as Error).message.split("\n")[0]}`);
    }
  }

  // Accounts the providers no longer list are deleted, unless a scheduled post still targets them
  // (those stay as "Reconnect needed" so the post isn't silently lost). Skipped if a provider failed.
  let removed = 0;
  if (providersOk) {
    const gone = await db.account.findMany({
      where: { externalId: { notIn: [...seen] } },
      include: { targets: { where: { status: "scheduled" }, select: { id: true } } },
    });
    for (const a of gone) {
      if (a.targets.length) {
        await db.account.update({ where: { id: a.id }, data: { status: "disconnected" } });
      } else {
        await db.account.delete({ where: { id: a.id } });
        removed++;
      }
    }
  }
  return { count: seen.size, removed, errors };
}

const facebookUrl = (pageId: string) => `https://www.facebook.com/${encodeURIComponent(pageId)}`;

/** Postiz's API gives no Facebook page link, but its DB stores the page id. Optional, read-only. Map: Postiz integration id -> page id. */
async function facebookPageIds() {
  const pz = new PrismaClient({ datasourceUrl: process.env.POSTIZ_DATABASE_URL });
  try {
    const rows = await pz.$queryRaw<{ id: string; internalId: string }[]>`
      SELECT id, "internalId" FROM "Integration"
      WHERE "providerIdentifier" = 'facebook' AND "deletedAt" IS NULL AND "internalId" IS NOT NULL`;
    return new Map(rows.map((r) => [r.id, r.internalId]));
  } finally {
    await pz.$disconnect();
  }
}

/** Re-read one account's handle / page id from its provider and store the direct link. Returns the link. */
export async function fetchAccountLink(accountId: string) {
  const a = await db.account.findUnique({ where: { id: accountId } });
  if (!a) throw new Error("Account not found");
  let handle = a.handle;
  let url: string | null = null;

  if (a.platform === "tiktok") {
    handle = (await postforme.handleFromFeed(a.externalId)) ?? handle;
    if (handle && /^[A-Za-z0-9_.]+$/.test(handle)) url = `https://www.tiktok.com/@${handle}`;
    else throw new Error("No posts yet, so TikTok has no handle to read. Paste the link instead.");
  } else if (a.platform === "facebook") {
    if (!process.env.POSTIZ_DATABASE_URL) throw new Error("Add POSTIZ_DATABASE_URL to the env to fetch Facebook page links");
    const pageId = (await facebookPageIds()).get(a.externalId);
    if (!pageId) throw new Error("Postiz has no page id for this Facebook page");
    url = facebookUrl(pageId);
  } else {
    const i = (await postiz.integrations()).find((x) => x.id === a.externalId);
    if (!i) throw new Error("This channel is no longer in Postiz");
    handle = i.profile || handle;
    const h = (handle ?? "").replace(/^@/, "");
    if (!h) throw new Error("Postiz has no handle for this channel. Paste the link instead.");
    url = a.platform === "youtube" ? `https://www.youtube.com/@${encodeURIComponent(h)}` : `https://www.instagram.com/${h}/`;
  }

  await db.account.update({ where: { id: a.id }, data: { handle, profileUrl: url } });
  return url;
}
