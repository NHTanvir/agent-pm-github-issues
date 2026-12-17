---
name: agent-pm
description: Plan work as PRDs, epics and tasks in .pm/, sync them to GitHub or GitLab issues, and pick the next ready task. Use when asked to plan a feature, break work into tasks, or report status.
---

# agent-pm

Plans live in `.pm/` (`prds/`, `epics/<epic>/epic.md`, `epics/<epic>/<task>.md`). The `agent-pm` CLI does every deterministic step; you do the thinking.

## Phases

1. **Plan.** Write `.pm/prds/<name>.md` from the user's request (problem, users, requirements, out of scope). Ask when a requirement is unclear.
2. **Break down.** Create `.pm/epics/<epic>/epic.md` and one file per task from `templates/task.md`: `status`, `depends_on` (task file names), `parallel`, `files` (globs the task touches), acceptance criteria as `- [ ]` items.
3. **Validate.** Run `agent-pm validate`. Fix every error; read the overlap warnings for parallel tasks.
4. **Sync.** Run `agent-pm sync --dry-run`, then `agent-pm sync`. It writes `issue:` numbers into the files. Never edit `issue:` by hand and never rename task files.
5. **Pick.** `agent-pm next` lists tasks whose dependencies are done. Take one, run `agent-pm start <task>` (a worktree on branch `task/<slug>`), and work there.
6. **Finish.** Tick the acceptance criteria, run the tests, then `agent-pm done <task>` and `agent-pm sync`.

Use `agent-pm status`, `blocked` and `standup` (all accept `--json`) to report progress. Do not merge or push for the user.
