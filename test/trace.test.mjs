import assert from "node:assert/strict";
import test from "node:test";
import { replay } from "../dist/trace.js";

const sample = "FR1 100 probe /dev/x 0\nFR1 110 opened /dev/x 0\nFR1 450 reply /dev/x 9";
const run = (text) => replay(text, "/dev/x", 350);
test("split synchronous open and read time at the exact budget", () => {
  const r = run(sample);
  assert.deepEqual(r.samples, [{ openUs: 10, readUs: 340, totalUs: 350, bytes: 9, error: null }]);
  assert.equal(r.late, 0);
  assert.equal(replay(sample, "/dev/x", 349).late, 1);
});
test("failure remains a failure even when a later sample replies", () => {
  const r = run(`# illustrative\nFR1 0 probe /dev/x 0\nFR1 50 failed /dev/x 13\n${sample}`);
  assert.equal(r.illustrative, true);
  assert.equal(r.failed, 1);
  assert.equal(r.worstUs, 350);
  assert.equal(r.samples[0].error, 13);
});
test("failed read retains the cost of a successful open", () => {
  const r = run(sample.replace("reply", "failed"));
  assert.equal(r.worstUs, null);
  assert.equal(r.samples[0].openUs, 10);
  assert.equal(r.samples[0].readUs, null);
});
for (const [why, s] of Object.entries({
  truncated: sample.split("\n").slice(0, 2).join("\n"),
  backward: sample.replace("450", "109"),
  interleaved: sample.replace("opened", "probe"),
  noBytes: sample.replace(" 9", " 0"),
  wrongPath: sample.replace("/dev/x", "/dev/y"),
  badClock: sample.replace("450", "9007199254740992"),
  empty: "",
  malformed: "open",
}))
  test(`reject ${why}`, () => assert.throws(() => run(s)));
