import { PrismaClient } from "@prisma/client";
import { db } from "./db";
import { postiz } from "./postiz";
import { postforme } from "./postforme";

const POSTIZ_PLATFORMS = new Set(["instagram", "instagram-standalone", "facebook", "youtube"]);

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
      await db.account.upsert({ where: { externalId: i.id }, update: data, create: { externalId: i.id, ...data } });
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
      await db.account.upsert({ where: { externalId: a.id }, update: row, create: { externalId: a.id, ...row } });
      seen.add(a.id);
    }
  } catch (e) {
    errors.push((e as Error).message);
  }

  // Postiz's API gives no Facebook page link, but its DB stores the page id. Optional, read-only.
  if (process.env.POSTIZ_DATABASE_URL) {
    const pz = new PrismaClient({ datasourceUrl: process.env.POSTIZ_DATABASE_URL });
    try {
      const rows = await pz.$queryRaw<{ id: string; internalId: string }[]>`
        SELECT id, "internalId" FROM "Integration"
        WHERE "providerIdentifier" = 'facebook' AND "deletedAt" IS NULL AND "internalId" IS NOT NULL`;
      for (const r of rows) {
        await db.account.updateMany({
          where: { externalId: r.id, profileUrl: null },
          data: { profileUrl: `https://www.facebook.com/${encodeURIComponent(r.internalId)}` },
        });
      }
    } catch (e) {
      errors.push(`Facebook page links: ${(e as Error).message.split("\n")[0]}`);
    } finally {
      await pz.$disconnect();
    }
  }

  // Only mark missing when both providers answered, so an outage never hides accounts.
  if (!errors.length) {
    await db.account.updateMany({ where: { externalId: { notIn: [...seen] } }, data: { status: "disconnected" } });
  }
  return { count: seen.size, errors };
}
