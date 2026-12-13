// Human IDs used in the panel, the logs and the tracker, so every reel and every post can be named exactly.

/** Reference (reel) ID: ref0000012. */
export const refId = (num: number) => `ref${String(num).padStart(7, "0")}`;

const PLATFORM: Record<string, string> = { instagram: "ig", facebook: "fb", youtube: "yt", tiktok: "tt" };

/** "20261213-1415" in the hub's timezone. */
function stamp(at: Date, timeZone: string) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(at).map((x) => [x.type, x.value]),
  );
  return `${p.year}${p.month}${p.day}-${p.hour}${p.minute}`;
}

/**
 * Posted ID, one per account a post went out on: <account>.<platform>_<nth post on that account>_<reference ID or noref>_<time>.
 * e.g. dreamtree.stories.ig_42_ref0000012_20261213-1415
 */
export function postedId(a: { handle: string | null; name: string; platform: string }, nth: number, refNum: number | null, at: Date, timeZone = "Europe/Rome") {
  const account = (a.handle || a.name).toLowerCase().replace(/[^a-z0-9._]/g, "");
  return `${account}.${PLATFORM[a.platform] ?? a.platform}_${nth}_${refNum != null ? refId(refNum) : "noref"}_${stamp(at, timeZone)}`;
}
