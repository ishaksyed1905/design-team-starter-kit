---
name: setup-project
description: Set up a project for several designers. Asks about the project first, then adds the team rules, screen owners, commands and checks.
argument-hint: the project folder (optional)
disable-model-invocation: true
---

Set up a project for a team of designers: $ARGUMENTS

The person is a designer. Use plain words, not git or build terms. **Ask first. Create or change nothing until they have seen the summary and said yes.**

The kit is in `~/research/starter-kit`. If it isn't there, say so and stop.

## 1. Ask

Ask these in one short message. Leave out anything they already told you.

1. What is the project called?
2. Is it new, or does it already have a folder? Where?
3. Who is working on it? Names, plus GitHub names if they have them, and who leads it.
4. Which screens will there be, and who does which?
5. What will it be built with? Plain HTML, Vite, Next.js, Expo, or not decided yet. Leave this out if the folder already shows it.

Any question can be skipped, and a skipped one stays blank. Never guess an answer or invent a person. The project lead looks after the shared parts (colours, type, icons, basic components) unless they say otherwise. Ask who it's for, the languages, design files and team chat only if they want to fill in the whole kickoff page now.

## 2. Check git, GitHub and Cloudflare

Run `node ~/research/starter-kit/check.mjs`, adding the folder if it exists. It only reads. Show the result as a short list: what is ready, and what needs fixing with the one command that fixes it. They run sign-in commands themselves. Never ask for a password or key in the chat.

Then ask about the accounts, naming the ones it found:
- **GitHub:** which account should the project go in? Suggest a company account for real work. If there is only a personal one, say that a free personal account can't stop people uploading straight to the shared version.
- **Cloudflare:** do they want private preview links, and in which account? Say that the key for previews can edit every site in that account, so a company or spare account is safer. "Not now" is fine: everything else works without it.

A missing account never stops the setup. The team files can be added now and the account connected later.

If the folder exists, also run `node ~/research/starter-kit/setup.mjs "<folder>" --detect`, which changes nothing.
- If `alreadySetUp` is true, say so, and ask only about what is still blank in `workflow/kickoff.md` and `workflow/owners.md`.
- If it has unsaved work (`git status --short`), say that the setup files will sit beside it.
- If the folder is inside a bigger git project, ask which folder is the right one.

Don't ask about build commands or branch names. The setup works those out. Ask only if one of its `notes` needs a decision, and explain it in plain words.

## 3. Show the summary

Show a short summary: the project, its folder, the people, the screens with their owners, the GitHub and Cloudflare choices, and what is still blank. Then say what will happen:
- which folder will be created, if it's new
- that the team files will be added
- if `CLAUDE.md` or `package.json` already exists, that it gets a small addition
- that nothing goes online and nobody is invited

Ask "Shall I set it up?" and wait for a yes.

## 4. Set it up

1. For a new project, create the folder and run `git init -b main` in it. Stop if the folder already has files they didn't mention. If they chose something to build with, create that starter app in it with its own official command, and tell them it downloads files before you run it.
2. Write the answers to a JSON file in a temporary folder outside the project. Leave out anything they skipped. These are all the keys it accepts:

   ```json
   {
     "name": "", "people": "Lee (lead), Sam", "languages": ["English"], "audience": "", "goal": "", "firstShow": "",
     "screens": [{ "name": "Home", "owner": "github-name", "files": "" }],
     "sharedOwner": "github-name", "reviews": "", "designFiles": "", "chat": ""
   }
   ```

3. Run `node ~/research/starter-kit/setup.mjs "<folder>" --answers "<file>"`, then delete the answers file. It never replaces a file that differs or anything the team already wrote.
4. If it lists files it kept, or anything under "For you to do", explain each one simply and ask what they want.

## 5. Finish

Say what was added and which answers are still blank, and link `workflow/kickoff.md` and `workflow/owners.md`. Then offer the next steps, one at a time, and do each only on a yes:
1. Save it in git.
2. Upload it to a private repo. Use the GitHub account they chose.
3. Set up preview links in the Cloudflare account they chose, following `workflow/previews.md`. Skip this if they said not now.

Never invite or message anyone, even if they gave you names. The names only go in the owners list. The project lead sends invitations themselves.
