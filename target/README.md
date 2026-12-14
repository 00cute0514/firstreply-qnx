# FirstReply on QNX OS 8.0

This optional exercise produces an FR1 log from a QNX resource manager. It requires a licensed QNX SDP 8.0 installation. The documented steps still need a run on an equipped host. The [host exercise](../codelab/CODELAB.md) works without the SDP.

## Before you start

Use a supported Ubuntu development host with Bash, CMake 3.22 or later, make or Ninja, QEMU for the selected CPU, the QNX SDP 8.0 compilers and target libraries including libsecpol, the QNX virtual image packages, and an active license for the tools. Check [QNX environment setup](https://www.qnx.com/developers/docs/qnxeverywhere/com.qnx.doc.qpg/topic/porting_QNX_env.html) and the [mkqnximage host matrix](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/m/mkqnximage.html). Use a new workspace without spaces, with an isolated development network. Keep the disposable image off public networks. No QNX binaries or activation files come with this repository.

From the repository root, prepare the host analyzer and check the toolchain. Substitute the real installation directory if necessary.

```sh
npm ci
npm run build
source ~/qnx800/qnxsdp-env.sh
printf '%s\n' "$QNX_HOST" "$QNX_TARGET"
command -v qcc cmake mkqnximage secpolcompile
qcc -V
mkqnximage --help=brief
```

Confirm that both paths point to the intended 8.0 installation and the desired compiler variant is available. The image helper uses the same architecture string for qcc and the image builder.

| Guest | Command and compiler variant |
| --- | --- |
| QEMU x86_64 | `bash target/qemu.sh x86_64` uses `qcc -Vgcc_ntox86_64` |
| QEMU AArch64 little-endian | `bash target/qemu.sh aarch64le` uses `qcc -Vgcc_ntoaarch64le` |

## Build and start one VM

```sh
bash target/qemu.sh x86_64
```

The [helper](qemu.sh) configures [CMake](CMakeLists.txt) with [qnx.cmake](qnx.cmake), builds `ranged` and `dock`, and invokes `secpolcompile -o …/fragment.bin dock.secpol` to check the policy fragment on its own. It calls `mkqnximage --type=qemu --arch=x86_64` to prepare the base image. It adds a `local/snippets/ifs_files.firstreply` file in the VM directory, using `autoso=add` for ELF dependencies. It then runs `mkqnximage --build --run`. Each architecture lives under its own `target/out/<arch>/vm` directory. Stop an existing VM before rebuilding it.

To build only the programs and check the policy, run the following from the root in a prepared shell. You can use this path to diagnose a missing package without starting a VM.

```sh
export FR_ARCH=x86_64
out="$PWD/target/out/$FR_ARCH"
cmake -S target -B "$out" -DCMAKE_TOOLCHAIN_FILE="$PWD/target/qnx.cmake"
cmake --build "$out" --verbose
secpolcompile -o "$out/fragment.bin" target/dock.secpol
```

### What is actually in the image

The two executables run **manually** under the base image's default policy configuration. The helper uses an IFS file snippet only. It never installs `fragment.bin`, starts a second server automatically or replaces a board's startup sequence. Without a security policy file, QNX documents that [secpol_resmgr_attach()](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.security.system/topic/secpol_resmgr_attach.html) behaves like `resmgr_attach()`. This lets the guest exercise dispatch, ordinary file I/O and timing independently of the policy lesson.

[`dock.build`](dock.build) and [`dock.secpol`](dock.secpol) are **integration fragments** for a typed system. The buildfile has no bootstrap, kernel or complete library list. It assumes `on` is available, the two executables are on the image search path and a complete system policy is already active. The policy fragment describes only this route. It omits system services, process launch privileges, public channel creation and other abilities. Do not install it as a whole-system policy. See the [QNX integration notes](../docs/evidence.md).

## Run inside the guest

Use the VM console as root for this disposable experiment. For guest access over a private network, `mkqnximage --getip` runs on the **host**, in the image directory. Use your authorized credentials.

```sh
ls -l /proc/boot/ranged /proc/boot/dock
/proc/boot/ranged &
service_pid=$!
if waitfor /dev/range 5.0
then
    /proc/boot/dock > /tmp/run.frlog
    cat /tmp/run.frlog
else
    echo "The device did not become ready"
fi
```

The guest shell uses the external [waitfor utility](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/w/waitfor.html). Its exit status gates the probe. The internal `mkifs` command in the static exercise has different syntax. The shell conditional belongs in the interactive guest, outside the inline startup block.

A successful run should print `range_mm=420` on standard error. The fixed reading includes a newline, for 13 bytes. Standard output goes to the file. Expect a `probe`, an `opened` and a `reply` for the same device. Your timestamps will vary. If a call fails, keep the `failed` record and inspect its errno. EOF after open uses value zero.

To collect three more probes on the **same boot**, run serially after the first success.

```sh
for attempt in 1 2 3
do
    /proc/boot/dock >> /tmp/run.frlog || break
done
cat /tmp/run.frlog
```

## Bring the result back

On the host, from the repository root, set `arch` to the selected architecture. If SSH file transfer for root is disabled, use an authorized guest account with read access, or copy only the FR1 lines from the console into a UTF-8 file.

```sh
arch=x86_64
guest=$(cd "target/out/$arch/vm" && mkqnximage --getip)
scp "root@$guest:/tmp/run.frlog" run.frlog
node dist/cli.js check target --trace run.frlog --budget 2000
```

The report joins the actual log to the static path. The manual guest run does not exercise the typed startup fragment. For the UI, import the four target files first, then load `run.frlog` under **First read**. Use the guest's monotonic clock for differences within a probe. Never combine traces from different boots.

| Symptom | First check |
| --- | --- |
| A compiler variant or header is missing | Check the active SDP environment and the selected CPU package. A native Linux compiler cannot build the QNX resource manager. |
| The image lacks an executable or library | Inspect `vm/output/build` and `local/snippets/ifs_files.firstreply`. Verify the target library search path and the QNX libsecpol runtime package. Rebuild from a stopped image. |
| The path never appears | Read the server's error on the console. Check for an existing server, failed attach and the effective abilities before changing any policy. |
| The probe fails or exceeds budget | Keep the failure. Inspect the open and read portions independently. A VM result cannot establish a physical robot's deadline. |
| An apparently incomplete file | Copy only FR1 stdout. A pending synchronous call may have no record yet. The client writes after the call returns and has no watchdog. |

Finally, in the same guest shell, stop the server you started with `kill "$service_pid"`. Once you have copied the data, stop the VM from the host.

```sh
(cd "target/out/$arch/vm" && mkqnximage --stop)
```

Keep QNX images, logs and generated binaries private. The repository excludes `target/out/`.
