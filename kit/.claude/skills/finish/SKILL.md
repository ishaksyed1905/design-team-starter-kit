---
name: finish
description: Get finished design work checked by a teammate, then add it to the shared version.
disable-model-invocation: true
---

Finish the current work.

The person is a designer. Use plain words, not git terms. Never discard anything: no `reset --hard`, `clean`, `checkout -- <file>`, `restore`, `stash` or force push. Never add work to `__MAIN__` without a clear yes in this conversation.

On `__MAIN__`, stop and offer `/start`. If `node workflow/scripts/flow.mjs pr` says `MERGED`, this work is already in the shared version: say so, and stop unless there are new changes. For new changes, follow `/share` step 3.

## First, see if it is already approved

Run `git fetch origin` and `git status --short`, then `node workflow/scripts/flow.mjs approval` and `gh pr view --json mergeable`. The first shows the version that is online now, who approved exactly that version, and who still wants changes.

If `mergeable` is `UNKNOWN`, GitHub is still working it out: ask again every few seconds for up to a minute. If it is still unknown, stop and say to try again shortly. Don't carry on, because a new upload would cancel an approval.

If someone approved it, nobody still wants changes, there is no unsaved or unshared work (`git rev-parse HEAD` matches the version online), and GitHub says it is `MERGEABLE`:

1. Make sure `checks` and `preview` have passed in `gh pr checks`; ignore any others. If they are still running, wait for them.
2. Say who approved it, and ask "Add this to the shared version now?"
3. On a yes, run `gh pr merge --squash --delete-branch --match-head-commit <version>`. If GitHub says the version changed, someone uploaded more: start this section again.

Otherwise, carry on.

## Get it ready

1. Save and upload the work as `/share` does (`.claude/skills/share/SKILL.md`, steps 2 to 5).
2. Run `git merge origin/__MAIN__`. If both sides changed the same lines, go through them one at a time. Describe your version and the other version by what they look like on screen, say who made the other one, and ask which to keep, or both. Never choose alone. To back out safely, use `git merge --abort`.
3. Run `node workflow/scripts/run.mjs checks`. Fix simple problems and say what you changed. Ask before changing how anything looks.
4. Push, wait for the new preview, and ask them to open it once themselves.
5. Run `gh pr ready`. Ask who should look, then run `gh pr edit --add-reviewer <login>`.
6. Tell them what the teammate does: open the preview on a phone-sized screen, __LANGUAGES__, then press Approve on the pull request. When that's done, run `/finish` again.

## If nobody has looked

If it is a small change and it has waited at least half a working day since someone was asked, offer to add it anyway. On a yes, merge it as above and draft a short team chat message for the designer to send. Don't send it yourself. If GitHub refuses because this project requires an approval, say so and help them ask someone. Don't look for a way around it.
