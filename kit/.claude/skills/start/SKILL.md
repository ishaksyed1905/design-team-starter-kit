---
name: start
description: Begin a new piece of design work on its own branch, starting from the latest shared version.
argument-hint: what you are working on, for example "home hero"
disable-model-invocation: true
---

Begin new work: $ARGUMENTS

The person is a designer. Use plain words ("your copy", "the shared version"), not git terms. Never discard anything: no `reset --hard`, `clean`, `checkout -- <file>`, `restore`, `stash` or force push.

## First, is the project set up?

Read `workflow/kickoff.md` and `workflow/owners.md`. If at least one screen has an owner, say nothing about this and go to "Begin". Other blanks can wait for the team.

Otherwise, say that a few things about the project haven't been filled in, and ask only for what is missing, before doing anything else:

- Who is it for, and what should they be able to do?
- Which screens are there, and who owns each one? (GitHub names)
- Who sets up the shared parts: colours, type, icons and basic components?

Ask in one short message. They can skip any of it, or say someone else will fill it in: then carry on. Never guess an answer. Keep the answers until step 5 is done, then write them into the two files, so they are saved with this work. Asking for a name here never means inviting anyone.

## Begin

1. Run `node workflow/scripts/flow.mjs reminder`. If it prints something, mention it in a few words. If they didn't say what they are working on, ask.
2. Run `git fetch --prune origin`. If there is no `origin/__MAIN__`, the project hasn't been uploaded for the first time yet: say that the project lead needs to do that, and stop. Then run `node workflow/scripts/flow.mjs owner "<what they said>"` and `node workflow/scripts/flow.mjs open`. If someone else owns the screen or has open work on it, say who and what, and suggest they talk first. Ask whether to go on. The owner check only matches names, so also read `workflow/owners.md` if the description uses other words. If the screen has no owner, offer to add them as the owner.
3. Run `git status --short`. If there is unsaved work, list it and ask which they want:
   - **Save it where it is first:** if they are on `__MAIN__`, offer only the next choice. Otherwise commit it to the current branch, then continue.
   - **Bring it along:** continue, and the unsaved work comes with them.
4. Get the name with `node workflow/scripts/flow.mjs branch "<what they said>"`. If it adds that a branch already exists, ask whether to continue that one (`git switch <that branch>`) or start fresh with the new name.
5. If they are on `__MAIN__` and `git log origin/__MAIN__..HEAD --oneline` lists saved work that was never uploaded, run `git switch -c <name>` so that work comes along, then `node workflow/scripts/flow.mjs tidy-main` so the same work isn't picked up again next time, then `git merge origin/__MAIN__` (handle clashes as `/finish` does). Otherwise run `git switch --no-track -c <name> origin/__MAIN__`. If git refuses because of unsaved work, stop. Nothing has been lost. Explain which files are in the way, then offer this: on `__MAIN__`, run `git switch -c <name>`, commit the work there, then `git merge origin/__MAIN__` (handle clashes as `/finish` does). On any other branch, save the work there first, then try again.
6. Say they are ready, and that `/share` will give them a link to show people.
