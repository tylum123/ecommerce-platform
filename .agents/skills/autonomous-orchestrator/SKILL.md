---
name: autonomous-orchestrator
description: "Use when executing multi-step, cross-module, or end-to-end tasks autonomously with subagents/workflows while optimizing token and model cost. Coordinates task decomposition, context isolation, model tiering (flash_lite/flash/inherit/pro), parallel execution, and deterministic verification gates. Do not load for simple 1-file edits or quick Q&A."
---

# Autonomous Orchestrator (Subagent & Cost-Optimized Delivery)

Run complex tasks end-to-end with high engineering rigor while avoiding context bloat and runaway token spend. Works alongside `nari-fullstack-ba` and repository rules in `AGENTS.md`.

## 1. When to Orchestrate vs. Execute Directly

- **Execute directly** (no subagent overhead) if the task touches 1–2 known files and finishes in a few tool calls.
- **Delegate to subagents (`invoke_subagent`)** when work spans multiple modules, needs parallel independent tracks, requires heavy codebase exploration, or benefits from an independent final review.
- **Use `run_workflow`** when fanning out across many homogeneous targets (e.g., auditing 5+ routes/modules or staged pipelines).

## 2. Model Tiering (Avoid the Model Inheritance Trap)

Never let mechanical or read-only child tasks silently inherit an expensive parent model. Explicitly set `Model` on every `invoke_subagent` call based on risk and complexity:

| Tier (`Model`) | Use For | Typical Roles |
| :--- | :--- | :--- |
| `flash_lite` | Trivial, deterministic, high-volume tasks: inventory lists, narrow doc/copy edits, log extraction | Doc Updater, Inventory Scout |
| `flash` | Scoped codebase research (`TypeName: "research"`), 1–2 file mechanical refactors with exact spec, test/lint runners, handoff updates | Codebase Researcher, Test Runner, Mechanical Coder |
| `inherit` | Standard multi-file feature coding, API/UI integration, routine bug fixes | Feature Implementer, Integration Engineer |
| `pro` | Architecture trade-offs, security/auth/RLS/checkout audits, deep root-cause debugging, final whole-diff review | Security Auditor, Deep Debugger, Final Reviewer |

> **Quality-first guardrail:** Never downgrade high-risk work (auth, RLS, payments, schema migrations, subtle concurrency bugs) to `flash_lite`/`flash` just to save tokens. Escalate one tier if a lower-tier subagent fails twice.

## 3. Execution Pipeline (4 Phases)

### Phase 1: Scout & Plan (Keep Main Context Clean)
1. Query `.codegraph/codegraph.db` (`codegraph explore` / `codegraph impact`) before reading files.
2. If broad discovery is needed, dispatch a `research` subagent (`Model: "flash"`) to locate exact file paths, line ranges, and contracts — keep raw search noise out of the main thread.
3. Produce a concise execution plan before editing:
   - Subtasks with clear **file ownership** (no two parallel writers editing the same file).
   - Required domain skill(s) per subtask from `AGENTS.md` Skill Routing.
   - Concrete acceptance checks.

### Phase 2: Scoped Delegation & Parallel Waves
Group independent subtasks into parallel waves and launch them together:
- **Context Minimization:** Pass only the subtask goal, exact file paths/line ranges, interfaces/contracts, required domain skill path, and acceptance criteria. Never paste long chat transcripts.
- **Workspace Isolation:**
  - Read-only scouts/reviewers → `Workspace: "inherit"`
  - Parallel writers editing/building simultaneously → `Workspace: "share"` (merge cleanly after each wave)
  - Sequential single writer → `Workspace: "inherit"`
- **Strict Subagent Output Contract:** Instruct every subagent to reply in **under 200 words**:
  1. Status (`done` / `blocked`)
  2. Exact files & line ranges changed
  3. Commands/checks run + pass/fail summary (no raw logs)
  4. Open risks or handoff notes

### Phase 3: Deterministic Gate First (Zero Wasted LLM Review Tokens)
Before asking an LLM reviewer to inspect code, run fast local verification:
1. Targeted unit/integration tests for changed modules
2. `npm run typecheck`
3. `npm run lint`
4. `npm run build` (or `npm run cf:build`) when routing, config, or bundle structure changed

Fix deterministic failures immediately (max **2** retry loops per subtask; after 2 failures, stop blind retries, diagnose root cause, or escalate model tier).

### Phase 4: Targeted Review & Completion
- For medium/high-risk changes (auth, DB/RLS, checkout, multi-module refactor), dispatch one focused reviewer subagent (`Model: "pro"`, `TypeName: "research"`) on the `git diff` only, referencing `agency-code-reviewer` or `agency-security-engineer`.
- For UI changes affecting rendered layout, verify visually per `agency-evidence-collector`.
- Summarize final results to the user with exact file paths, line ranges, and verification outputs. Only commit/push when authorized by the user or project workflow.

## 4. Subagent Brief Template

Use this compact template when calling `invoke_subagent` so workers stay fast and cheap:

```text
Task: <1-2 sentence objective>
Domain skill to read first: <path to relevant SKILL.md, or "none">
Owned files (only edit these): <exact file paths>
Read-only references: <exact file paths & line ranges>
Constraints: <business rules / invariants / non-goals>
Verification: <exact command(s) to run before replying>
Output format: <=200 words — Status, Changed files (path:lines), Check results, Blockers.
```
