#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
export FR_ARCH="${1:-x86_64}"
case "$FR_ARCH" in
  x86_64|aarch64le) ;;
  *) echo "Choose x86_64 or aarch64le" >&2; exit 2 ;;
esac
: "${QNX_HOST:?Source the SDP 8.0 environment first}"
: "${QNX_TARGET:?Source the SDP 8.0 environment first}"
case "$PWD" in *[[:space:]]*) echo "Use a workspace without whitespace" >&2; exit 2;; esac
for tool in qcc cmake mkqnximage secpolcompile; do
  command -v "$tool" >/dev/null
done
out="$PWD/out/$FR_ARCH"
cmake -S . -B "$out" -DCMAKE_TOOLCHAIN_FILE="$PWD/qnx.cmake"
cmake --build "$out"
secpolcompile -o "$out/fragment.bin" dock.secpol
mkdir -p "$out/vm"
cd "$out/vm"
mkqnximage --type=qemu --arch="$FR_ARCH"
mkdir -p local/snippets
printf '[perms=0555 autoso=add -optional] /proc/boot/ranged=%s/ranged\n[perms=0555 autoso=add -optional] /proc/boot/dock=%s/dock\n' "$out" "$out" > local/snippets/ifs_files.firstreply
mkqnximage --build --run
