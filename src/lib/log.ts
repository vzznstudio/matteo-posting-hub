import { db } from "./db";

export type LogLevel = "info" | "warn" | "error";

/** Write one line to the Logs page. Never throws: a failed log must not break a publish. */
export async function log(level: LogLevel, area: string, message: string, postId?: string | null) {
  try {
    await db.log.create({ data: { level, area, message: message.slice(0, 2000), postId: postId ?? null } });
  } catch (e) {
    console.error("log write failed", (e as Error).message);
  }
}
