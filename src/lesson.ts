import { analyze, schedule } from "./engine.js";
import type { Files } from "./parse.js";
import { replay } from "./trace.js";

declare const SAMPLE: Files;
declare const BENCH: string;
const mkifs = "neutrino.utilities/topic/m/mkifs.html";
const readRef = "neutrino.resmgr/topic/read_write_Sample_IO_READ.html";
const plan = analyze(SAMPLE);
const slow = replay(BENCH, plan.client.path, 2000).samples[3];
const withGate = {
  ...SAMPLE,
  "dock.build": SAMPLE["dock.build"].replace(
    "  on -T dock_t",
    "  waitfor /dev/range 0.5\n    on -T dock_t",
  ),
};
const short = analyze(withGate);

type Lesson = {
  name: string;
  title: string;
  intro: string;
  question: string;
  code: string;
  options?: string[];
  hint: string;
  answer: (value: string) => string;
  success: string;
  link: string;
  source: string;
};
const lessons: Lesson[] = [
  {
    name: "Find the endpoint",
    title: "Will the robot get a reading?",
    intro:
      "A robot wakes at its dock. The range service runs in a different process. Trace the first read across a QNX resource manager, a boot script and a channel policy.",
    code: '// ranged.c\n#define DEVICE "/dev/range"\nsecpol_resmgr_attach(NULL, d, &limits, DEVICE, _FTYPE_ANY, 0,\n                     &connect, &io, &node, NULL);',
    question: "Which pathname should dock.c pass to open()?",
    options: ["/dev/ranged", "/dev/range", "/proc/boot/ranged"],
    hint: "Follow the fourth argument, DEVICE. The executable name and the node name can differ.",
    answer: (v) =>
      v === plan.server.path
        ? ""
        : "That names a different object. Resolve DEVICE in the attach call.",
    success:
      "The client opens /dev/range. Its read becomes a message. The resource manager returns the data through the dispatch library.",
    link: "security.system/topic/secpol_resmgr_attach.html",
    source: "How secpol_resmgr_attach publishes a path",
  },
  {
    name: "Order the boot",
    title: "Hold the client for half a second",
    intro:
      "An ampersand lets procnto start the next command while ranged initializes. Give the path up to 0.5 seconds to answer stat().",
    code: "[+script] .dock = {\n    on -T range_srv_t ranged &\n    [ your command here ]\n    on -T dock_t dock\n}",
    question: "Enter one internal mkifs command between the two launches.",
    hint: "Type waitfor followed by the device path and 0.5. The unit is seconds.",
    answer: (v) => {
      const f = {
        ...SAMPLE,
        "dock.build": SAMPLE["dock.build"].replace(
          "    on -T dock_t",
          `    ${v}\n    on -T dock_t`,
        ),
      };
      const r = analyze(f);
      return r.gate?.ms === 500 && /^waitfor\s/.test(v)
        ? ""
        : "Use the published path and a half-second limit. The default is 5.0 seconds.";
    },
    success:
      "The parser found the barrier before dock. It checks stat() and has a timeout. It cannot prove a first read will succeed.",
    link: mkifs,
    source: "mkifs script files and internal waitfor",
  },
  {
    name: "Follow the channel",
    title: "Grant access to the right channel",
    intro:
      "The policy assigns a channel type when the server attaches the path. The existing grant names the server process. Replace that grant with one exact rule.",
    code: SAMPLE["dock.secpol"].trim(),
    question: "Write a channel connect rule for dock_t. Include the final semicolon.",
    hint: "The last name in allow_attach is the channel type. Use allow dock_t range_ch_t:channel connect;",
    answer: (v) => {
      if (!/^allow\s+[^;]+;$/.test(v)) return "Enter one allow statement ending in a semicolon.";
      const r = analyze({
        ...withGate,
        "dock.secpol": SAMPLE["dock.secpol"].replace(/allow dock_t .*;/, () => v),
      });
      return r.grant ? "" : "Look at the optional channel type after /dev/range.";
    },
    success:
      "The channel type is range_ch_t. This scoped grant leaves other channels alone. Review the whole policy before deployment.",
    link: "security.system/topic/manual/secpol_language.html",
    source: "QNX channel and pathname rules",
  },
  {
    name: "Break the wait",
    title: "Find a late startup",
    intro:
      "The model releases the script at stat readiness or the 500 ms limit, whichever comes first. Add 20 ms for client startup. Assume the script continues after timeout.",
    code: "waitfor /dev/range 0.5\non -T dock_t dock",
    question: "Move stat readiness until open() is strictly earlier than readiness.",
    hint: "The modeled client opens at 520 ms after a timeout. Try 620 ms.",
    answer: (v) =>
      schedule(short, Number(v), 20).state === "early"
        ? ""
        : "The client still reaches the path at or after readiness. Push past 520 ms.",
    success:
      "A timeout leaves a race. Handle a failed open explicitly. This model ignores polling granularity and scheduling jitter.",
    link: mkifs,
    source: "QNX startup synchronization",
  },
  {
    name: "Time the reply",
    title: "Locate the missed budget",
    intro:
      "Probe four has a 2,000 µs budget. Subtract the first timestamp from the last. Then isolate the interval after open returned. These values are illustrative.",
    code: BENCH.split("\n").slice(10, 13).join("\n"),
    question: "Which interval alone exceeds the budget?",
    options: ["open()", "read()", "Neither"],
    hint: "Subtract 109350 from 111480. The final value on the reply line is the byte count.",
    answer: (v) =>
      v === "read()" && slow.readUs !== null && slow.readUs > 2000
        ? ""
        : "Use the timestamp on the opened event to split the call costs.",
    success: `Open took ${slow.openUs} µs. Read took ${slow.readUs} µs. The ${slow.totalUs} µs total missed the budget by 480 µs. Investigate the handler and scheduler with a target trace.`,
    link: readRef,
    source: "How QNX handles an I/O read message",
  },
  {
    name: "Run on QEMU",
    title: "Capture your own first reply",
    intro:
      "Optional target exercise. Use the repository on Ubuntu with a licensed QNX SDP 8.0, CMake, QEMU and the image packages. The service returns a fixed 13-byte range sample.",
    code: "source ~/qnx800/qnxsdp-env.sh\nbash target/qemu.sh x86_64\n\n# Inside the disposable guest as root\n/proc/boot/ranged &\nwaitfor /dev/range 5.0\n/proc/boot/dock > /tmp/run.frlog\ncat /tmp/run.frlog",
    question:
      "Copy the log back to the host. Run node dist/cli.js check target --trace run.frlog --budget 2000 after npm ci and npm run build.",
    hint: "For AArch64 use aarch64le. This VM runs the sample manually. The path policy fragment is not a whole-system policy.",
    answer: () => "",
    success: "",
    link: "neutrino.utilities/topic/m/mkqnximage.html",
    source: "Build, run and stop a QEMU image",
  },
];

