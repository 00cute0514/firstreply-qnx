import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { load, readText } from "./io.js";

const root = fileURLToPath(new URL("../", import.meta.url));
const assets = new Map([
  ["/", "web/index.html"],
  ["/style.css", "web/style.css"],
  ["/space-grotesk.woff2", "web/fonts/space-grotesk.woff2"],
  ["/ibm-plex-mono.woff2", "web/fonts/ibm-plex-mono.woff2"],
  ["/lab", "codelab/index.html"],
  ...["app", "engine", "trace", "diff", "parse"].map(
    (name) => [`/${name}.js`, `dist/${name}.js`] as const,
  ),
]);
export function serve(port: number) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw Error("Invalid port.");
  const server = createServer((req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader(
      "Content-Security-Policy",
      `default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; style-src 'self' 'unsafe-inline'; script-src 'self'${req.url === "/lab" ? " 'unsafe-inline'; font-src 'self' data:" : ""}`,
    );
    const address = server.address();
    if (
      !address ||
      typeof address === "string" ||
      req.headers.host !== `127.0.0.1:${address.port}` ||
      req.method !== "GET"
    ) {
      res.writeHead(403).end();
      return;
    }
    try {
      if (req.url === "/sample.json") {
        const target = load(join(root, "target"));
        const incident = { ...target, ...load(join(root, "cases/race")) };
        res.writeHead(200, { "Content-Type": "application/json" }).end(
          JSON.stringify({
            target,
            incident,
            trace: readText(join(root, "cases/bench.frlog")),
          }),
        );
        return;
      }
      const file = assets.get(req.url ?? "");
      if (!file) {
        res.writeHead(404).end();
        return;
      }
      const body = readFileSync(join(root, file));
      const mime = file.endsWith(".woff2")
        ? "font/woff2"
        : file.endsWith(".js")
          ? "text/javascript"
          : file.endsWith(".css")
            ? "text/css"
            : "text/html";
      res.writeHead(200, { "Content-Type": `${mime}; charset=utf-8` }).end(body);
    } catch {
      res.writeHead(500).end("Missing application asset. Rebuild FirstReply.");
    }
  });
  server.on("error", (e) => {
    console.error(e.message);
    process.exitCode = 2;
  });
  server.listen(port, "127.0.0.1", () => {
    const address = server.address();
    if (address && typeof address !== "string")
      console.log(`FirstReply   http://127.0.0.1:${address.port}`);
  });
  return server;
}
