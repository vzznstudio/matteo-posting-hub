// Matteo's two Higgsfield accounts. Each video job uses one of them from start to finish: the first until its
// credits run low, then the second. Account 2 is only used once it is switched on (Credits page).

export type HfAccount = 1 | 2;
export type HfBalance = { credits: number; at: string };
export type HfConfig = { second: boolean; floor: number; balances: Partial<Record<HfAccount, HfBalance>> };

export const HF_FLOOR = 150; // a job doesn't start on an account with less than this; the dearest videos cost about 115
const STALE_H = 24; // an older balance says nothing any more (credits were bought or renewed): the account is tried again

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);

export function cleanHiggsfield(v: unknown): HfConfig {
  const c = (v && typeof v === "object" ? v : {}) as Partial<HfConfig>;
  const balances: HfConfig["balances"] = {};
  for (const a of [1, 2] as const) {
    const b = c.balances?.[a];
    const credits = num(b?.credits);
    if (credits !== null && typeof b?.at === "string" && !Number.isNaN(Date.parse(b.at))) balances[a] = { credits, at: b.at };
  }
  return { second: c.second === true, floor: num(c.floor) ?? HF_FLOOR, balances };
}

/** Has this account enough for a job costing `need`, as far as we know? */
export function canPay(c: HfConfig, a: HfAccount, now = new Date(), need = 0) {
  if (a === 2 && !c.second) return false;
  const b = c.balances[a];
  return !b || now.getTime() - Date.parse(b.at) > STALE_H * 3600_000 || b.credits >= Math.max(c.floor, need);
}

/** The account for a job that hasn't spent anything yet. `need`: what the job said it costs, when it found too little before. */
export function pickHfAccount(c: HfConfig, now = new Date(), need = 0): HfAccount {
  if (!c.second || canPay(c, 1, now, need)) return 1;
  if (canPay(c, 2, now, need)) return 2;
  return (c.balances[2]?.credits ?? 0) > (c.balances[1]?.credits ?? 0) ? 2 : 1;
}