function el<T extends HTMLElement = HTMLElement>(id: string) {
  const elem = document.getElementById(id);
  if (!elem) throw Error(id);
  return elem as T;
}
const solved = new Set<number>();
let step = 0;
const answers: string[] = lessons.map((_, i) => (i === 3 ? "180" : ""));
const feedback = el("feedback");
const next = el<HTMLButtonElement>("next");
function status() {
  el<HTMLProgressElement>("progress").value = solved.size;
  el("score").textContent = `${solved.size} of 5 exercises complete`;
  next.disabled = step < 5 && !solved.has(step);
  document.querySelectorAll("nav button").forEach((btn, i) => {
    btn.setAttribute("aria-current", i === step ? "step" : "false");
    btn.classList.toggle("done", solved.has(i));
  });
}
function render(i: number) {
  step = i;
  const lesson = lessons[i];
  el("title").textContent = lesson.title;
  el("intro").textContent = lesson.intro;
  const pane = el("exercise"),
    block = document.createElement("pre");
  block.textContent = lesson.code;
  const label = document.createElement("label");
  label.textContent = lesson.question;
  pane.replaceChildren(block, label);
  function change(value: string) {
    answers[i] = value;
    solved.delete(i);
    feedback.textContent = "";
    status();
  }
  if (lesson.options) {
    const group = document.createElement("fieldset");
    group.setAttribute("aria-label", lesson.question);
    for (const choice of lesson.options) {
      const b = document.createElement("button");
      b.textContent = choice;
      b.setAttribute("aria-pressed", String(answers[i] === choice));
      b.onclick = () => {
        change(choice);
        for (const btn of group.children) btn.setAttribute("aria-pressed", String(btn === b));
      };
      group.append(b);
    }
    pane.append(group);
  } else if (i !== 5) {
    const field = document.createElement("input");
    field.type = i === 3 ? "range" : "text";
    field.id = "entry";
    label.htmlFor = field.id;
    field.autocomplete = "off";
    field.spellcheck = false;
    pane.append(field);
    if (i === 3) {
      field.min = "0";
      field.max = "1000";
      field.step = "10";
      const value = document.createElement("small");
      pane.append(value);
      const update = () => {
        const s = schedule(short, field.valueAsNumber, 20);
        value.textContent = `Stat ready ${s.readyMs} ms   /   Open ${s.open} ms   /   ${s.expired ? "Wait expired" : "Wait satisfied"}`;
      };
      field.value = answers[i];
      update();
      field.oninput = () => {
        change(field.value);
        update();
      };
    } else {
      field.value = answers[i];
      field.oninput = () => change(field.value.trim());
      field.onkeydown = (e) => {
        if (e.key === "Enter") el("check").click();
      };
    }
  }
  el("check").hidden = i === 5;
  next.textContent = i === 5 ? "Review lessons" : i === 4 ? "Optional target run" : "Next lesson";
  next.onclick = () => render((i + 1) % lessons.length);
  el("hint").textContent = i === 5 ? "VM notes" : "Hint";
  el("hint").onclick = () => {
    feedback.className = "";
    feedback.textContent = lesson.hint;
  };
  function check() {
    try {
      const message = lesson.answer(answers[i]);
      if (!message) solved.add(i);
      feedback.className = message ? "" : "ok";
      feedback.textContent = message || lesson.success;
    } catch (e) {
      feedback.className = "";
      feedback.textContent = e instanceof Error ? e.message : "Review the syntax.";
    }
    status();
  }
  el("check").onclick = check;
  feedback.textContent = "";
  if (solved.has(i)) check();
  const ref = el<HTMLAnchorElement>("reference");
  ref.href = `https://www.qnx.com/developers/docs/8.0/com.qnx.doc.${lesson.link}`;
  ref.textContent = lesson.source;
  status();
  window.scrollTo(0, 0);
}
lessons.forEach((lesson, i) => {
  const b = document.createElement("button"),
    n = document.createElement("b"),
    name = document.createElement("span");
  n.textContent = String(i + 1);
  name.textContent = lesson.name;
  b.setAttribute("aria-label", lesson.name);
  b.append(n, name);
  b.onclick = () => render(i);
  document.querySelector("nav")?.append(b);
});
render(0);
