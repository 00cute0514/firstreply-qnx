import { diff } from "./diff.js";
import { analyze, applyEdit, type Issue, type Report, schedule } from "./engine.js";
import type { Files } from "./parse.js";
import { replay } from "./trace.js";

function get<T extends HTMLElement = HTMLElement>(id: string) {
  const el = document.getElementById(id);
  if (!el) throw Error(`Missing control ${id}`);
  return el as T;
}
function tag<K extends keyof HTMLElementTagNameMap>(name: K, text = "", style = "") {
  const el = document.createElement(name);
  el.textContent = text;
  el.className = style;
  return el;
}
function button(text: string, click: () => void, style = "") {
  const b = tag("button", text, style);
  b.onclick = click;
  return b;
}
function pressed(el: HTMLElement, on: boolean) {
  el.setAttribute("aria-pressed", String(on));
}
function warn(e?: unknown) {
  const alert = get("notice");
  alert.hidden = !e;
  alert.textContent = e instanceof Error ? e.message : String(e ?? "");
}
function save(name: string, text: string) {
  const a = tag("a");
  a.download = name;
  a.href = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const ready = get<HTMLInputElement>("ready");
const delay = get<HTMLInputElement>("delay");
const budget = get<HTMLInputElement>("budget");
const events = get<HTMLTextAreaElement>("events");
const editor = get<HTMLDialogElement>("editor");
const content = get<HTMLTextAreaElement>("content");
let original: Files, files: Files, report: Report, active: string, fixture: string;
let history: Files[] = [];
let log: ReturnType<typeof replay> | undefined;
let probe = 0;
let example = true;
let focus: Issue | undefined;

function sweep(id: string) {
  const plot = get(id);
  plot.classList.remove("sweep");
  void plot.offsetWidth;
  plot.classList.add("sweep");
}

function drawModel() {
  const stat = ready.valueAsNumber,
    wait = delay.valueAsNumber;
  get("readyOut").textContent = `${stat} ms`;
  get("delayOut").textContent = `${wait} ms`;
  const lanes = get("lanes"),
    verdict = get("verdict");
  get("gate").textContent = report.gate
    ? `waitfor · ${report.gate.ms / 1000} s limit`
    : "No matching waitfor";
  lanes.replaceChildren();
  try {
    const sim = schedule(report, stat, wait);
    const labels = {
      early: `Open is ${stat - sim.open} ms early`,
      tie: "Order uncertain",
      grant: "Channel grant missing",
      eligible: "Open follows readiness",
    };
    verdict.textContent = (sim.expired ? "Wait expired. " : "") + labels[sim.state];
    verdict.classList.toggle("good", sim.state === "eligible" && !sim.expired);
    const span = Math.max(200, Math.ceil(Math.max(stat, sim.open) / 200) * 200);
    const axis = tag("div", "", "axis"),
      ticks = tag("div", "", "ticks");
    axis.append(tag("span", "Time / ms"), ticks);
    for (let i = 0; i <= 4; i++) ticks.append(tag("span", String((i * span) / 4)));
    lanes.append(axis);
    function lane(name: string, label: string, start: number, end: number, warning: boolean) {
      const row = tag("div", "", "lane");
      const rail = tag("div", "", "rail");
      rail.style.setProperty("--start", `${(start / span) * 100}%`);
      rail.style.setProperty("--end", `${(end / span) * 100}%`);
      rail.style.setProperty("--distance", `${((end - start) / span) * 100}%`);
      rail.style.setProperty("--color", warning ? "var(--orange)" : "var(--aqua)");
      rail.append(tag("b"), tag("em", `${label} ${end} ms`));
      row.append(tag("span", name, "name"), rail);
      lanes.append(row);
    }
    lane(report.producer.program, "stat", 0, stat, false);
    lane("procnto", "release", 0, sim.release, !report.gate || sim.expired);
    lane(report.consumer.program, "open", sim.release, sim.open, sim.state !== "eligible");
  } catch (e) {
    verdict.classList.remove("good");
    verdict.textContent = "Model paused";
    lanes.textContent = e instanceof Error ? e.message : "Check the route.";
  }
}
function showSource(file: string, line?: number) {
  active = file;
  const tabs = get("tabs"),
    code = get("code");
  tabs.replaceChildren();
  const { producer, server, client } = report;
  const names = [
    producer.file,
    ...Object.keys(files).filter((f) => f.endsWith(".secpol")),
    server.file,
    client.file,
  ];
  for (const name of names) {
    const b = button(name, () => showSource(name));
    pressed(b, name === file);
    tabs.append(b);
  }
  const target =
    line ?? [focus, server, client, report.route, producer].find((s) => s?.file === file)?.line;
  code.replaceChildren();
  const rows = files[file].split(/\r?\n/);
  if (rows.at(-1) === "") rows.pop();
  const frag = document.createDocumentFragment();
  rows.forEach((text, i) => {
    const row = tag("span", "", i + 1 === target ? "row focus" : "row");
    row.append(tag("i", String(i + 1)));
    for (const s of text.split(
      /(\b(?:allow|allow_attach|type|on|waitfor|secpol_resmgr_attach|open|read|int|static|return)\b)/,
    ))
      row.append(
        /^(allow|allow_attach|type|on|waitfor|secpol_resmgr_attach|open|read|int|static|return)$/.test(
          s,
        )
          ? tag("span", s)
          : s,
      );
    frag.append(row);
  });
  code.append(frag);
  code.scrollLeft = 0;
  code.scrollTop = 0;
  const mark = code.querySelector(".focus");
  if (mark && code.scrollHeight > code.clientHeight) {
    const lineHeight = Number.parseFloat(getComputedStyle(mark).lineHeight);
    const context = file === client.file ? 1 : 3;
    code.scrollTop = Math.max(0, (Number(target) - 1 - context) * lineHeight);
  }
}

function inspect(issue?: Issue) {
  focus = issue;
  const list = get("findings"),
    detail = get("detail");
  list.replaceChildren();
  detail.replaceChildren();
  const n = report.issues.length;
  get("count").textContent = n ? `${n} finding${n === 1 ? "" : "s"}` : "Route matched";
  for (const item of report.issues) {
    const b = button(item.code, () => inspect(item));
    pressed(b, item === issue);
    list.append(b);
  }
  showSource(
    issue?.file ?? report.route?.file ?? report.server.file,
    issue?.line ?? report.grant?.line,
  );
  if (!issue) {
    detail.append(
      tag("h3", "Check the first read", "clean"),
      tag(
        "p",
        "The startup order and channel rules match this path. A successful stat() cannot tell you when the first read returns.",
      ),
      tag(
        "div",
        `${report.producer.type}  →  ${report.channel}  ←  ${report.consumer.type}`,
        "proposal",
      ),
      button("Inspect read times", () => view(true), "primary"),
    );
    return;
  }
  detail.append(tag("h3", issue.title), tag("p", issue.detail));
  const tools = tag("div", "", "bar");
  if (issue.edit) {
    const edit = issue.edit;
    const insert = edit.text
      .split("\n")
      .filter((s) => s !== edit.original)
      .join("\n")
      .trim();
    detail.append(tag("div", `+ ${insert}`, "proposal"));
    tools.append(button("Try change", () => change(applyEdit(files, edit)), "primary"));
  } else
    tools.append(
      button(
        "Edit source",
        () => {
          showSource(issue.file, issue.line);
          openEditor();
        },
        "primary",
      ),
    );
  tools.append(
    button(`${issue.file} · line ${issue.line}`, () => showSource(issue.file, issue.line), "where"),
  );
  detail.append(tools);
}
function refresh() {
  warn();
  get("path").textContent = report.server.path;
  get("origin").textContent =
    (example ? "Docking example" : "Local files") + (history.length ? " · edited" : "");
  get<HTMLButtonElement>("undo").disabled = !history.length;
  get<HTMLButtonElement>("patch").disabled = !diff(original, files);
  drawModel();
  inspect(report.issues[0]);
  sweep("lanes");
}
function change(next: Files) {
  const result = analyze(next);
  history.push(files);
  files = next;
  report = result;
  refresh();
}
function openEditor() {
  get("filename").textContent = active;
  get("editError").textContent = "";
  content.value = files[active];
  editor.showModal();
  content.focus();
}
get("edit").onclick = openEditor;
get("form").onsubmit = (e) => {
  e.preventDefault();
  const next = files[active].includes("\r\n")
    ? content.value.replaceAll("\n", "\r\n")
    : content.value;
  try {
    if (next !== files[active]) change({ ...files, [active]: next });
    editor.close();
  } catch (err) {
    get("editError").textContent = err instanceof Error ? err.message : "Invalid change.";
  }
};
get("cancel").onclick = () => editor.close();
get("undo").onclick = () => {
  const prev = history.pop();
  if (!prev) return;
  files = prev;
  report = analyze(files);
  refresh();
};
get("patch").onclick = () => save("firstreply.patch", diff(original, files));
get("report").onclick = () => {
  let model: ReturnType<typeof schedule> | null;
  try {
    model = schedule(report, ready.valueAsNumber, delay.valueAsNumber);
  } catch {
    model = null;
  }
  save(
    "firstreply.json",
    JSON.stringify(
      {
        origin: get("origin").textContent,
        ...report,
        model,
        log: get("trace").hidden ? undefined : log,
      },
      null,
      2,
    ),
  );
};
ready.oninput = delay.oninput = drawModel;
get("play").onclick = () => sweep("lanes");
get("tracePlay").onclick = () => sweep("chart");

function drawTrace() {
  if (!log) return;
  const { samples, budgetUs, late, failed, worstUs } = log;
  const start = Math.max(0, Math.min(probe - 3, samples.length - 6));
  const set = samples.slice(start, start + 6);
  const max = 1.2 * Math.max(budgetUs, ...set.map((s) => s.totalUs));
  const chart = get("chart");
  chart.replaceChildren();
  get("traceType").textContent = log.illustrative ? "Illustrative data · µs" : "Imported data · µs";
  get("perf").textContent = `${failed} failed, ${late} late`;
  get("perf").classList.toggle("good", late + failed === 0);
  for (const [i, s] of set.entries()) {
    const fail = s.error !== null;
    const b = button(
      "",
      () => {
        probe = start + i;
        drawTrace();
      },
      fail || s.totalUs > budgetUs ? "late" : "",
    );
    const height = `${Math.max(2, (s.totalUs / max) * 100)}%`;
    const label = fail ? "Error" : s.totalUs > 99999 ? "Long" : String(s.totalUs);
    b.setAttribute("aria-label", `Probe ${start + i + 1} · ${fail ? "Error" : `${s.totalUs} µs`}`);
    b.style.setProperty("--height", height);
    pressed(b, probe === start + i);
    const bar = tag("b"),
      bottom = tag("i");
    bar.style.height = height;
    bottom.style.height = `${((s.openUs ?? 0) / Math.max(1, s.totalUs)) * 100}%`;
    bar.append(bottom);
    b.append(bar, tag("span", label));
    chart.append(b);
  }
  const line = tag("div", "", "limit");
  line.style.bottom = `${(budgetUs / max) * 100}%`;
  chart.append(line);
  const selected = samples[probe];
  const lines = events.value.split("\n");
  let index = -1;
  const first = lines.findIndex((line) => /^FR1 \d+ probe /.test(line.trim()) && ++index === probe);
  if (first >= 0)
    events.scrollTop =
      Math.max(0, first - 2) * Number.parseFloat(getComputedStyle(events).lineHeight);
  get("probe").textContent = `Probe ${probe + 1} of ${samples.length}`;
  get<HTMLButtonElement>("prev").disabled = probe === 0;
  get<HTMLButtonElement>("next").disabled = probe === samples.length - 1;
  const dl = tag("dl");
  for (const [k, v] of [
    ["Open", selected.openUs],
    ["Read", selected.readUs],
    ["Total", selected.totalUs],
    ["Worst reply in log", worstUs],
  ] as const)
    dl.append(tag("dt", k), tag("dd", v === null ? "No result" : `${v} µs`));
  const result =
    selected.error !== null
      ? selected.error
        ? `Failed with errno ${selected.error}`
        : "End of file"
      : `${selected.bytes} bytes returned. ${selected.totalUs > budgetUs ? `${selected.totalUs - budgetUs} µs over budget.` : "Within budget."}`;
  get("stats").replaceChildren(dl, tag("p", result));
}
function parseTrace(reset = false) {
  warn();
  get("budgetOut").textContent = `${budget.value} µs`;
  try {
    log = replay(events.value, report.client.path, budget.valueAsNumber);
    if (reset) {
      const bad = log.samples.findIndex((s) => s.error !== null);
      const worst = log.worstUs;
      probe = bad >= 0 ? bad : log.samples.findIndex((s) => s.totalUs === worst);
    }
    drawTrace();
    if (reset) sweep("chart");
  } catch (e) {
    clearTrace();
    warn(e);
  }
}
function clearTrace() {
  log = undefined;
  get("chart").replaceChildren();
  get("stats").replaceChildren();
  get("perf").textContent = "Analyze a log";
  get("probe").textContent = "No probe selected";
  get("traceType").textContent = "";
  get<HTMLButtonElement>("prev").disabled = get<HTMLButtonElement>("next").disabled = true;
}
get("prev").onclick = () => {
  if (probe > 0) probe--;
  drawTrace();
};
get("next").onclick = () => {
  if (log && probe < log.samples.length - 1) probe++;
  drawTrace();
};
events.oninput = clearTrace;
budget.oninput = () => parseTrace(!log);
get("parse").onclick = () => parseTrace(true);
get("exampleTrace").onclick = () => {
  events.value = fixture;
  parseTrace(true);
};
function view(trace: boolean) {
  warn();
  pressed(get("startup"), !trace);
  pressed(get("timing"), trace);
  get("trace").hidden = !trace;
  get("plan").hidden = trace;
  if (trace) {
    if (events.value.trim()) parseTrace(true);
    else clearTrace();
  } else {
    drawModel();
    sweep("lanes");
  }
}
get("startup").onclick = () => view(false);
get("timing").onclick = () => view(true);
function project(inputs: Files, isSample: boolean) {
  const result = analyze(inputs);
  original = inputs;
  files = inputs;
  report = result;
  example = isSample;
  history = [];
  ready.value = "180";
  delay.value = "20";
  budget.value = "2000";
  events.value = example ? fixture : "";
  get<HTMLButtonElement>("exampleTrace").disabled = report.client.path !== "/dev/range";
  get("budgetOut").textContent = `${budget.value} µs`;
  refresh();
  view(false);
}
function choose(id: string, field: string, fn: (f: Files) => void) {
  const picker = get<HTMLInputElement>(field);
  get(id).onclick = () => picker.click();
  picker.onchange = async () => {
    const selected = Array.from(picker.files ?? []);
    picker.value = "";
    if (!selected.length) return;
    try {
      const data: Files = {};
      for (const f of selected) {
        if (f.size > 1048576 || !/^[\w.-]+$/.test(f.name) || Object.hasOwn(data, f.name))
          throw Error("Use unique ASCII names up to 1 MiB per file.");
        data[f.name] = await f.text();
      }
      fn(data);
    } catch (e) {
      warn(e);
    }
  };
}
choose("choose", "files", (data) => {
  if (Object.keys(data).length !== 4)
    throw Error("Select one .build, one .secpol and two C files named for the executables.");
  project(data, false);
});
choose("loadTrace", "logFile", (data) => {
  events.value = Object.values(data)[0];
  parseTrace(true);
});
try {
  const response = await fetch("/sample.json");
  const sample: { incident: Files; trace: string } = await response.json();
  fixture = sample.trace;
  get("reset").onclick = () => project(sample.incident, true);
  project(sample.incident, true);
} catch {
  warn("Could not load the example. Rebuild the project and restart the local server.");
}
