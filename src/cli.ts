import { parseArgs } from "node:util";
import { diff } from "./diff.js";
import { analyze, applyEdit, schedule } from "./engine.js";
import { load, readText } from "./io.js";
import { replay } from "./trace.js";

const usage = [
  "FirstReply   /   QNX 8.0 host analysis",
  "node dist/cli.js check DIR [--overlay DIR] [--json] [--patch]",
  "    [--ready MS --delay MS] [--trace FILE --budget US]",
  "node dist/cli.js serve [--port PORT]",
  "Exit 0 matched, 1 finding or missed budget, 2 unsupported input.",
].join("\n");

async function main() {
  const { positionals, values: v } = parseArgs({
    allowPositionals: true,
    options: {
      json: { type: "boolean" },
      patch: { type: "boolean" },
      overlay: { type: "string" },
      trace: { type: "string" },
      budget: { type: "string" },
      ready: { type: "string" },
      delay: { type: "string" },
      port: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  });
  const [command, path] = positionals;
  if (v.help || !command) return console.log(usage);
  if (command === "serve" && !path && Object.keys(v).every((k) => k === "port")) {
    const { serve } = await import("./serve.js");
    return serve(Number(v.port ?? 8410));
  }
  if (
    command !== "check" ||
    !path ||
    positionals.length !== 2 ||
    v.port !== undefined ||
    (v.patch && (v.json || v.ready !== undefined || v.trace !== undefined)) ||
    (v.budget !== undefined && !v.trace) ||
    (v.delay !== undefined && v.ready === undefined)
  )
    throw Error(usage);
  const files = { ...load(path), ...(v.overlay ? load(v.overlay) : {}) };
  const r = analyze(files);
  if (v.patch) {
    let next = files;
    for (let i = 0; i < 8; i++) {
      const edit = analyze(next).issues.find((issue) => issue.edit)?.edit;
      if (!edit) break;
      next = applyEdit(next, edit);
    }
    process.stdout.write(diff(files, next));
    if (analyze(next).issues.length) {
      process.stderr.write("Manual findings remain. Recheck after review.\n");
      process.exitCode = 1;
    }
    return;
  }
  const model =
    v.ready === undefined ? undefined : schedule(r, Number(v.ready), Number(v.delay ?? 20));
  const log =
    v.trace === undefined
      ? undefined
      : replay(readText(v.trace), r.client.path, Number(v.budget ?? 2000));
  if (
    r.issues.length ||
    log?.late ||
    log?.failed ||
    model?.expired ||
    (model && model.state !== "eligible")
  )
    process.exitCode = 1;
  if (v.json) return console.log(JSON.stringify({ ...r, model, log }, null, 2));
  console.log(`FirstReply   /   QNX 8.0    ${r.server.path}`);
  console.log(`  ${r.producer.type}  ->  ${r.channel ?? "?"}  <-  ${r.consumer.type}`);
  for (const issue of r.issues)
    console.log(`  ${issue.code}   ${issue.file}:${issue.line}   ${issue.title}`);
  if (!r.issues.length) console.log("  Static route matched. Verify a first read on target.");
  if (model)
    console.log(
      `  Model   open ${model.open} ms   stat ready ${model.readyMs} ms   ${model.state}${model.expired ? " (timeout)" : ""}`,
    );
  if (log)
    console.log(
      `  ${log.illustrative ? "Illustrative" : "Imported"}   ${log.samples.length} probe${log.samples.length === 1 ? "" : "s"}   worst reply ${log.worstUs ?? "n/a"} us   ${log.late} late   ${log.failed} failed`,
    );
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 2;
});
