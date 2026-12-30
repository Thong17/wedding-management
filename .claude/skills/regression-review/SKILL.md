---
name: regression-review
description: Review code changes in this repo (staged by default; or unstaged, a branch, a commit range) for anything that breaks or changes existing behaviour (crashes, old invitations playing differently, rollback breaking, tests weakened), run the checks, and report findings without changing code. Use when asked to review code, "make sure no crash", "not affect existing", or before a commit or release.
---

# Regression review

The goal is not general code quality: it is **existing behaviour still works exactly as before**, and nothing crashes.
Report what you find; **do not edit code** unless the user then asks for fixes.

## 1. Scope

- No argument: the staged changes, `git diff --cached`. Say so if nothing is staged, and offer the unstaged ones.
- An argument: `unstaged` → `git diff`; a branch → `git diff main...<branch>`; a range → `git diff <range>`.
- List the files first (`--stat`), then read the whole diff. For every changed function, prop, export or CSS rule,
  read the code around it and **grep its callers**: a change is reviewed where it is used, not only where it is.

## 2. What to check

**Existing behaviour**
- New settings default to off / today's behaviour, in both `backend/invites/config.py` (SCHEMA) and
  `frontend/src/invite/config.ts` (type, `defaultConfig()`, `withDefaults()`): saved and published invitations must
  play exactly as before.
- New code paths are behind those settings; the unchanged path is really unchanged (compare old and new branch by
  branch, not just the new one).
- Rollback: an older release must still work with data the new one saved (it drops unknown config keys; a stored
  value it doesn't accept, such as a new `animation.style`, breaks saving). Flag any migration.
- Components used in several places behave right in each: `InvitationView` is mounted by `PublicInviteView` (guests),
  `InviteDesigner` and `OpeningEditorView` (previews). Something done at mount runs in all three.

**Crashes and leaks**
- Null / undefined / empty: optional config, an intro with no frames, no cover, no opening, a count of 0 or NaN.
- Promises that can never settle (a loading screen that waits forever); timers and `requestAnimationFrame` loops
  cancelled on unmount; `addEventListener` matched by `removeEventListener` (same function, same capture flag).
- Module-level shared state (e.g. `frameWindow.ts`'s `DONE` / `BLOBS` / `PLAYERS`): one player's change affecting another,
  or tests leaking into each other.
- Races: a callback arriving after dispose / unmount, or after the phase moved on.

**Phones (where it is used)**
- iPhone Safari: sound only starts in a tap (`touchend` / `click`), never from a scroll, a swipe or page load; `100vh`
  reaches behind Safari's toolbar (`100dvh`); a `backdrop-filter` over an animating canvas may stop updating.
- These can't be verified here (the test browser is Chromium, which allows sound without a tap). Say a finding is
  **unverified on device** and how the user can check it, and never present a guess about device behaviour as a fix.

**Tests**
- Existing tests must pass **unchanged**: flag any existing assertion that was edited or deleted, not just added ones.
- New behaviour has a test, and the test would fail without the change.

## 3. Run the checks

From `frontend/`:
- `npm run typecheck`
- `npx vitest run`

If anything under `backend/` changed, from `backend/`: `.venv/Scripts/python.exe manage.py test <changed apps>`
(e.g. `invites`). `test_an_animated_layer_is_kept_as_its_frames` is known to be flaky: rerun it alone before
reporting it.

A browser check (Playwright) is optional for UI changes: ask first, and use your own servers on other ports with
a copy of the data. **Never stop the user's dev servers** (8000, 5173) or any process you didn't start, and never
write to the real `backend/db.sqlite3`.

## 4. Report

- Start with the verdict in one line: safe to commit, or not, and why.
- Findings, most serious first, each with `file:line`, what breaks, and a concrete scenario (inputs → wrong result).
  Mark each as **verified** (reproduced, or certain from the code) or **suspected**.
- Then what is fine: the risky spots you checked and why they hold (briefly).
- The checks run and their results (counts), and anything not checked (device-only behaviour).
- Offer to fix; don't fix unasked.
