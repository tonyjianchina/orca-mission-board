#!/bin/bash
# Check exactly what is shipped, outside the checkout and QA search path.
set -euo pipefail
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
git archive HEAD | tar -x -C "$tmp"
cd "$tmp"
unset NODE_PATH NODE_OPTIONS
test ! -e .orca/qa
test ! -e node_modules
node -e 'const a=require("./rail/vendor/analyzer.cjs");require("node:assert/strict").equal(typeof a.discover,"function")'
node rail/verify_navigation.cjs
python3 -IB rail/restore.py audit
python3 -B -m unittest discover -s rail -p 'test_restore.py' -k test_renamed_graph -v
