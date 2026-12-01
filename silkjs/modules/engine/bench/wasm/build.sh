#!/bin/sh
# Builds silkjs as a 32-bit WebAssembly module that runs as a WASI Preview 1 command.
#   build.sh [OUT.wasm]        (default build/silkjs.wasm)
# Needs the pinned Silk toolchain on PATH and Clang 22 with its wasm-ld at $SILK_CLANG.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
out=${1:-$here/build/silkjs.wasm}
case "$out" in /*) ;; *) out=$PWD/$out ;; esac
clang=${SILK_CLANG:-clang}
linker=$(dirname "$(command -v "$clang")")/wasm-ld
work=$here/build
mkdir -p "$work" "$(dirname "$out")"
cd "$here"

# Resolve the engine through silk.toml and keep the runtime's main wrapper in the object.
silk task object --target wasm32-unknown-unknown --release --debug false --out "$work"
"$clang" --target=wasm32-unknown-unknown -O2 -ffreestanding -fno-builtin -c host.c -o "$work/host.o"
# An 8 MiB shadow stack matches the QuickJS build this is compared with.
"$linker" "$work/silkjs-wasm.o" "$work/host.o" -o "$out" --no-entry --export=_start \
  -z stack-size=8388608 --strip-debug
