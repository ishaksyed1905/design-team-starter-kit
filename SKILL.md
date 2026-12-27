---
name: setup-project
description: Set up the current project so several designers can share it. Adds screen owners, team rules, simple commands and checks straight away, then asks only for what it couldn't find.
argument-hint: the project folder (optional, the current folder if left out)
disable-model-invocation: true
allowed-tools: Bash(node ${CLAUDE_SKILL_DIR}/setup.mjs *), Bash(node ${CLAUDE_SKILL_DIR}/check.mjs *)
---

Set up a project for a team of designers: $ARGUMENTS

The person is a designer. Use plain words, not git or build terms. Running this command is their yes to setting up this folder, so don't ask first. Setting up only adds files: it never replaces a file that differs, saves to git, uploads or invites anyone.

The kit is in `${CLAUDE_SKILL_DIR}`, the folder this file is in. The project folder is the one they named, or the current folder.

If they asked you to install the kit and `~/.claude/skills/setup-project` already exists, update it with `git -C ~/.claude/skills/setup-project pull` instead of downloading it again. If that fails, use the copy that's there and say so.

## 1. Set it up

Run these two together:

- `node ${CLAUDE_SKILL_DIR}/setup.mjs "<folder>" --auto`
- `node ${CLAUDE_SKILL_DIR}/check.mjs "<folder>"`, which only reads

If setup stops, nothing was added:

- **`node` isn't found:** ask them to install the current version from [nodejs.org](https://nodejs.org), then try again.
- **"doesn't look like a project yet":** it's a new or empty folder. Go to "A new project" below.
- **"Choose the top folder":** the folder is inside a bigger project. Say which one, and ask whether to set that one up instead.
- **Anything else:** explain it simply, and don't work around it.

## 2. Say what happened

Keep it short:

- That the project is set up, and what was found: its name, the screens and how it's built.
- Anything under "Changed", "Kept yours" or "For you to do", in plain words.
- From the check, only a problem with Node or git, with the command that fixes it. GitHub and Cloudflare can wait until step 4, so don't mention them yet. The same goes for notes marked "Only for previews".

Send this and the questions from step 3 as one message.

## 3. Ask for what it couldn't find

Look at `workflow/kickoff.md` and `workflow/owners.md`. If the team is filled in and every screen has an owner, skip this. Otherwise ask, in one short message, only what is still blank:

1. Who is working on it, and who leads? Offer the names from the project's history, but let them decide: some may have left.
2. Who owns each screen? List the screens it found. GitHub names if they know them. If it found none, ask which screens there will be.
3. Is the project's name right? Ask only if it looks like a folder name rather than a real one.

Say they can skip any of it. Never guess an owner or invent a person. The project lead looks after the shared parts (colours, type, icons, basic components) unless they say otherwise.

Write the answers to a JSON file in a temporary folder outside the project, leaving out anything skipped. These are all the keys it accepts:

```json
{
  "people": "Lee (lead), Sam", "audience": "", "goal": "", "firstShow": "",
  "screens": [{ "name": "Home", "owner": "github-name", "files": "" }],
  "sharedOwner": "github-name", "reviews": "", "designFiles": "", "chat": ""
}
```

Run `node ${CLAUDE_SKILL_DIR}/setup.mjs "<folder>" --answers "<file>"`, then delete the answers file. It fills in blanks and never changes what the team wrote. To correct the name, change `name` in `workflow/config.json` and the titles in `workflow/`.

## 4. Offer what's next

Do this once they have answered or skipped the questions.

Link `workflow/kickoff.md` and `workflow/owners.md`. Then offer these one at a time, and do each only on a yes:

1. Save the setup in git. Include only the files the setup added or changed.
2. Upload it to a private repo, if it isn't online yet. If the check says they aren't signed in to GitHub, give them that command first. Ask which GitHub account. For real work, suggest a company one: a free personal account can't stop people uploading straight to the shared version of a private project.
3. Set up private preview links with Cloudflare, following `workflow/previews.md`, which covers signing in. Offer to make any change marked "Only for previews" then. The key for previews can edit every site in that account, so a company or spare one is safer.

They run sign-in commands themselves. Never ask for a password or key.

Never invite or message anyone, even if they gave you names. The project lead sends invitations themselves.

## A new project

Nothing exists yet, so ask first, in one short message:

1. What is the project called?
2. Who is working on it, and who leads?
3. Which screens will there be, and who does which?
4. What will it be built with? Plain HTML, Vite, Next.js, Expo, or not decided yet.

Then create it. Use the current folder if it's empty. Otherwise make a new folder inside it, named after the project. If they chose something to build with, use its own official command, and tell them it downloads files before you run it. If not, add one simple `index.html`. Run step 1 on the new folder, write their answers as in step 3, and finish with step 4.
