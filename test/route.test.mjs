import assert from "node:assert/strict";
import test from "node:test";
import { analyze, applyEdit, schedule } from "../dist/engine.js";

export const input = {
  "station.build":
    "[+script] .script = {\n on -T lidar_t lidar &\n on -T dock_t dock\n}\nlidar\ndock",
  "station.secpol":
    "type lidar_t;\ntype dock_t;\ntype range_t;\nallow_attach lidar_t /dev/range range_t;\nallow dock_t lidar_t:channel connect;",
  "lidar.c": 'resmgr_attach(d, 0, "/dev/range", _FTYPE_ANY, 0, &c, &i, &attr);',
  "dock.c": 'int fd = open("/dev/range", O_RDONLY);',
};

test("a process grant does not cover a relabeled channel", () => {
  const report = analyze(input);
  assert.equal(report.channel, "range_t");
  assert.deepEqual(
    report.issues.map((i) => i.code),
    ["WAIT", "CONNECT"],
  );
  assert.equal(report.issues[1].edit.text, "allow dock_t range_t:channel connect;");
});

test("reviewing each proposal produces a clean plan and leaves the input intact", () => {
  const waited = applyEdit(input, analyze(input).issues[0].edit);
  const next = applyEdit(waited, analyze(waited).issues[0].edit);
  assert.deepEqual(analyze(next).issues, []);
  assert.doesNotMatch(input["station.build"], /waitfor/);
});

