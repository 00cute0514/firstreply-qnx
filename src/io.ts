import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { Files } from "./parse.js";

export function readText(path: string) {
  if (statSync(path).size > 1024 * 1024) throw Error("Limit each input to 1 MiB.");
  return readFileSync(path, "utf8").replace(/^\uFEFF/, "");
}

export function load(path: string): Files {
  const names = readdirSync(path, { withFileTypes: true }).filter(
    (d) => d.isFile() && /\.(build|secpol|c)$/.test(d.name),
  );
  return Object.fromEntries(names.map((d) => [d.name, readText(join(path, d.name))]));
}
