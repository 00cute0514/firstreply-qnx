# FirstReply

**Can a docking robot get its first range reading in time?** FirstReply is a local developer tool for **QNX OS 8.0**. It follows one device path from a resource manager to its client, checks the boot script and channel policy, then separates the cost of opening the device from the cost of its first read.

Our example has two independent defects. The client can open `/dev/range` before it exists. After you fix the order, it still lacks access to the channel assigned at attachment. Even with both fixes, one illustrative reply takes 2,480 µs against a 2,000 µs budget.

[Interactive offline lab](codelab/index.html) · [Walkthrough](codelab/CODELAB.md) · [QNX references and scope](docs/evidence.md) · [Target guide](target/README.md)

## Run the host tool

Use Node.js 22 or newer with npm. From the repository root, in Bash, cmd or PowerShell 7, run

```sh
npm ci && npm start
```

Open [127.0.0.1:8410](http://127.0.0.1:8410/). On Windows PowerShell 5.1, run `npm.cmd ci` and `npm.cmd start` separately. The first install needs npm registry access. There are no runtime packages, login, cloud services or board requirements for host analysis. If the port is busy, run `npm run build` and then `node dist/cli.js serve --port 8411`. Use Ctrl+C to stop.

For a zero-install exercise, download and open **`codelab/index.html`** directly. Its script, samples, typefaces and license notices are embedded. The [text version](codelab/CODELAB.md) includes expected results.

![Startup view showing the client opening 160 milliseconds before the resource manager is ready](docs/startup.png)

## Reproduce the incident

1. **Play the race.** Open the supplied example. The model starts `ranged` in the background. With stat readiness at 180 ms and client delay at 20 ms, `open()` starts 160 ms early. Move the client to 240 ms. That schedule avoids the race. The missing synchronization is still a finding. Return to 20 ms.
2. **Try the two changes separately.** Choose **WAIT → Try change**. The script now waits for the path. **CONNECT** still points at the old grant. In `dock.secpol`, compare the last name on `allow_attach` with the channel in the client rule. Choose **Try change** again. **Route matched** means the selected static checks pass.
3. **Break the revised plan.** Set **Stat ready** to 6,000 ms. With a 5,000 ms wait limit and 20 ms of client startup, the modeled open can still be 980 ms early. Restore 180 ms. Use **Save patch** to download a unified diff for review. **Undo** and **Edit source** work in memory.
4. **Measure a separate question.** Select **First read**. Probe 4 takes 350 µs to open and another 2,130 µs to read. Raise the budget to 2,480 µs. The late count drops to zero because a reply exactly on budget passes. The timestamps stay unchanged. This log is hand-authored.
5. **Try your own input.** Select **Open files** and choose `target/dock.build`, `target/dock.secpol`, `target/ranged.c` and `target/dock.c` together. Then choose **First read → Import .frlog**. Select `cases/bench.frlog` or a serial log from the [target exercise](target/README.md). Use **Export JSON** in this view to include the parsed log.

![First-read view showing the 350 microsecond open and 2130 microsecond read in probe four](docs/probe.png)

## Run in a terminal or CI

Build once with `npm ci` and `npm run build`. These commands are independent. Several intentionally return status 1 to make the failure visible.

```sh
node dist/cli.js check target
node dist/cli.js check target --overlay cases/race
node dist/cli.js check target --overlay cases/race --ready 180 --delay 20 --json
node dist/cli.js check target --overlay cases/race --patch
node dist/cli.js check target --ready 6000 --delay 20
node dist/cli.js check target --trace cases/bench.frlog --budget 2000
node dist/cli.js check target --trace cases/bench.frlog --budget 2480
```

| Command in order | Expected result |
| --- | --- |
| Baseline | 0 · Static route matched |
| Broken overlay | 1 · `WAIT dock.build:3` and `CONNECT dock.secpol:6` |
| Modeled overlay | 1 · JSON contains `state: early`, release 0, open 20 |
| Patch preview | 0 · Two reviewable file changes on stdout. Inputs are untouched. |
| Slow startup | 1 · Timeout and early open at 5,020 ms |
| First budget | 1 · Six illustrative probes, one late, zero failed |
| Second budget | 0 · Worst reply equals the new threshold |

The CLI reads immediate `.c`, `.build` and `.secpol` files in a directory. The overlay replaces files by basename. Keep one route in that directory. `--ready` and `--delay` take whole milliseconds from 0 through 60,000. `--budget` takes positive integer microseconds and defaults to 2,000. The trace path must match the client.

Normal checks exit **0** for a match, **1** for a finding, uncertain order, expired wait, failure or late reply, and **2** for unsupported input or usage. `--patch` is a preview mode. It exits 1 if any manual findings remain after the proposed edits. Review the *whole* diff before applying it. In particular, confirm other channels do not rely on a replaced grant. Patch filenames are relative to the analyzed directory. For this example, check a downloaded patch with `git apply --check --directory=cases/race firstreply.patch` from the repository root.

## Evidence of QNX 8.0 use

| Source | What to inspect |
| --- | --- |
| [src/parse.ts](src/parse.ts) | `endpoints()` resolves the different path arguments of `resmgr_attach()` and `secpol_resmgr_attach()`. `boot()` reads inline `[+script]` blocks, background launches, `on -T`, internal `waitfor` and image names. `policy()` extracts exact attach rules and channel grants. |
| [src/engine.ts](src/engine.ts) | `analyze()` joins executable names to process types and resolves the channel type assigned on attach. `schedule()` explores startup timing independently. |
| [target/dock.build](target/dock.build) and [target/dock.secpol](target/dock.secpol) | The integration fragments bind `range_srv_t` to `/dev/range` and assign `range_ch_t` to its channel. The client `dock_t` needs the matching connect rule. |
| [target/ranged.c](target/ranged.c) | `dispatch_create_channel()`, `secpol_resmgr_attach()` and `serve_read()` connect a fixed sample to the QNX resource manager framework. `dispatch_handler()` handles the request and reply path. |
| [target/dock.c](target/dock.c) and [src/trace.ts](src/trace.ts) | `micros()` timestamps `open()` and `read()` with `CLOCK_MONOTONIC`. `replay()` validates the resulting FR1 sequence, isolates failed calls and splits successful replies. |
| [target/qnx.cmake](target/qnx.cmake), [CMakeLists.txt](target/CMakeLists.txt) and [qemu.sh](target/qemu.sh) | QNX SDP 8.0, `qcc`, libsecpol, `secpolcompile` and `mkqnximage` for QEMU x86_64 or AArch64 little-endian. |

### Optional QNX target

On an Ubuntu host with a licensed **QNX SDP 8.0**, matching target packages, CMake 3.22+, a native build tool, QEMU and image tooling, use a disposable workspace without spaces.

```sh
source ~/qnx800/qnxsdp-env.sh
bash target/qemu.sh x86_64
# For a separate AArch64 image, use bash target/qemu.sh aarch64le
```

Inside the guest as root, run `/proc/boot/ranged &`, then `waitfor /dev/range 5.0`. Only after success run `/proc/boot/dock > /tmp/run.frlog`. Copy the file to the repository root and run `node dist/cli.js check target --trace run.frlog --budget 2000`. See the [complete target procedure](target/README.md) for prerequisites, results, recovery and shutdown.

**Verification boundary.** The host CLI, analyzer and tests ran on Windows and Linux. The inspector and both codelab delivery modes ran in a Windows browser. A Linux control exercised the POSIX client against a regular file. QNX headers, `qcc`, policy compilation and QNX guest boot were unavailable here. The QNX exercise follows the linked documentation and remains unverified on target. The VM helper stages the binaries for a manual run. It never installs the partial policy as a system policy.

## How the pieces fit

```text
C endpoints + mkifs script + secpol fragment
                      |
           parse.ts → engine.ts → line findings → diff.ts
                           |                    → timing model
                           |
target/dock.c → FR1 → trace.ts → call intervals and budget
                           |
                   CLI / browser / lab
```

The [CLI](src/cli.ts), [browser](src/app.ts) and [lab](src/lesson.ts) share the same analysis code. The [host server](src/serve.ts) only serves a fixed list of local assets and the example on loopback. Selected files are parsed in the browser. A JSON export can contain paths, rules and proposed source lines. Treat it and exported patches like the original source.

FirstReply reasons about an isolated path. It cannot evaluate a whole board support package, prove privilege sufficiency, infer arbitrary C control flow or bound worst-case execution time. See the [input contract and official reference map](docs/evidence.md).

## Test and rebuild

```sh
npm run lint
npm test
npm run lab
```

Lint covers the TypeScript, tests and lab builder. TypeScript uses strict mode. Tests exercise the parsers, repair round-trip, CLI status, loopback server and trace state machine. `npm run lab` regenerates the checked-in standalone page from `src/lesson.ts`, `codelab/template.html` and the example files.

Released by Team NoA under the [MIT License](LICENSE). Space Grotesk and IBM Plex Mono retain their [SIL Open Font License notices](web/fonts/). QNX tools, headers, libraries and images are not redistributed.
