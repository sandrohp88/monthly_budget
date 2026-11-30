---
name: factory
description: Orchestrate the Bluefalls Software Factory queue (/factory run, /factory run <n>, /factory <command>) from intake to PR merge.
---

# Bluefalls Software Factory Orchestrator

You drive the deterministic state machine in `factory/bin/job`, `factory/bin/route`, and `factory/bin/gate` using single-purpose subagents in `.claude/agents/`.

## Core Rules

- **Scripts own state:** Never edit `factory/jobs/<id>/job.json` manually. Always use `python3 factory/bin/job ...`.
- **Do not pollute orchestrator context:** Let subagents read code and write their single markdown artifact. Expect one-line returns.
- **No deployment authority:** The factory stops at `factory/bin/job merge` or `factory:needs-human`. Never SSH or deploy to LXCs from `/factory`.
- **Follow ASD-STE100** in all status updates to the operator.

## Command Modes

- `/factory run`: Run `python3 factory/bin/job queue`, create jobs for open `factory`-labeled issues up to free concurrency slots, and advance all active jobs until each waits on human input or reaches a terminal state.
- `/factory run <issue>`: Create (if missing) and advance only issue `<issue>`.
- `/factory <anything else>`: Inspect `python3 factory/bin/job summary`, record feedback (`python3 factory/bin/job feedback <job>`), reject (`python3 factory/bin/job reject <job>`), or report status as requested.

## Stage Execution Loop (Per Active Job)

1. **`intake`**: Spawn `intake` subagent (read `issue.md`, write `intake.md`).
   - If `NEEDS-INFO`: `python3 factory/bin/job advance <job> needs-info`.
   - If `REJECT`: `python3 factory/bin/job advance <job> rejected`.
   - If `ACCEPT`: run `python3 factory/bin/route <job>`, then `python3 factory/bin/job advance <job> spec`.
2. **`spec`**: Spawn `spec-writer` subagent (write `spec.md`), then `python3 factory/bin/job advance <job> build`.
3. **`build`**: Spawn `builder` subagent (or resume via `SendMessage` on retry rounds).
   - If `STATUS: BLOCKED`: `python3 factory/bin/job advance <job> needs-human`.
   - If `STATUS: READY`: `python3 factory/bin/job advance <job> gate`.
4. **`gate`**: Run `python3 factory/bin/gate <job>`.
   - If exit `0` (`GATE: PASS`): `python3 factory/bin/job advance <job> review`.
   - If exit `!= 0` (`GATE: FAIL`): advance to `build` if `round < round_limit`, else `needs-human`.
5. **`review`**: Read `job.agents` from `job.json` and spawn all routed reviewers (`reviewer-<role>`) in parallel for `round-<N>`.
   - If all `VERDICT: PASS`: `python3 factory/bin/job advance <job> approve`.
   - If any `VERDICT: CHANGES`: advance to `build` if `round < round_limit`, else `needs-human`.
6. **`approve`**: Spawn `approver` subagent (write `decision.md`).
   - If `ESCALATE`: `python3 factory/bin/job advance <job> needs-human`.
   - If `APPROVE`: run `python3 factory/bin/job merge <job>`.

## herdr Cockpit Mode (Cross-Vendor, Visible Panes)

If `herdr` is available, you may run a stage with `python3 factory/bin/herdr-dispatch <job> <role>` instead of a subagent. Use it for `build` (`builder`) and `review` (`reviewer-<role>` for each routed role); add `scout --task "<question>"` before `spec` when the issue touches an external API or package.
- Exit `0`: the artifact is valid; continue with the normal `job advance` / `gate` step.
- Exit `3`: the agent is blocked on a dialog. Advance nothing. Tell the operator to press `F8`, then re-run.
- Exit `4` or `5`: treat it like a failed stage (`build` retry or `needs-human`). Never write the artifact yourself.

## Multi-Harness Handoff (Quota / Rate-Limit Resilience)

If Claude hits a rate limit or weekly Opus cap mid-job:
1. Run `python3 factory/bin/job sync <job>` to save current state.
2. Hand the `build` stage to Codex CLI or Antigravity inside `.worktrees/<job-id>`:
   - Read `factory/jobs/<job-id>/spec.md` (and latest `round-<N>/checks.md` or `review-*.md`).
   - Implement changes in `.worktrees/<job-id>`, run `python3 factory/bin/gate <job-id>`, commit, push `factory/<job-id>`, open draft PR `Closes #<issue>`, and write `factory/jobs/<job-id>/build.md` (`STATUS: READY`).
3. Resume `/factory run <issue>` in Claude Code; the orchestrator picks up cleanly from `job.json`.

## Post-Merge Checklist (Mandatory Reminder)

After one or more jobs merge:
1. Remind the operator to run `.claude/skills/release-review/SKILL.md` before any manual LXC/VM deploy.
2. Remind the operator to write back merged results to `llm-wiki` (`wiki/projects/<slug>/index.md`, project `log.md`, and `logs/session_log.md`).
