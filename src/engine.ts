import { boot, endpoints, type Files, policy, type Source } from "./parse.js";

export type Edit = Source & { original: string; text: string };
export type Issue = Source & { code: string; title: string; detail: string; edit?: Edit };

function lines(source: string) {
  return source.split(/\r?\n/);
}

export function applyEdit(files: Files, edit: Edit): Files {
  const source = files[edit.file];
  const rows = lines(source);
  if (rows[edit.line - 1] !== edit.original) throw Error("Source changed. Analyze again.");
  rows.splice(edit.line - 1, 1, ...edit.text.split("\n"));
  return { ...files, [edit.file]: rows.join(source.includes("\r\n") ? "\r\n" : "\n") };
}

export function analyze(files: Files) {
  const { server, client } = endpoints(files);
  const script = boot(files);
  const security = policy(files);
  function launch(program: string) {
    const matches = script.launches.filter((x) => x.program === program);
    if (matches.length !== 1) throw Error(`${script.file} needs exactly one launch of ${program}.`);
    const item = matches[0];
    if (!item.type) throw Error(`${script.file} line ${item.line} • Supply on -T for ${program}.`);
    if (!security.types.has(item.type))
      throw Error(`${security.file} needs a declaration for ${item.type}.`);
    return item;
  }
  const producer = launch(server.program);
  const consumer = launch(client.program);
  const issues: Issue[] = [];
  function issue(at: Source, code: string, title: string, detail: string, edit?: Edit) {
    issues.push({ file: at.file, line: at.line, code, title, detail, ...(edit ? { edit } : {}) });
  }
  const row = (at: Source) => lines(files[at.file])[at.line - 1];
  function replace(at: Source, text: string): Edit {
    return { file: at.file, line: at.line, original: row(at), text };
  }
  function append(text: string) {
    const rows = lines(files[security.file]);
    const last = rows.at(-1) ?? "";
    return replace({ file: security.file, line: rows.length }, last ? `${last}\n${text}` : text);
  }
  for (const entry of [producer, consumer]) {
    if (!script.images.has(entry.program))
      issue(
        entry,
        "IMAGE",
        "Missing image entry",
        `Add ${entry.program} to the IFS or verify the external filesystem.`,
      );
  }
  if (server.path !== client.path)
    issue(
      client,
      "PATH",
      "Different device paths",
      `The server publishes ${server.path} but open() requests ${client.path}. Confirm which path to change.`,
    );
  const between = script.waits.filter((w) => w.line > producer.line && w.line < consumer.line);
  const gate = between.find((w) => w.path === server.path);
  if (producer.line > consumer.line)
    issue(
      consumer,
      "ORDER",
      "Client starts first",
      `Launch ${producer.program} before ${consumer.program} and wait for ${server.path}.`,
    );
  else if (!producer.background)
    issue(
      producer,
      "FOREGROUND",
      "Server holds the script",
      "A persistent foreground service prevents later commands from starting.",
      replace(producer, row(producer).replace(/^([^#]*?\S)(\s*(?:#.*)?)$/, "$1 &$2")),
    );
  else if (!gate) {
    const original = row(consumer);
    const hint = between.length
      ? `The intervening wait targets ${between.map((w) => w.path).join(", ")}. `
      : "";
    issue(
      consumer,
      "WAIT",
      "Client can race startup",
      `${hint}A background launch does not wait for stat() on ${server.path}. Review the default five-second timeout.`,
      replace(
        consumer,
        `${original.slice(0, original.length - original.trimStart().length)}waitfor ${server.path} 5.0\n${original}`,
      ),
    );
  }
  const routes = security.paths.filter((p) => p.type === producer.type && p.path === server.path);
  if (routes.length > 1) throw Error(`Ambiguous allow_attach declarations for ${server.path}.`);
  const route = routes[0];
  const channel = route?.channel;
  const grant = security.grants.find((g) => g.client === consumer.type && g.channel === channel);
  if (!route) {
    issue(
      server,
      "ATTACH",
      "No exact attach rule",
      `${producer.type} needs a matching rule to publish ${server.path}. Check the intended channel label.`,
      append(`allow_attach ${producer.type} ${server.path};`),
    );
  } else if (!grant && channel !== "default") {
    const wrong = security.grants.find(
      (g) => g.client === consumer.type && g.channel === producer.type,
    );
    const rule = `allow ${consumer.type} ${channel}:channel connect;`;
    const single =
      wrong && /^(\s*)allow\s+\w+\s+\w+\s*:\s*channel\s+connect\s*;(\s*(?:#.*)?)$/.exec(row(wrong));
    issue(
      wrong ?? route,
      "CONNECT",
      "Missing channel grant",
      `${channel === producer.type ? `The channel inherits ${channel}.` : `The path maps to ${channel}.`} Review access for ${consumer.type} and retain any grants needed by other channels.`,
      wrong && single ? replace(wrong, single[1] + rule + single[2]) : append(rule),
    );
  }
  return { server, client, producer, consumer, gate, route, channel, grant, issues };
}

export type Report = ReturnType<typeof analyze>;

export function schedule(report: Report, readyMs: number, clientMs: number) {
  if (![readyMs, clientMs].every((v) => Number.isSafeInteger(v) && v >= 0 && v <= 60000))
    throw Error("Use whole milliseconds between 0 and 60000.");
  if (
    report.issues.some((i) => ["ORDER", "FOREGROUND", "IMAGE", "PATH", "ATTACH"].includes(i.code))
  )
    throw Error("Resolve launch, image, path and attachment issues before modeling this route.");
  const wait = report.gate?.ms ?? 0;
  const release = Math.min(wait, readyMs);
  const open = release + clientMs;
  const state: "early" | "tie" | "grant" | "eligible" =
    open < readyMs
      ? "early"
      : open === readyMs && (!report.gate || readyMs > wait)
        ? "tie"
        : report.issues.some((i) => i.code === "CONNECT")
          ? "grant"
          : "eligible";
  return { readyMs, release, open, state, expired: !!report.gate && readyMs > wait };
}
