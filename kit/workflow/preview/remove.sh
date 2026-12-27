#!/bin/sh
# Removes the previews of these pull requests: sh remove.sh 12 15
# One that is already gone is fine. A real failure is shown, and the rest are still removed.
failed=0
for number in "$@"; do
  if out=$(npx wrangler preview delete --name "pr-$number" --skip-confirmation 2>&1); then
    echo "pr-$number: removed"
  elif echo "$out" | grep -qiE 'not found|does not exist|code: 10025'; then
    echo "pr-$number: no preview"
  else
    echo "pr-$number: could not be removed"
    echo "$out"
    failed=1
  fi
done
exit $failed
