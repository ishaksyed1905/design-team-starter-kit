---
name: share
description: Save the current design work, upload it, and get a private preview link to show people.
disable-model-invocation: true
---

Share the current work as a preview.

The person is a designer. Use plain words, not git terms. Never discard anything: no `reset --hard`, `clean`, `checkout -- <file>`, `restore`, `stash` or force push.

1. Run `git branch --show-current`. On `__MAIN__`, stop: explain that `__MAIN__` is shared and offer `/start`, which can bring unsaved work along.
2. Run `git status --short`. Show the changed files in a short list. Ask about any that look unrelated to this work, very large, or private (passwords, keys, client documents). Add files by name, not with `git add -A`.
3. Run `node workflow/scripts/flow.mjs pr`. If it says `MERGED`, this branch's work is already in the shared version, so new changes need a new branch. Explain that. Commit any unsaved changes here first, without uploading, and run `git fetch origin`. Get a name as `/start` does, then run `node workflow/scripts/flow.mjs move-on <name>`. Never merge or upload the old branch instead: that can quietly bring back things teammates have since changed. If it reports the same lines, handle clashes as `/finish` does, then `git add` those files and run `git -c core.editor=true rebase --continue`. To back out, run `git rebase --abort` and `git switch <old branch>`.
4. Commit with a short message that says what changed on the screen, then run `git push -u origin HEAD`. If the push is refused because the online copy is newer, run `git pull --no-rebase origin <this branch>` and handle clashes as `/finish` does. If there is nothing new to save, continue.
5. If `node workflow/scripts/flow.mjs pr` doesn't say `OPEN`, run `gh pr create --draft --base __MAIN__` with a title in plain words and a body that says what to look at.
6. Run `node workflow/scripts/flow.mjs overlaps`. If it names someone, say who and what, and suggest a quick chat.
7. Wait for the preview with `gh pr checks --watch`. Only `checks` and `preview` matter; ignore any others. Right after a push they may not be listed yet, so try again for up to a minute. Then read the link from the comment that starts with `Preview: `.
   - If they never appear, run `gh pr view --json mergeable`. `CONFLICTING` means someone changed the same lines, and GitHub makes no preview until that's settled. Offer to bring in the shared version now, as `/finish` does, then push again.
   - If `preview` passed but there is no such comment, previews aren't set up. Point the project lead to `workflow/previews.md`, and give the pull request link instead.
   - If `preview` failed, read its log with `gh run view --log-failed` and explain the problem simply. Don't give out the old link as if it were new.
   - If only `checks` failed, still give the link, and say what needs fixing before `/finish`.
8. Give them the link, and say that people need the preview password. Never write the password anywhere.
