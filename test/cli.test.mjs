import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import test from "node:test";
import { analyze, applyEdit } from "../dist/engine.js";
import { load } from "../dist/io.js";
import { serve } from "../dist/serve.js";

const check = (...args) =>
  spawnSync(process.execPath, ["dist/cli.js", "check", "target", ...args], { encoding: "utf8" });
const overlay = ["--overlay", "cases/race"];

test("the example repairs reproduce the supplied integration files byte for byte", () => {
  const target = load("target");
  let files = { ...target, ...load("cases/race") };
  for (const code of ["WAIT", "CONNECT"]) {
    const issue = analyze(files).issues[0];
    assert.equal(issue.code, code);
    files = applyEdit(files, issue.edit);
  }
  assert.deepEqual(files, target);
});
test("the CLI distinguishes a finding from bad input", () => {
  assert.equal(check().status, 0);
  const result = check(...overlay, "--json", "--ready", "180");
  assert.equal(result.status, 1);
  const doc = JSON.parse(result.stdout);
  assert.equal(doc.server.call, "secpol_resmgr_attach");
  assert.equal(doc.model.state, "early");
  assert.deepEqual(
    doc.issues.map((i) => [i.file, i.line]),
    [
      ["dock.build", 3],
      ["dock.secpol", 6],
    ],
  );
  assert.equal(check("--ready", "NaN").status, 2);
  assert.equal(check("--bad-option").status, 2);
});
test("a matched route can miss its read budget", () => {
  const args = ["--trace", "cases/bench.frlog", "--json"];
  const result = check(...args);
  assert.equal(result.status, 1);
  const { issues, log } = JSON.parse(result.stdout);
  assert.equal(issues.length, 0);
  assert.equal(log.late, 1);
  assert.equal(log.worstUs, 2480);
  assert.equal(log.samples[3].readUs, 2130);
  assert.equal(check(...args, "--budget", "2480").status, 0);
});
test("patch output is isolated from diagnostics and does not edit files", () => {
  const before = readFileSync("cases/race/dock.build", "utf8");
  const result = check(...overlay, "--patch");
  assert.equal(result.status, 0);
  assert.match(result.stdout, /^\+\s+waitfor \/dev\/range 5\.0$/m);
  assert.match(result.stdout, /^\+allow dock_t range_ch_t:channel connect;$/m);
  assert.equal(result.stderr, "");
  assert.equal(before, readFileSync("cases/race/dock.build", "utf8"));
  assert.equal(check("--patch").stdout, "");
});
test("the local server has a read-only asset list", async (t) => {
  const server = serve(0);
  t.after(() => server.close());
  await once(server, "listening");
  const url = `http://127.0.0.1:${server.address().port}`;
  const sample = await (await fetch(`${url}/sample.json`)).json();
  assert.equal(analyze(sample.incident).issues.length, 2);
  assert.equal(analyze(sample.target).issues.length, 0);
  assert.equal((await fetch(`${url}/.git/config`)).status, 404);
  assert.equal((await fetch(`${url}/sample.json`, { method: "POST" })).status, 403);
});
test("the codelab can load both embedded fonts under the local server policy", async (t) => {
  const server = serve(0);
  t.after(() => server.close());
  await once(server, "listening");
  const url = `http://127.0.0.1:${server.address().port}`;
  const lab = await fetch(`${url}/lab`);
  assert.equal(lab.status, 200);
  assert.equal((await lab.text()).match(/data:font\/woff2;base64,/g)?.length, 2);
  assert.match(lab.headers.get("content-security-policy"), /font-src 'self' data:/);
  assert.doesNotMatch((await fetch(url)).headers.get("content-security-policy"), /data:/);
});
