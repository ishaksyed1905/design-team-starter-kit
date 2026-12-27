# How we work together on __NAME__

Every change gets its own space and a private link, so someone else can see it before it joins the shared version.

| Step | In Claude Code | What happens |
|---|---|---|
| Begin | `/start home hero` | You get the latest version in a space of your own, and a warning if the screen is someone else's |
| Show | `/share` | Your work is saved and uploaded, and you get a link |
| Finish | `/finish` | It's checked, and a teammate is asked to look. Run it again once they approve |

## Team rules

- Every screen has one owner, listed in [owners.md](owners.md).
- Nobody uploads straight to `__MAIN__`, the shared version.
- One branch covers one screen or one idea, and lasts about two days at most.
- Share early. A draft is fine.
- One teammate opens the preview on a phone-sized screen, __LANGUAGES__. This is a look, not a code review.
- If nobody has looked within half a working day, the author may merge a small change and say so in the team chat.

## First time

1. Install the GitHub tool from [cli.github.com](https://cli.github.com), then run `gh auth login`.
2. Download the project with `git clone`, then open its folder.
3. __REMINDER__
4. Ask the project lead for the preview password. Never put it in the project or on a pull request.

## Good to know

- Each new preview asks for the password once.
- Leave feedback on the pull request.
- A preview disappears when its pull request is merged or closed, or within a day if it had clashing changes.

## Without Claude Code

1. **Begin:** `git fetch`, then `git switch --no-track -c yourname/home-hero origin/__MAIN__`
2. **Show:** commit your files, run `git push -u origin HEAD`, then open a draft pull request on GitHub. The link appears there as a comment.
3. **Finish:** press "Ready for review" and choose a teammate. Once they approve, press "Squash and merge".

## Stuck?

Stop and ask before trying to undo anything. Work you've shared is safe online, and `/finish` never picks between two people's versions without asking.
