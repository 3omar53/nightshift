#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
mkdir -p public/wasm
"${ZIG:-zig}" c++ --target=wasm32-freestanding -std=c++17 -O3 -nostdlib \
  -fno-exceptions -fno-rtti -Wl,--no-entry -Wl,--strip-all engine/racer.cpp -o public/wasm/racer.wasm
