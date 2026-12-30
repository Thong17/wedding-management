---
name: ship-release
description: Ship a release of this app - check it, commit the work, cut release/X.Y.Z with the version bump, merge it into main, push the branches, then build and push the Docker images to Docker Hub. Use when asked to "release", "commit and release", "merge to main", "build docker and push", or "ship X.Y.Z".
---

# Ship a release

Invoking this skill is the user's go-ahead for this one release: committing, merging into `main`, pushing to
`origin` and pushing images to Docker Hub. It covers this release only, not later ones.
Stop and ask whenever something below says **stop**. Never force-push, never skip hooks, never rewrite pushed history.

## Arguments

- A version (`1.4.7`): release that version.
- `patch` / `minor` / `major`, or nothing: bump from the version in `main`'s root `package.json`
  (`git show main:package.json`; default `patch`). A feature branch may still carry an older version, if it started
  before the last release was bumped.
  New user-facing features usually mean `minor`, so mention it if the work looks like one. Don't decide it alone.

## 1. Look before touching anything

- `git status`, `git branch --show-current`, `git log --oneline -5`, `git diff --stat`, `git diff --cached --stat`.
- `git fetch origin`, then compare `main` with `origin/main` (`git rev-parse main origin/main`). If `origin/main` has
  commits that local `main` lacks, **stop**. Suggest `git checkout main && git pull --no-rebase origin main`, but don't
  run it without a yes.
- Other Claude sessions may edit this repo at the same time. Commit only files that belong to this work, and
  look at every untracked file before adding it.
- **Never commit**:
  - `.env` or secrets;
  - `*.sqlite3`, including database backups (`backend/.gitignore` ignores them; keep it that way);
  - media, scratch files, `samples/`, `backups/`.
- **Stop** if the work is on `main` or a `release/*` branch: it belongs on a `feature/*` branch. Offer to create one.
- **Stop** and show the list if any changed or untracked file isn't clearly part of this work.
- Look for migrations: `git status --short backend/*/migrations`. If there are any:
  - name them in the report;
  - the server runs `migrate` when it starts (`docker-entrypoint.sh`), so remind the user to back up the
    production database before deploying.

## 2. Checks (all must pass)

From `frontend/`:
- `npm run typecheck`
- `npx vitest run`

From `backend/`:
- `.venv/Scripts/python.exe manage.py test`
- `test_an_animated_layer_is_kept_as_its_frames` is known to be flaky: rerun it alone before treating it as a failure.

**Stop** on any real failure: show the output and don't commit. If no regression review ran in this
conversation for these changes, offer to run the `regression-review` skill first. Don't run it unasked.

## 3. Commit the work on its feature branch

- Stage the files by name (`git add <paths>`), never `git add -A` or `git add .`.
- Message style (see `git log`):
  - a single paragraph saying what changes for the people using it, prefixed with the area (`E-Invite: ...`,
    `Opening animations: ...`);
  - say what an existing invitation does (unchanged / keeps its look), and say "no migrations" or name the migration.
- End with the attribution line from the system reminder (`Co-Authored-By: ...`).
- Pass the message with a heredoc so quotes and apostrophes survive.

## 4. Cut the release branch and bump the version

Cut the release branch from `main`, never from the feature branch. A feature branch that started before the last
release's version bump still carries the older version. Bumping it there would clash with `main`'s version in
the merge (both change the same lines).

- **Stop** if `release/X.Y.Z` exists already, locally or on `origin` (`git ls-remote --heads origin release/X.Y.Z`).
- `git checkout -b release/X.Y.Z main`.
- `git merge --no-ff <feature branch> -m "Merge <feature branch>: <one-line summary>"`.
  - On a conflict: `git merge --abort`, go back to the feature branch, and **stop**. Report the conflicting files;
    don't resolve them by guessing.
  - If the merge brought in anything beyond the version files (the feature branch was missing commits of `main`
    other than a version bump), run the checks of step 2 again on the release branch.
- Bump the version in exactly these places, and nowhere else:
  - `package.json` (`"version"`);
  - `frontend/package.json` (`"version"`);
  - `frontend/package-lock.json`: the root `"version"` (line 3) and `packages[""].version` (line 9). Other
    packages' versions in that file are not ours.
- `git diff` should show 3 files, 4 lines. Commit them as `Release X.Y.Z`, with the attribution line.

## 5. Merge into main

- `git checkout main`, then `git merge --no-ff release/X.Y.Z -m "Merge release/X.Y.Z: <one-line summary>"`.
- The release branch started from `main`, so this merge has no conflicts. If it does, `main` moved during the
  release: `git merge --abort` and **stop**.
- `git diff --stat release/X.Y.Z main` should print nothing: `main` now has exactly the release's files.

## 6. Push

- `git push -u origin <feature branch>`, `git push -u origin release/X.Y.Z`, `git push origin main`.
- If `main` is rejected (origin/main has commits that local main lacks):
  - **stop** and report it;
  - suggest `git pull --no-rebase origin main` then pushing again, but don't run it without a yes;
  - never use `--force`.
- Push no tags unless asked.

## 7. Docker images

From the repo root, with `release/X.Y.Z` (or `main` at the merge) checked out so the version and commit are right:

1. `wsl docker run --privileged --rm tonistiigi/binfmt --install amd64` (amd64 emulation; needed again after WSL restarts).
2. `wsl sh deploy/docker-release.sh release`, in the background with a long timeout (it takes many minutes).

- It builds `thonggee/wedding-api` and `thonggee/wedding-web` for linux/amd64, then pushes `:latest`,
  `:X.Y.Z` (from `package.json`) and `:<short sha>`. That's why the version is bumped before building.
- Older version tags are never overwritten or deleted. **Stop** if `:X.Y.Z` already exists on Docker Hub
  (`wsl docker manifest inspect thonggee/wedding-api:X.Y.Z` succeeds).
- If the push says it isn't authorised: ask the user to run `wsl docker login`. Never ask for or handle the password.
- Take the pushed digests (`sha256:...`) from the push output.

## 8. Report

- The version, the commits (short sha and one line each), and the branches pushed.
- Docker: the tags pushed and the digests for wedding-api and wedding-web.
- Migrations, if any, and the reminder to back up the production database before deploying.
- Anything skipped or stopped, and why.
- Go back to the feature branch the user was on, unless they asked for another.
