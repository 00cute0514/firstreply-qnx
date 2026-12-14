import { readFileSync, writeFileSync } from "node:fs";
import { build } from "esbuild";
import { load } from "../dist/io.js";

const { outputFiles } = await build({
  entryPoints: ["src/lesson.ts"],
  bundle: true,
  write: false,
  minify: true,
  charset: "utf8",
  define: {
    SAMPLE: JSON.stringify({ ...load("target"), ...load("cases/race") }),
    BENCH: JSON.stringify(readFileSync("cases/bench.frlog", "utf8")),
  },
});
const font = (name) => readFileSync(`web/fonts/${name}.woff2`).toString("base64");
const notice = ["space-grotesk", "ibm-plex-mono"]
  .map((name) => readFileSync(`web/fonts/${name}.txt`, "utf8"))
  .join("\n");
const html = readFileSync("codelab/template.html", "utf8")
  .replace("SPACEFONT", font("space-grotesk"))
  .replace("MONOFONT", font("ibm-plex-mono"))
  .replace("LESSONSCRIPT", () => outputFiles[0].text.replaceAll("</script", "<\\/script"))
  .replace(
    "</body>",
    () => `<script type="text/plain" id="font-licenses">${notice}</script></body>`,
  );
writeFileSync("codelab/index.html", html);