const build = input["station.build"];
const policy = input["station.secpol"];
test("a disabled C endpoint or a redefined path cannot prove a match", () => {
  const disabled = `#if USE_RANGE\n${input["dock.c"]}\n#endif`;
  assert.throws(() => analyze({ ...input, "dock.c": disabled }), /conditional/);
  const revised =
    '#define PATH "/dev/x"\nopen(PATH, O_RDONLY);\n#undef PATH\n#define PATH "/dev/range"';
  assert.throws(() => analyze({ ...input, "dock.c": revised }), /redefin/);
});
function check(script = build, rules = policy) {
  return analyze({ ...input, "station.build": script, "station.secpol": rules });
}
const wait = (args) => build.replace(" on -T dock_t", ` waitfor ${args}\n on -T dock_t`);
test("parse multiple inline scripts and keep the first matching barrier", () => {
  const script = wait("/dev/range 0.3").replace(" waitfor", "}\n[+script] second = {\n waitfor");
  assert.equal(check(script).gate.ms, 300);
  assert.equal(check(script).gate.line, 5);
});
test("ignore an unrelated gate and never accept a late one", () => {
  assert.equal(check(wait("/dev/other")).issues[0].code, "WAIT");
  assert.equal(check(build.replace("\n}", "\n waitfor /dev/range\n}")).gate, undefined);
});
test("a persistent external modifier cannot turn an external wait into an internal one", () => {
  const withExternal = wait("/dev/range").replace("waitfor", "[+external]\n waitfor");
  assert.throws(() => check(withExternal), /external/);
  assert.throws(
    () => check(build.replace(" on -T dock_t", " [+external]\n on -T dock_t")),
    /external/,
  );
});
test("stat default and tenths of a second", () => {
  assert.equal(check(wait("/dev/range")).gate.ms, 5000);
  assert.throws(() => check(wait("/dev/range 0.11")));
  assert.throws(() => check(wait("/dev/range 1 5")));
  assert.throws(() => check(wait("/dev/range &")));
  assert.throws(() =>
    analyze({ ...input, "lidar.c": input["lidar.c"].replace("_FTYPE_ANY", "_FTYPE_MOUNT") }),
  );
  assert.throws(() => analyze({ ...input, "dock.c": 'open("/dev/range", O_RDONLY' }));
  assert.throws(() => check(wait("/dev/range").replace("waitfor", "[+external] waitfor")));
});
test("a daemon stays in the background even with a trailing comment", () => {
  const f = { ...input, "station.build": build.replace(" &", " # keep").replaceAll("\n", "\r\n") };
  const issue = analyze(f).issues[0];
  assert.equal(issue.code, "FOREGROUND");
  const fixed = applyEdit(f, issue.edit);
  assert.match(fixed["station.build"], /lidar & # keep\r\n/);
  assert.equal(analyze(fixed).issues[0].code, "WAIT");
  assert.throws(() => applyEdit(fixed, issue.edit));
});
test("bootstrap and inline file contents cannot supply script lines", () => {
  assert.throws(() => check(build.replace("+script", "virtual=x86_64,bios")));
  assert.throws(() => check(build.replace("}", "")));
  assert.throws(() => check("[+script] boot=external.script"));
});
test("launch order and image targets are independent", () => {
  const reversed = build.split("\n");
  [reversed[1], reversed[2]] = [reversed[2], reversed[1]];
  assert.equal(check(reversed.join("\n")).issues[0].code, "ORDER");
  assert.equal(check(build.replace("\nlidar", "\nrenamed=lidar")).issues[0].code, "IMAGE");
  assert.equal(
    check(build.replace("\nlidar", "\n[perms=0555] /proc/boot/lidar=./out/lidar")).issues[0].code,
    "WAIT",
  );
});
test("a local path define, nested C arguments and quoted decoys", () => {
  const r = analyze({
    ...input,
    "lidar.c":
      '#define NODE "/dev/range"\n/* open(dummy) */\nsecpol_resmgr_attach(NULL,\nmake(a,b), 0, NODE, _FTYPE_ANY, 0, &c, &i, &attr, NULL);',
    "dock.c": 'puts("open(dummy)"); // open(path)\n open("/dev/new", O_RDONLY);',
  });
  assert.equal(r.server.line, 3);
  assert.equal(r.issues[0].code, "PATH");
  assert.throws(() => schedule(r, 200, 30));
});
test("reject unresolved or ambiguous input without a green result", () => {
  assert.throws(() => analyze({ ...input, "dock.c": "open(path,O_RDONLY);" }));
  assert.throws(() => analyze({ ...input, "dock.c": input["dock.c"].repeat(2) }));
  assert.throws(() => check(build, policy.replace("type lidar_t;", "")));
  assert.throws(() => check(build, policy.replace("/dev/range", "/dev/*")));
  assert.throws(() => check(build, policy.slice(0, -1)));
  assert.throws(() => check(build, `${policy}\nallow_attach lidar_t /dev/range;`));
  assert.throws(() => check(build.replace("on -T lidar_t ", "")));
});
test("matching inherited, default and explicitly relabeled channels", () => {
  const script = wait("/dev/range 1.2");
  for (const rules of [
    policy.replace("range range_t;", "range;"),
    policy.replace("type range_t;", "type default;").replace("range range_t;", "range default;"),
    policy.replace("lidar_t:channel connect", "range_t : channel {\n connect }"),
  ])
    assert.deepEqual(check(script, rules).issues, []);
});
test("an explicit reference to the reserved default type requires its declaration", () => {
  assert.throws(
    () => check(wait("/dev/range"), policy.replace("range range_t;", "range default;")),
    /undeclared type default/,
  );
});
test("missing attach remains unresolved until a path rule exists", () => {
  const r = check(wait("/dev/range"), policy.replace(/allow_attach.*;/, ""));
  assert.equal(r.channel, undefined);
  assert.deepEqual(
    r.issues.map((i) => i.code),
    ["ATTACH"],
  );
});
test("a hypothetical schedule exposes timeouts even on a matching route", () => {
  const route = check(wait("/dev/range 0.5"), policy.replace("lidar_t:", "range_t:"));
  assert.equal(schedule(check(), 120, 50).state, "early");
  assert.equal(schedule(check(), 50, 50).state, "tie");
  assert.equal(schedule(check(), 20, 50).state, "grant");
  assert.equal(schedule(route, 200, 50).open, 250);
  assert.equal(schedule(route, 520, 10).state, "early");
  assert.equal(schedule(route, 550, 50).state, "tie");
  assert.equal(schedule(route, 520, 50).expired, true);
  assert.throws(() => schedule(route, NaN, 0));
});
