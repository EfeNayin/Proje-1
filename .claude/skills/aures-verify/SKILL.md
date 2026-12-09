---
name: aures-verify
description: Verify an Aures change against its task and exact code revision, reuse valid recorded evidence, run missing relevant checks, and prepare a PR review handoff. Use for testing and verification reports, not implementation, owner acceptance, merging, or deployment.
---

# Verify an Aures change

Task file, queue ID, or PR: $ARGUMENTS

This skill checks evidence and runs applicable verification. Do not edit application code, weaken assertions, fix unrelated failures, or change queue approval state. Report actionable failures to the implementer. If invoked during implementation, keep verification findings separate from any subsequent authorized fixes.

## Identify the change and existing work

1. Read the task's acceptance criteria and applicable repository instructions. Establish the actual checkout, branch, full HEAD SHA, base revision, diff, and whether the working tree is dirty. Check the remote PR HEAD when reviewing a PR. A dated status document or an old local checkout is not authoritative evidence of current code.
2. When a queue task is identified, inspect the existing controller's status and task report using its documented CLI. Read only the necessary report fields; do not dump private state, full logs, credentials, or environment files. Do not edit another active worker's worktree or launch competing checks while the controller is already checking it.
3. Inventory evidence before rerunning anything. Distinguish checks executed now from controller/worker/reviewer results. Reuse a successful result only when it is tied to the exact tested revision, still matches the requested check, and no relevant code, dependency, configuration, or environment change invalidates it. Dirty/uncommitted changes must be disclosed; prior HEAD evidence does not cover them. A task/controller's explicit independent-check requirement still applies.

## Select and run checks

- Start with the task's required checks and relevant existing tests. Consult the installed scripts/configuration instead of assuming command names. Add typecheck/lint/export/backend checks as appropriate to the diff and repository rules; a mobile copy change does not automatically require backend infrastructure.
- Verify the behavior that matters: user actions, data/API boundaries, navigation, persistence, and regressions. A source grep or successful bundle alone does not prove runtime behavior. A missing physical-phone check remains pending rather than being replaced by a text assertion.
- Run commands in the identified worktree with the expected dependencies and safe local/test configuration. Do not copy secrets, create hosted accounts, modify production/staging data, or start a cloud build to get a green report. Report missing prerequisites concretely.
- On Windows, use the available executable and safe argument handling. Preserve user processes and files. Never stop an unknown Metro/backend process, delete a database volume, or alter controller gates as a verification shortcut.
- After required checks pass, repeat or broaden them only for a new change, failure, explicit required gate, or unresolved concern. A failing check is not "pre-existing" without baseline evidence; otherwise report it as unresolved. Do not hide, skip, or weaken it to make the task pass.

## Report for the reviewer and owner

Provide a concise Turkish report with:

- Task/PR, base and full HEAD SHA, clean/dirty state, and the scope examined.
- What was actually verified; for each material check, its command or method, outcome, tested revision, and whether executed now or read from a recorded result.
- Actionable failures and missing prerequisites; separate these from non-blocking observations and unperformed checks.
- A clear distinction between static checks, local JS export, rendered browser checks, native builds, and physical iPhone tests. Do not infer one from another or claim owner acceptance.
- The PR and exact HEAD to give Claude for independent review, plus a short phone checklist where it adds evidence. Do not call your own verification an independent review of your own implementation.

Do not approve/confirm-merge a queue task, merge a PR, publish an update, deploy, or mutate controller state through this skill. It provides evidence for those later decisions. If code changes after the report, identify which evidence must be refreshed before acceptance.
