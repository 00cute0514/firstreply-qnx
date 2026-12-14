export type Files = Record<string, string>;
export type Source = { file: string; line: number };
export type Endpoint = Source & { path: string; program: string; call: string };
export type Launch = Source & { program: string; type: string; background: boolean };
export type Gate = Source & { path: string; ms: number };

export function one(files: Files, suffix: string) {
  const names = Object.keys(files).filter((name) => name.endsWith(suffix));
  if (names.length !== 1) throw Error(`Expected one ${suffix} file.`);
  return names[0];
}

function lineAt(text: string, offset: number) {
  return text.slice(0, offset).split("\n").length;
}

function blank(token: string) {
  return token.replace(/[^\n]/g, " ");
}

function calls(file: string, text: string) {
  const code = text.replace(
    /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\/\/[^\n]*|\/\*[\s\S]*?\*\//g,
    (t) => (t.startsWith("/") ? blank(t) : t),
  );
  const constants = new Map<string, string>();
  const conditional = /^[ \t]*#[ \t]*(?:if|ifdef|ifndef|elif|else|endif)\b/m.exec(code);
  if (conditional)
    throw Error(
      `${file} line ${lineAt(code, conditional.index)} • Isolate the active code without conditional directives.`,
    );
  const changed = new Set<string>();
  for (const m of code.matchAll(/^[ \t]*#[ \t]*undef[ \t]+(\w+)/gm)) changed.add(m[1]);
  for (const m of code.matchAll(/^\s*#define\s+(\w+)\s+"([^"]+)"[ \t]*$/gm)) {
    if (constants.has(m[1])) changed.add(m[1]);
    constants.set(m[1], m[2]);
  }
  const found: Endpoint[] = [];
  const tokens =
    /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b(secpol_resmgr_attach|resmgr_attach|open)\s*\(/g;
  for (const match of code.matchAll(tokens)) {
    const call = match[1];
    if (!call) continue;
    const line = lineAt(code, match.index);
    let start = match.index + match[0].length;
    const args: string[] = [];
    let depth = 0;
    let closed = false;
    for (const part of code.slice(start).matchAll(/"(?:\\.|[^"\\])*"|[(),]/g)) {
      const token = part[0];
      const i = match.index + match[0].length + part.index;
      if (token === "(") depth++;
      else if (token === ")" && depth) depth--;
      else if (!depth && (token === "," || token === ")")) {
        args.push(code.slice(start, i).trim());
        if (token === ")") {
          closed = true;
          break;
        }
        start = i + 1;
      }
    }
    if (
      !closed ||
      (call === "open" ? args.length < 2 : args.length !== (call === "resmgr_attach" ? 8 : 10))
    ) {
      throw Error(`${file} line ${line} has an incomplete ${call} call.`);
    }
    const arg = args[call === "open" ? 0 : call === "resmgr_attach" ? 2 : 3] ?? "";
    if (call !== "open" && args[call === "resmgr_attach" ? 3 : 4] !== "_FTYPE_ANY")
      throw Error(`${file} line ${line} requires an ordinary _FTYPE_ANY attachment.`);
    if (changed.has(arg))
      throw Error(`${file} line ${line} • Resolve redefinitions of ${arg} before analysis.`);
    const path = constants.get(arg) ?? /^"([^"]+)"$/.exec(arg)?.[1];
    if (!path || !/^\/[A-Za-z0-9_.+/-]+$/.test(path))
      throw Error(`${file} line ${line} needs a literal absolute path or a local string #define.`);
    found.push({ file, line, path, call, program: file.slice(0, -2) });
  }
  return found;
}

export function endpoints(files: Files) {
  const all = Object.keys(files)
    .filter((f) => f.endsWith(".c"))
    .flatMap((f) => calls(f, files[f]));
  const server = all.filter((x) => x.call !== "open");
  const client = all.filter((x) => x.call === "open");
  if (server.length !== 1 || client.length !== 1 || server[0].file === client[0].file)
    throw Error(
      "Isolate one resmgr_attach or secpol_resmgr_attach and one open in separate <executable>.c files.",
    );
  return { server: server[0], client: client[0] };
}

const base = (path: string) => path.slice(path.lastIndexOf("/") + 1);
export function boot(files: Files) {
  const file = one(files, ".build");
  const launches: Launch[] = [],
    waits: Gate[] = [];
  const images = new Set<string>();
  let block: "script" | "other" | undefined;
  let scripts = 0;
  for (const [index, raw] of files[file].split("\n").entries()) {
    const line = index + 1;
    const fail = (why: string) => Error(`${file} line ${line} • ${why}`);
    const text = raw.split("#")[0].trim();
    if (!text) continue;
    if (text === "}" && block) {
      block = undefined;
      continue;
    }
    if (block === "other") continue;
    if (!block) {
      const attrs = /^\[([^\]]*)\]/.exec(text)?.[1]?.split(/\s+/) ?? [];
      const item = text.replace(/^\[[^\]]*\]\s*/, "");
      if (attrs.includes("+script")) {
        if (!/=\s*\{$/.test(item)) throw fail("Supply an inline +script block.");
        block = "script";
        scripts++;
      } else if (/=\s*\{$/.test(item)) block = "other";
      else if (item && !attrs.some((a) => a === "type=dir" || a === "type=link"))
        images.add(base(item.split(/[\s=]/)[0]));
      continue;
    }
    const attributes = /^\[([^\]]*)\]/.exec(text)?.[1]?.split(/\s+/) ?? [];
    const cmd = text
      .replace(/^\[[^\]]*\]\s*/, "")
      .replace(/&$/, "")
      .trim()
      .split(/\s+/);
    if (!cmd[0] && attributes.includes("+external"))
      throw fail("Isolate internal commands without a persistent +external modifier.");
    if (cmd[0] === "waitfor") {
      if (
        attributes.includes("+external") ||
        text.endsWith("&") ||
        cmd.length < 2 ||
        cmd.length > 3 ||
        !cmd[1].startsWith("/") ||
        !/^\d+(?:\.\d)?$/.test(cmd[2] ?? "5")
      )
        throw fail("Use internal waitfor /path [seconds] with at most one decimal place.");
      const ms = Number(cmd[2] ?? 5) * 1000;
      if (!Number.isSafeInteger(ms) || ms === 0) throw fail("Provide a positive timeout.");
      waits.push({ file, line, path: cmd[1], ms });
      continue;
    }
    if (base(cmd[0]) === "on") {
      if (cmd[1] !== "-T" || !cmd[3] || cmd[3].startsWith("-") || !/^\w+$/.test(cmd[2]))
        throw fail("Isolate launches of the form on -T type executable [args].");
      launches.push({
        file,
        line,
        type: cmd[2],
        program: base(cmd[3]),
        background: text.endsWith("&"),
      });
    } else if (cmd[0])
      launches.push({
        file,
        line,
        type: "",
        program: base(cmd[0]),
        background: text.endsWith("&"),
      });
  }
  if (block || !scripts) throw Error(`${file} needs a complete inline [+script] block.`);
  return { file, launches, waits, images };
}

