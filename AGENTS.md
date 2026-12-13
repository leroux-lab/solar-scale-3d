# solar-scale-3d — AI contributor guide

## LeRoux Lab shared workflow

GitHub [leroux-lab/solar-scale-3d](https://github.com/leroux-lab/solar-scale-3d) is the single source of truth. Use `main` for accepted code. A pushed feature branch records work in progress. Verify the deployed revision separately.

### Start or resume
1. Check `git remote get-url origin`, `git status --short --branch` and `git fetch origin`. If using GitHub directly, inspect the latest remote commits and PRs. Confirm the repository before editing.
2. Read PROJECT_NOTEBOOK.md, HANDOFF.md, the relevant issues, pull requests and project rules. Preserve project-specific checks. If documents disagree with current code, flag the difference.
3. Preserve local edits and unpushed commits. On clean main, use `git pull --ff-only origin main`. If divergent, inspect both histories before integrating. Never discard work or force-push to synchronize.
4. Resume the agreed feature branch or branch from current origin/main for substantial changes. Coordinate one writer per branch. A second assistant can review the diff.

### Verify and hand off
- Keep credentials and private data out of code, tests and notes. Review the staged diff for unrelated changes.
- Run `npm run build` and check the default Sun-outward lineup, labels at different zoom levels and offline reload.
- Update HANDOFF.md for the next session and PROJECT_NOTEBOOK.md when decisions, releases or architecture change. Push authorized changes, report branch, commit, PR, checks and deployment separately. Explicitly flag anything left only on the local machine.
- Merge and publish only within the approved scope. Check automatic deployment triggers first.

### Reusable prompt for Antigravity or GPT Astra

> Resume leroux-lab/solar-scale-3d. Read AGENTS.md, PROJECT_NOTEBOOK.md and HANDOFF.md. Check origin, local changes, remote branches and open PRs. Fetch and fast-forward only a clean, matching branch. Preserve unpublished work. Summarize the current revision, any conflicts and the next task before editing. At handoff report tests, branch, pushed commit and deployment status.
