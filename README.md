# agent-pm-github-issues: project management for AI coding agents on GitHub or GitLab issues

```
npx agent-pm-github-issues init          # .pm/ with config and templates   (bin: agent-pm)
agent-pm skill install                   # the agent skill + AGENTS.md block, harness-neutral
agent-pm validate                        # frontmatter, statuses, cycles, globs, parallel overlaps
agent-pm sync --dry-run   agent-pm sync  # issues created/updated/closed; issue numbers written into the files
agent-pm next | blocked | status | standup [--json]
agent-pm start <task>                    # worktree ../<repo>.wt/<task> on branch task/<slug>
agent-pm done <task>
```

- **A tested CLI for every deterministic step.** Frontmatter is a strict subset (scalars, inline lists, comments) parsed in code with `file:line` errors; no bash text parsing.
- **GitHub and GitLab** through `gh` and `glab`, so auth stays in those CLIs. GitHub tasks become native sub-issues (`POST .../sub_issues` with the child's numeric `sub_issue_id`); on GitLab the epic body carries a task checklist.
- **Idempotent sync.** `issue: 1236` is written into the frontmatter and file names never change. A second sync compares each issue and edits, closes or reopens only what differs. `sync --dry-run` makes no backend calls.
- **One worktree per parallel task**; `validate` warns when two parallel tasks list overlapping `files` globs (a task's literal path matching the other's glob, or nested fixed directory prefixes).
- **Harness-neutral layout:** plans in `.pm/`, skill in `.agents/skills/agent-pm/` linked into `.claude/skills/`.
- PRD writing stays in the skill's prompts; the CLI never launches agents, merges or pushes.

Task file: `title`, `status` (open | in-progress | blocked | done), `depends_on: [slug, other-epic/slug]`, `parallel`, `files: [globs]`, `issue`. See `.pm/templates/`.

Exit codes: 0 ok, 1 validation errors, 2 usage, 3 backend or tool problem.

## Limits

- The `glab` JSON view flag (`-F json`) and `glab issue create` output were written from its documented behaviour and not run here; `gh` calls are likewise untried against a real repo.
- Overlap detection is a conservative heuristic on glob prefixes, not full glob intersection.
- Built with esbuild rather than tsup; the standup "done in the last 24h" uses file modification time.

MIT licensed.
