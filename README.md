# Starter kit for team design projects

Sets a project up for several designers: screen owners, shared Claude instructions, `/start`, `/share` and `/finish`, private preview links and automatic checks. It works with Expo, Vite, Next.js and plain HTML.

## Set up a project

You need a Mac, [Claude Code](https://claude.com/claude-code), git and a current version of [Node](https://nodejs.org).

Open your project's folder in Claude Code and paste this:

```text
Set up this project with https://github.com/ishaksyed1905/design-team-starter-kit. Install it in ~/.claude/skills/setup-project, then follow its SKILL.md.
```

After that first time, type `/setup-project` in any other project.

It sets the project up straight away:

1. Works out how the project is built and which screens it has.
2. Adds the team files, the commands and the checks.
3. Checks that git, GitHub and Cloudflare are ready on your computer.
4. Asks only for what it couldn't find, such as who owns each screen.

In an empty folder there is nothing to find, so it asks about the project first, then creates it.

It never replaces a file that differs from the kit, saves to git, uploads or invites anyone unless you say yes. Two files you may already have get a small addition: `CLAUDE.md` and `package.json`.

## Install or update it yourself

```bash
git clone https://github.com/ishaksyed1905/design-team-starter-kit.git ~/.claude/skills/setup-project
```

```bash
git -C ~/.claude/skills/setup-project pull
```

## Add it by hand

The project must already be a git project. For a new one, run `git init` in its folder first.

```bash
node ~/.claude/skills/setup-project/setup.mjs ~/path/to/project
```

It asks a few questions, then lists what it added. It never replaces a file without asking, and it doesn't save to git or upload anything. Add `--yes` to accept its suggestions: files that differ from the kit are then left as they are.

Then:

1. **Upload it.** For a new project, commit everything, create an empty private repo in the company GitHub account and run `git push -u origin main`. The reminder lets this first upload through. For a project that's already online, put the new files on a branch and open a pull request.
2. **Kick off.** Fill in `workflow/kickoff.md` and `workflow/owners.md` with the team.
3. **Set up private links** once, following `workflow/previews.md`.
4. **Share** `workflow/guide.md` with everyone.

## Change something later

- **How the project builds or what it checks:** edit `workflow/config.json`. If you change anything other than `install`, `build`, `output` or `checks`, run the setup again to update the other files.
- **The kit itself:** edit the files in `kit/`, then run the setup again in each project. It asks before replacing anything.

## Limits

- Previews show the web version of an app, up to 25 MB per file.
- Next.js projects can only be previewed if they can be exported as plain files.
- If a project already has its own git hooks, such as Git LFS for large files, the reminder stays off so those keep working.
- The setup and reminder were tested on a Mac, not on Windows.
- Screens are found in Next.js, Expo Router and plain HTML projects, and in folders called `screens`, `pages` or `views`. Otherwise it asks.
- This is an early version. The private preview links haven't worked in a live test yet, and `/start`, `/share` and `/finish` haven't been used by a team on real work.

## Test the kit

Needs Node 24 and Ruby, which Macs have built in.

```bash
node --test ~/.claude/skills/setup-project/tests/*.test.mjs
```
