#!/usr/bin/env node
// Outfit images from a Pinterest page (a pin and its "more like this" grid, or a board), read in the
// research browser like a person would: open it in a new tab, scroll a little, list the images, close.
// Read only: no login, no saving, no clicking.
//
//   node pins.mjs <pinterest url> [--max=40]      -> JSON list of image URLs (736px), first = the pin itself
//   node pins.mjs --selftest
import fs from "node:fs";
import dns from "node:dns/promises";
import assert from "node:assert/strict";

const CFG = "/root/.claude/skills/viral-scout/config.json";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** i.pinimg.com URLs -> one 736px URL per image, in page order; avatars and tiny thumbs left out. */
export function outfitUrls(srcs) {
  const seen = new Set(), out = [];
  for (const s of srcs) {
    const m = String(s).match(/^https:\/\/i\.pinimg\.com\/(?:\d+x|originals)\/([0-9a-f]{2}\/[0-9a-f]{2}\/[0-9a-f]{2}\/[0-9a-f]{32})\.(jpg|jpeg|png|webp)/i);
    if (!m || seen.has(m[1])) continue;
    seen.add(m[1]);
    out.push(`https://i.pinimg.com/736x/${m[1]}.${m[2].toLowerCase()}`);
  }
  return out;
}

async function main() {
  const url = process.argv[2];
  if (!/^https:\/\/([a-z]{2,3}\.)?pinterest\.[a-z.]+\//.test(url || "")) { console.error("usage: pins.mjs <pinterest url> [--max=40]"); process.exit(1); }
  const max = Number((process.argv.find((a) => a.startsWith("--max=")) || "").slice(6)) || 40;
  const u = new URL(process.env.CDP_URL || JSON.parse(fs.readFileSync(CFG, "utf8")).cdpUrl);
  const host = `${(await dns.lookup(u.hostname, { family: 4 })).address}:${u.port || 9222}`;
  const tab = await (await fetch(`http://${host}/json/new?about:blank`, { method: "PUT" })).json();
  const ws = new WebSocket(tab.webSocketDebuggerUrl.replace(/^ws:\/\/[^/]+/, `ws://${host}`));
  await new Promise((res, rej) => { ws.addEventListener("open", res, { once: true }); ws.addEventListener("error", rej, { once: true }); });
  let id = 0;
  const pending = new Map();
  ws.addEventListener("message", (ev) => { const m = JSON.parse(String(ev.data)); if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id); } });
  const send = (method, params = {}) => new Promise((r) => { const n = ++id; pending.set(n, r); ws.send(JSON.stringify({ id: n, method, params })); });
  const evalJs = async (expression) => (await send("Runtime.evaluate", { expression, returnByValue: true }))?.result?.value;
  try {
    await send("Page.navigate", { url });
    await sleep(7000);
    let urls = [];
    for (let i = 0; i < 6 && urls.length < max; i++) {
      // Rendered images, plus the ones in the page's own data (signed out, Pinterest renders few or none).
      urls = outfitUrls(await evalJs(`[...[...document.querySelectorAll("img")].map((i) => i.currentSrc || i.src), ...(document.documentElement.outerHTML.match(/https:\\/\\/i\\.pinimg\\.com\\/(?:\\d+x|originals)\\/[0-9a-f\\/]+\\.(?:jpg|jpeg|png|webp)/gi) || [])]`) || []);
      await evalJs(`window.scrollBy(0, ${1200 + Math.floor(Math.random() * 800)})`);
      await sleep(2500 + Math.random() * 2000);
    }
    console.log(JSON.stringify(urls.slice(0, max), null, 1));
  } finally {
    ws.close();
    await fetch(`http://${host}/json/close/${tab.id}`).catch(() => {});
  }
}

if (process.argv[2] === "--selftest") {
  const a = "https://i.pinimg.com/236x/35/4e/75/354e754d3c263ab9a0feed4dc8c3afaf.jpg";
  assert.deepEqual(outfitUrls([a, a.replace("236x", "474x"), "https://i.pinimg.com/75x75_RS/aa/bb/cc/x.jpg", "https://s.pinimg.com/logo.png"]),
    ["https://i.pinimg.com/736x/35/4e/75/354e754d3c263ab9a0feed4dc8c3afaf.jpg"]);
  console.log("selftest ok");
} else main().catch((e) => { console.error(e.message); process.exit(2); });
