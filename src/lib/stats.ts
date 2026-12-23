// Statistics page: how our posts perform and where to focus. Pure, so it can be tested; src/lib/statsData.ts reads and loads the numbers.

/** research: remakes of a reel found by research. manual: every other video, such as the ones Matteo makes himself or that come from a Drive folder. */
export type Source = "research" | "manual";
export type StatPost = {
  id: string; postId: string; source: Source; platform: string; groupId: string; profile: string; niche: string | null; refNum: number | null; // manual videos have no topic or reel
  summary: string; thumbUrl: string | null;
  url: string | null; liveAt: string; readAt: string | null; // readAt null = no numbers yet
  views: number | null; gained: number | null; // gained: views added since the reading before
  likes: number | null; comments: number | null; shares: number | null; saves: number | null;
  missing: "waiting" | "never" | null; // no numbers: not read yet, or the platform can't give them (channel closed)
};

export type Verdict = "more" | "steady" | "less" | "unseen" | "early";
/** A topic or a page on one platform. `uploaded` is every video, `posts` those with numbers, `counted` those old enough to compare. `typical` is the median, so one viral post doesn't hide how the others do. */
export type Lane = {
  key: string; kind: "topic" | "page"; name: string; platform: string; uploaded: number; posts: number; counted: number;
  typical: number | null; best: number; total: number; ratio: number | null; verdict: Verdict; views: number[];
};
export type Analysis = { baseline: Record<string, number | null>; topics: Lane[]; pages: Lane[]; focus: { more: Lane[]; less: Lane[] } };

export const SETTLE_H = 48; // younger posts are still collecting views, so they don't count in a comparison
export const MIN_POSTS = 5; // fewer settled posts than this is too little to judge
export const MORE = 2, LESS = 0.5; // against the typical post on the same platform
export const UNSEEN = 20; // a typical post under this many views isn't being shown to anyone

export function median(xs: number[]) {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

export const isSettled = (p: Pick<StatPost, "liveAt" | "readAt">) => !!p.readAt && Date.parse(p.readAt) - Date.parse(p.liveAt) >= SETTLE_H * 3600_000;

const by = <T,>(xs: T[], key: (x: T) => string) => {
  const m = new Map<string, T[]>();
  for (const x of xs) m.set(key(x), [...(m.get(key(x)) ?? []), x]);
  return [...m.values()];
};

function lane(kind: Lane["kind"], name: string, all: StatPost[], judged: StatPost[], baseline: number | null): Lane {
  const read = all.filter((p) => p.views != null), views = read.map((p) => p.views!);
  const counted = judged.filter(isSettled).map((p) => p.views!);
  const typical = median(counted);
  const ratio = typical != null && baseline ? typical / baseline : null;
  const verdict: Verdict = counted.length < MIN_POSTS ? "early"
    : typical! < UNSEEN ? "unseen" : ratio == null ? "steady" : ratio >= MORE ? "more" : ratio <= LESS ? "less" : "steady";
  return {
    key: `${kind}:${all[0].platform}:${kind === "page" ? all[0].groupId : name}`, kind, name, platform: all[0].platform, uploaded: all.length, posts: read.length, counted: counted.length,
    typical, best: Math.max(0, ...views), total: views.reduce((a, b) => a + b, 0), ratio, verdict, views,
  };
}

export function analyse(posts: StatPost[]): Analysis {
  const baseline: Record<string, number | null> = {};
  const pages: Lane[] = [], topics: Lane[] = [];
  const topicsOf = new Map<string, string[]>(); // page key -> keys of the topics it posts
  for (const every of by(posts, (p) => p.platform)) {
    const pf = every[0].platform, mine = every.filter((p) => p.views != null);
    if (!mine.length) continue;
    // A page nobody is shown says nothing about its topic, so it is judged on its own and left out of the comparison.
    const perPage = by(mine, (p) => p.groupId);
    const dead = new Set(perPage.filter((ps) => {
      const s = ps.filter(isSettled);
      return s.length >= MIN_POSTS && median(s.map((p) => p.views!))! < UNSEEN;
    }).map((ps) => ps[0].groupId));
    const fair = mine.filter((p) => !dead.has(p.groupId));
    const base = baseline[pf] = median(fair.filter(isSettled).map((p) => p.views!));
    for (const ps of perPage) {
      const l = lane("page", ps[0].profile, every.filter((p) => p.groupId === ps[0].groupId), ps, base);
      pages.push(l);
      topicsOf.set(l.key, [...new Set(ps.flatMap((p) => (p.niche ? [`topic:${pf}:${p.niche}`] : [])))]);
    }
    for (const ps of by(mine.filter((p) => p.niche), (p) => p.niche!)) {
      topics.push(lane("topic", ps[0].niche!, every.filter((p) => p.niche === ps[0].niche), ps.filter((p) => !dead.has(p.groupId)), base));
    }
  }
  const best = (a: Lane, b: Lane) => (b.typical ?? -1) - (a.typical ?? -1) || a.name.localeCompare(b.name);
  topics.sort(best);
  pages.sort(best);
  // A page is named only when its topics don't already say the same.
  const verdictOf = new Map(topics.map((t) => [t.key, t.verdict]));
  const news = pages.filter((p) => !topicsOf.get(p.key)!.some((t) => verdictOf.get(t) === p.verdict));
  return {
    baseline, topics, pages,
    focus: {
      more: [...topics, ...news].filter((l) => l.verdict === "more").sort(best),
      less: [...topics, ...news].filter((l) => l.verdict === "less" || l.verdict === "unseen").sort((a, b) => best(b, a)),
    },
  };
}

/** One video on one platform, any of the four: what "videos uploaded" counts. */
export type Upload = { postId: string; source: Source; platform: string };
export function countUploads(uploads: Upload[]) {
  const on: Record<string, number> = {};
  for (const u of uploads) on[u.platform] = (on[u.platform] ?? 0) + 1;
  return { videos: new Set(uploads.map((u) => u.postId)).size, on };
}

/** Which posts to read now: a first reading 12 hours after going out, then every morning for two weeks, every 3rd for two months, every 7th after that. */
export function isDue(t: { liveAt: Date; statsAt: Date | null }, now: Date, morning: Date) {
  const age = (now.getTime() - t.liveAt.getTime()) / 86400_000;
  if (!t.statsAt) return age >= 0.5;
  const skip = age <= 14 ? 0 : age <= 60 ? 2 : 6;
  return t.statsAt.getTime() < morning.getTime() - skip * 86400_000;
}
