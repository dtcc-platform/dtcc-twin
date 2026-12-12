#!/usr/bin/env sh
# Fetches the Python packages the agent's code sandbox can be given into the sandbox-packages folder of
# PACKAGE_STORAGE_DIR, one directory per library. The sandbox is Linux on ARM64 with Python 3.12 and has no
# internet, so the backend writes these files into a session and installs from them. Needs pip and a network
# connection. Run from apps/backend, with PACKAGE_STORAGE_DIR set as the backend has it.
set -eu

dir="${PACKAGE_STORAGE_DIR:-.data/packages}/sandbox-packages"

mkdir -p "$dir/pyproj"
python3 -m pip download "pyproj==3.8.0" \
  --dest "$dir/pyproj" \
  --only-binary=:all: \
  --platform manylinux_2_28_aarch64 \
  --python-version 312 \
  --implementation cp

ls -l "$dir/pyproj"