export function policy(files: Files) {
  const file = one(files, ".secpol");
  const text = files[file].replace(/#[^\n]*/g, blank);
  const types = new Set<string>(["default"]);
  const paths: (Source & { type: string; path: string; channel: string })[] = [];
  const grants: (Source & { client: string; channel: string })[] = [];
  let start = 0;
  for (const m of text.matchAll(/;/g)) {
    const raw = text.slice(start, m.index);
    const rule = raw.trim().replace(/\s+/g, " ");
    const line = lineAt(text, start + raw.search(/\S/));
    start = m.index + 1;
    const type = /^type (\w+)$/.exec(rule);
    const path = /^allow_attach (\w+) (\/[\w./+-]+)(?: (\w+))?$/.exec(rule);
    const grant = /^allow (\w+) (\w+)\s*:\s*channel (?:connect|\{\s*connect\s*\})$/.exec(rule);
    if (type) {
      if (types.has(type[1])) throw Error(`${file} line ${line} repeats type ${type[1]}.`);
      types.add(type[1]);
    } else if (path && !path[2].includes("...")) {
      paths.push({ file, line, type: path[1], path: path[2], channel: path[3] ?? path[1] });
    } else if (grant) grants.push({ file, line, client: grant[1], channel: grant[2] });
    else
      throw Error(
        `${file} line ${line} • Isolate type, exact allow_attach and channel connect statements.`,
      );
  }
  if (text.slice(start).trim()) throw Error(`${file} has an unterminated statement.`);
  for (const p of [...paths, ...grants]) {
    for (const type of ["type" in p ? p.type : p.client, p.channel]) {
      if (!types.has(type)) throw Error(`${file} line ${p.line} uses undeclared type ${type}.`);
    }
  }
  return { file, types, paths, grants };
}
