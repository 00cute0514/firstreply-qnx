# QNX 8.0 evidence and limits

A single pathname can name an executable's published service, appear in a startup barrier and label a channel in policy. Those mentions carry different meanings. FirstReply checks the chain before looking at latency. Its test case is a docking controller that needs one range value.

## Reproduce one decision

Run `node dist/cli.js check target --overlay cases/race --ready 180 --delay 20 --json` after the [host build](../README.md). Inspect these fields.

| Field | Why it matters |
| --- | --- |
| `server` and `client` | Both resolve to `/dev/range`. In [ranged.c](../target/ranged.c#L53), the pathname is argument four of `secpol_resmgr_attach()`. [dock.c](../target/dock.c#L24) passes the same constant to `open()`. |
| `producer` and `consumer` | [The script](../cases/race/dock.build#L2) starts `ranged` as `range_srv_t` with `&`. The next command launches `dock` as `dock_t`. |
| `gate` | Absent in this overlay. No matching internal wait lies between the launches. The proposed change is tied to line 3. |
| `route.channel` | [The attach rule](../cases/race/dock.secpol#L5) assigns `range_ch_t`. |
| `grant` | Absent. The client rule names `range_srv_t`, a different type. The proposed change is tied to line 6. |
| `issues` | The two findings have separate causes. Fixing one leaves the other in place. |
| `model` | Start the clock when the service launches. The client opens at 20 ms. The selected stat readiness is 180 ms. This is a counterexample, independent of measured time. |

Omit `--overlay cases/race` to use the corrected inputs. The script now includes a five-second wait, and the explicit grant matches `range_ch_t`. Set `--ready 6000` to expose the remaining timeout. With `--trace cases/bench.frlog` the checker separately evaluates a series of illustrative synchronous reads. See [the lab](../codelab/CODELAB.md) for the arithmetic.

## QNX reference map

These links describe QNX SDP 8.0. Each row ties an implementation decision to a specification or a documented example.

| QNX behavior | Where it enters FirstReply |
| --- | --- |
| [mkifs script and file attributes](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/m/mkifs.html) | [`boot()`](../src/parse.ts) follows source order across inline scripts, distinguishes image entries, and handles background execution and internal waits. Script lines are parsed by mkifs for procnto. Shell conditionals and redirection belong outside the script. |
| [Internal and external waiting](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/w/waitfor.html) | The internal command suspends interpretation for a successful `stat()` or the timeout. The default is five seconds, with tenths supported. The guest shell can use the utility's exit status. |
| [on](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/o/on.html) | The `-T` argument identifies the launch type used when joining the server and client to policy. |
| [Security policy language](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.security.system/topic/manual/secpol_language.html) | [`policy()`](../src/parse.ts) reads type declarations, exact paths and explicit connect rules. [`analyze()`](../src/engine.ts) resolves a channel's optional label, falling back to the process type. A channel labeled `default` has special connection semantics. Explicit references require its declaration. |
| [resmgr_attach()](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/r/resmgr_attach.html) and [secpol_resmgr_attach()](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.security.system/topic/secpol_resmgr_attach.html) | The ordinary call takes the path in argument three. The libsecpol wrapper adds a policy handle and can adjust mount-point ownership, permissions and ACLs. Channel labeling comes from the policy's attach rule. |
| [dispatch_create_channel()](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/d/dispatch_create_channel.html) and [QNX read handler example](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.resmgr/topic/read_write_Sample_IO_READ.html) | [`ranged.c`](../target/ranged.c) asks dispatch to create the channel. It registers a static handler table before allocating a context. `serve_read()` verifies the request, limits the reply to the bytes remaining at the open control block offset, and returns an IOV part count. The framework sends the reply. |
| [Abilities](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.security.system/topic/manual/abilities_reference.html) and [implementing a policy](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.security.system/topic/manual/using_security_policies.html) | A real integration must also handle channel creation, pathname registration and process launch privileges. The fragment does not cover these. Review the system policy, development traces and generated rules together. |
| [secpolcompile](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/s/secpolcompile.html) and [image policy options](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.security.system/topic/manual/mkqnximage_secpol.html) | [`qemu.sh`](../target/qemu.sh) requests a separate fragment compilation. It leaves the default image policy configuration in place for the manual service demo. |
| [SDP environment](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.prog/topic/devel_OS_version.html), [qcc variants](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/q/qcc.html) and [CMake QNX toolchains](https://cmake.org/cmake/help/latest/manual/cmake-toolchains.7.html#cross-compiling-for-qnx) | [`qnx.cmake`](../target/qnx.cmake) selects QNX, the qcc compiler target and the active target sysroot. |
| [mkqnximage](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/m/mkqnximage.html) and [shared library discovery](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.building/topic/buildfiles/autoso.html) | The helper builds an architecture-specific VM directory on Ubuntu and adds both ELF programs through an `ifs_files` snippet. `autoso=add` requests their missing shared libraries. |
| [System Profiler](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.ide.userguide/topic/sysprof_editor.html) | Use target-side tracing to investigate a late read. The FR1 intervals alone cannot distinguish dispatch time, runnable time, IPC or handler work. |

## Input contract

- **Files.** Use a small UTF-8 slice, one `.build`, one `.secpol`, and two `.c` files named after the executables. Use simple ASCII filenames and at most 1 MiB per input file. The host CLI reads the directory's immediate files. The browser accepts four files in one selection.
- **C.** Include one ordinary `_FTYPE_ANY` attachment and one `open()`, in separate files. Use a literal absolute path or one local string `#define`. The scanner skips comments and quoted decoys. Isolate the active code before importing. It rejects conditional directives, ambiguous endpoints and unresolved path expressions. It does not run a C preprocessor, resolve includes or infer whether control reaches a call.
- **Boot.** Use inline `[+script] name = {` blocks with the closing brace on its own line. Use one `on -T type executable [args]` per launch, explicit image entries and an optional trailing `&`. The modeled service stays alive. Internal `waitfor /path [seconds]` uses a positive value with at most one fractional digit. External waits, persistent `+external`, shell wrappers, environment substitution, service managers and multi-stage dependencies are outside the model. Unrelated commands can be skipped. Image matching uses basenames and assumes the launch search path resolves them.
- **Policy.** Supply a route extract containing `type` declarations, exact `allow_attach` entries and `allow client channel:channel connect` statements with semicolons. Attribute groups, wildcard paths, ability-based alternatives, macros and unrelated policy constructs require a separate system-level review. Do not infer a denial on a live system from a missing grant in an extract.
- **Patch.** Changes are proposals. A stale standalone process grant may be replaced in the selected slice. Review its other users first. A missing attach proposal uses the inherited type. Confirm that is the intended boundary. The tool cannot establish minimum privilege.

## Time and trace contract

The [model](../src/engine.ts) assumes a single launch pair, zero command overhead and a script that continues after a timeout. Release is zero without the matching wait. Otherwise it is the smaller of the wait limit and stat readiness. Add the client delay to obtain modeled open time. Equal times without a satisfied barrier have uncertain order. Polling intervals, jitter, priorities and scheduling interference are outside this calculation.

[FR1](../src/trace.ts) is FirstReply's plain-text probe format. It records elapsed call intervals rather than kernel events. Each row has five space-separated fields.

```text
FR1 <monotonic_microseconds> <event> <absolute_path> <value>
```

Start with `probe` and value 0. A successful open emits `opened` with value 0. End with `reply` and a positive byte count, or `failed` and an errno. The client also uses a failed record with zero for EOF. An open failure skips `opened`. Keep probes serial, paths identical and timestamps nondecreasing. Lines beginning with `#` are comments. The marker `# illustrative` labels synthetic examples. No timestamps in the shipped sample came from hardware.

```text
open time  = opened - probe
read time  = reply  - opened
total time = reply  - probe
late       = successful reply and total time > budget
```

Failures count separately. A run with no successful reply has no worst reply time. [The client](../target/dock.c) prints events after the synchronous call finishes. A blocked call needs a separate watchdog or target trace. [The tests](../test/) include incomplete logs, failed reads, a boundary exactly at the budget and a timeout despite successful static checks.
