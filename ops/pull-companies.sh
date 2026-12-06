#!/bin/sh
# Takes board/companies.json from GitHub's main once a pull request that changes it merges,
# adds the new companies to Elmo and rebuilds the board. Elmo judges every stored answer
# again for each company added, so a new company shows results from the whole window.
# Code is never taken here: deploy it by hand with `git pull --ff-only`.
set -eu
cd "$(dirname "$0")/.."
git fetch -q origin main
git diff --quiet origin/main -- board/companies.json && exit 0
new=$(mktemp)
trap 'rm -f "$new"' EXIT
git show origin/main:board/companies.json > "$new"
python3 board/check_companies.py "$new"
if [ "$(git diff --name-only HEAD origin/main)" = "board/companies.json" ] && git merge-base --is-ancestor HEAD origin/main; then
  git merge -q --ff-only origin/main
else
  git checkout origin/main -- board/companies.json
fi
python3 board/sync_companies.py
python3 board/export.py
