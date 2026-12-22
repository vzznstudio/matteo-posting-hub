import { test } from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error plain JS, no types
import { projectFolder, readable, redact } from "../../runner/chat.mjs";

test("secrets never leave the server", () => {
  const fake = "a1B2c3D4e5F6g7H8i9J0k1L2";
  for (const s of [
    `Authorization: Bearer ${fake}`, `AGENT_TOKEN=${fake}`, `"password": "${fake}"`, `curl https://x.y/api/mcp/${fake}`, `sessionid=${fake}; path=/`,
    `.instagram.com\tTRUE\t/\tTRUE\t0\tsessionid\t${fake}`, `postgres://me:${fake}@db/x`, `redis://:${fake}@db/1`, `sk-ant-${fake}`, `api_key: ${fake}`, `API Key: ${fake}`,
  ]) assert.ok(!redact(s).includes(fake), s);
  assert.ok(!redact(`say ${fake} aloud`, [fake]).includes(fake));
  assert.equal(redact(`PK=${"0a1b2c3d".repeat(8)}; go`), "PK=[hidden]; go");
  assert.equal(redact(`use ${fake}${fake}`), "use [hidden]");
  const id = "cmxz1phh701e3qn017t5ywjlj 5627bc4d-e980-4b0b-92f8-be4fa7343993";
  assert.equal(redact(id), id);
  assert.equal(redact("9.5M views, 106K shares, max tokens: 200"), "9.5M views, 106K shares, max tokens: 200");
});

test("a session file becomes a readable chat", () => {
  const l = (o: object) => JSON.stringify(o);
  const c = readable([
    l({ type: "user", timestamp: "2026-12-22T10:00:00Z", message: { content: "Do the job" } }),
    l({ type: "assistant", timestamp: "2026-12-22T10:01:00Z", message: { model: "m", content: [{ type: "thinking", thinking: "x" }, { type: "text", text: "On it" }, { type: "tool_use", name: "Bash", input: { command: "ls" } }] } }),
    l({ type: "user", timestamp: "2026-12-22T10:02:00Z", message: { content: [{ type: "tool_result", content: [{ type: "image", source: { data: "AAAA" } }, { type: "text", text: "z".repeat(9000) }] }] } }),
    '{"type":"assis',
  ].join("\n"));
  assert.deepEqual(c.items.map((i: { t: string }) => i.t), ["user", "claude", "tool", "result"]);
  assert.equal(c.model, "m");
  assert.equal(c.endedAt, "2026-12-22T10:02:00Z");
  assert.ok(c.items[3].text.startsWith("[image]") && c.items[3].text.length < 4200 && !c.items[3].text.includes("AAAA"));
  assert.equal(projectFolder("/root/hub-runner/work/2026-12-22-research-abc"), "-root-hub-runner-work-2026-12-22-research-abc");
});
