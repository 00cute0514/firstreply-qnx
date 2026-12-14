import type { Files } from "./parse.js";
export function diff(before: Files, after: Files) {
  const chunks: string[] = [];
  for (const [file, old] of Object.entries(before)) {
    if (old === after[file]) continue;
    if (!/^[a-zA-Z0-9_.-]+$/.test(file)) throw Error("Patch export needs simple ASCII file names.");
    const minus = old.split("\n"),
      plus = after[file].split("\n");
    const terminated = old.endsWith("\n");
    if (terminated) minus.pop();
    if (plus.at(-1) === "") plus.pop();
    const marker = "\\ No newline at end of file";
    chunks.push(
      `--- a/${file}`,
      `+++ b/${file}`,
      `@@ -1,${minus.length} +1,${plus.length} @@`,
      ...minus.map((l) => `-${l}`),
      ...(!terminated ? [marker] : []),
      ...plus.map((l) => `+${l}`),
      ...(!after[file].endsWith("\n") ? [marker] : []),
    );
  }
  return chunks.length ? `${chunks.join("\n")}\n` : "";
}
