import { db, getSettings } from "./db";
import { log } from "./log";
import { canPay, cleanHiggsfield, pickHfAccount, type HfAccount } from "./higgsfield";

const payloadOf = (p: unknown) => (p && typeof p === "object" && !Array.isArray(p) ? (p as Record<string, unknown>) : {});
export const accountOf = (payload: unknown): HfAccount => (payloadOf(payload).hfAccount === 2 ? 2 : 1);

/**
 * A claimed video job gets its Higgsfield account. Once it has spent credits or waits for a render it keeps the
 * one it has, because uploads and finished clips are only visible to the account that made them.
 */
export async function assignHfAccount(jobId: string) {
  const job = await db.job.findUnique({ where: { id: jobId } });
  if (!job || job.kind !== "generate") return;
  const p = payloadOf(job.payload);
  if (p.render || (await db.creditUse.count({ where: { jobId } }))) return;
  const account = pickHfAccount(cleanHiggsfield((await getSettings()).higgsfield), new Date(), Number(p.hfNeed) || 0);
  if (account === accountOf(p)) return;
  await db.job.update({ where: { id: jobId }, data: { payload: { ...p, hfAccount: account } as never } });
  await log("info", "pipeline", `Video job ${jobId} uses Higgsfield account ${account}`);
}

/** The balance a job read from its account. `need`: its quote, when the account can't pay for it. */
export async function reportBalance(jobId: string, credits: number, need?: number) {
  const job = await db.job.findUnique({ where: { id: jobId } });
  if (!job) throw new Error("No such job");
  const account = accountOf(job.payload);
  const c = cleanHiggsfield((await getSettings()).higgsfield);
  c.balances[account] = { credits, at: new Date().toISOString() };
  await db.settings.update({ where: { id: 1 }, data: { higgsfield: c as never } });
  if (need && need > credits) await db.job.update({ where: { id: jobId }, data: { payload: { ...payloadOf(job.payload), hfNeed: need } as never } });
  // `other`: the other account can take this job, so it is worth handing it back at once.
  return { account, enough: !need || need <= credits, other: canPay(c, account === 1 ? 2 : 1, new Date(), need) };
}
