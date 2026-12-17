import { cpSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import skillText from "../skill/agent-pm/SKILL.md";
import epicTpl from "../templates/epic.md";
import prdTpl from "../templates/prd.md";
import taskTpl from "../templates/task.md";
import { GitHubBackend } from "./backends/github.ts";
import { GitLabBackend } from "./backends/gitlab.ts";
import { type Backend, BackendError } from "./backends/types.ts";
import { setField } from "./frontmatter.ts";
import { blocked, ready, validateGraph } from "./graph.ts";
import { allTasks, load, loadConfig, type Plan, type Task } from "./model.ts";
import { badGlob, overlaps } from "./overlap.ts";
import { standup, status } from "./report.ts";
import { apply, plan as syncPlan } from "./sync.ts";
import { remove, start, WorktreeError } from "./worktree.ts";

export interface Io {
  out(text: string): void;
  err(text: string): void;
  cwd: string;
}

const OPTIONS = {
  json: { type: "boolean" },
  "dry-run": { type: "boolean" },
  backend: { type: "string" },
  force: { type: "boolean" },
  "remove-worktree": { type: "boolean" },
  help: { type: "boolean", short: "h" },
} as const;

export const COMMANDS: [string, string][] = [
  ["init", "Create .pm/ (config, templates, prds/, epics/)"],
  ["validate", "Check frontmatter, statuses, dependencies, cycles, globs and parallel overlaps"],
  [
    "sync [--dry-run]",
    "Create/update/close issues on GitHub or GitLab; writes issue: numbers into the files",
  ],
  [
    "status | next | blocked | standup [--json]",
    "Progress, ready tasks, blocked tasks with reasons, daily summary",
  ],
  ["start TASK", "Mark in-progress and create ../<repo>.wt/<task> on branch task/<slug>"],
  ["done TASK [--remove-worktree]", "Mark a task done"],
  [
    "skill install",
    "Write the agent skill to .agents/skills/agent-pm/ (+ .claude/skills link) and an AGENTS.md block",
  ],
];

export const help = (): string =>
  [
    "Usage: agent-pm <command>",
    "",
    ...COMMANDS.map(([u, d]) => `  ${u.padEnd(44)} ${d}`),
    "",
    "Exit codes: 0 ok, 1 validation errors, 2 usage, 3 backend or tool problem",
  ].join("\n");

function findTask(p: Plan, ref: string | undefined): Task {
  if (!ref) throw new Error("a task is required (file name or epic/name)");
  const hits = allTasks(p).filter((t) => t.key === ref || t.slug === ref);
  if (hits.length === 0) throw new Error(`no task "${ref}"`);
  if (hits.length > 1) throw new Error(`"${ref}" is ambiguous: ${hits.map((t) => t.key).join(", ")}`);
  return hits[0] as Task;
}

const printJson = (io: Io, v: unknown): void => io.out(JSON.stringify(v, null, 2));

export function validate(p: Plan): { errors: string[]; warnings: string[] } {
  const errors = [...p.problems];
  const warnings: string[] = [];
  for (const i of validateGraph(p)) (i.level === "error" ? errors : warnings).push(i.message);
  for (const t of allTasks(p))
    for (const g of t.files) {
      const bad = badGlob(g);
      if (bad) errors.push(`${t.key}: files "${g}": ${bad}`);
    }
  for (const o of overlaps(p))
    warnings.push(`parallel tasks ${o.a.key} and ${o.b.key} overlap on "${o.globs[0]}" / "${o.globs[1]}"`);
  return { errors, warnings };
}

export function makeBackend(cwd: string, override?: string): Backend {
  const kind = override ?? loadConfig(cwd).backend;
  if (kind === "gitlab") return new GitLabBackend(cwd);
  if (kind === "github") return new GitHubBackend(cwd);
  throw new Error(`unknown backend "${kind}" (github, gitlab)`);
}

export async function main(
  argv: string[],
  io: Io,
  backendFactory: (cwd: string, o?: string) => Backend = makeBackend,
): Promise<number> {
  let parsed: ReturnType<typeof parseArgs<{ options: typeof OPTIONS; allowPositionals: true }>>;
  try {
    parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true, strict: true });
  } catch (error) {
    io.err(`error: ${(error as Error).message}`);
    return 2;
  }
  const { values, positionals } = parsed;
  const [command, ...rest] = positionals;
  if (values.help || !command) {
    io.out(help());
    return command || values.help ? 0 : 2;
  }
  try {
    const cfg = loadConfig(io.cwd);
    if (command === "init") {
      const root = join(io.cwd, cfg.dir);
      for (const d of ["prds", "epics", "templates"]) mkdirSync(join(root, d), { recursive: true });
      for (const [name, text] of [
        ["prd.md", prdTpl],
        ["epic.md", epicTpl],
        ["task.md", taskTpl],
      ] as const)
        if (!existsSync(join(root, "templates", name))) writeFileSync(join(root, "templates", name), text);
      if (!existsSync(join(root, "config.json")))
        writeFileSync(
          join(root, "config.json"),
          `${JSON.stringify({ backend: values.backend ?? "github", dir: cfg.dir }, null, 2)}\n`,
        );
      io.out(`initialised ${cfg.dir}/ (backend: ${values.backend ?? cfg.backend})`);
      return 0;
    }
    if (command === "skill") {
      if (rest[0] !== "install") throw new Error("usage: agent-pm skill install");
      const dir = join(io.cwd, ".agents", "skills", "agent-pm");
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, "SKILL.md"), skillText);
      const link = join(io.cwd, ".claude", "skills", "agent-pm");
      if (!existsSync(link)) {
        mkdirSync(dirname(link), { recursive: true });
        try {
          symlinkSync(join("..", "..", ".agents", "skills", "agent-pm"), link, "dir");
        } catch {
          cpSync(dir, link, { recursive: true });
        }
      }
      const agents = join(io.cwd, "AGENTS.md");
      const block =
        "<!-- agent-pm -->\nPlans live in `.pm/`. Use the `agent-pm` skill (`.agents/skills/agent-pm/SKILL.md`) and the `agent-pm` CLI (`validate`, `sync`, `next`, `start`, `done`) to plan and track work.\n<!-- /agent-pm -->";
      const text = existsSync(agents) ? readFileSync(agents, "utf8") : "";
      const re = /<!-- agent-pm -->[\s\S]*?<!-- \/agent-pm -->/;
      writeFileSync(
        agents,
        re.test(text)
          ? text.replace(re, block)
          : `${text}${text && !text.endsWith("\n") ? "\n" : ""}${text ? "\n" : ""}${block}\n`,
      );
      io.out("skill written to .agents/skills/agent-pm/, linked in .claude/skills/, AGENTS.md updated");
      return 0;
    }
    const p = load(io.cwd, cfg.dir);
    if (command === "validate") {
      const v = validate(p);
      if (values.json) printJson(io, v);
      else {
        for (const e of v.errors) io.out(`error: ${e}`);
        for (const w of v.warnings) io.out(`warning: ${w}`);
        io.out(
          v.errors.length
            ? `${v.errors.length} error(s)`
            : `ok: ${allTasks(p).length} tasks in ${p.epics.length} epic(s)`,
        );
      }
      return v.errors.length ? 1 : 0;
    }
    if (command === "status") {
      const s = status(p);
      if (values.json) printJson(io, s);
      else {
        for (const e of s.epics)
          io.out(
            `${e.epic.padEnd(24)} ${String(e.percent).padStart(3)}%  done ${e.done}/${e.total}  in-progress ${e["in-progress"]}  blocked ${e.blocked}  open ${e.open}`,
          );
        io.out(`total: ${s.done}/${s.total} done`);
      }
      return 0;
    }
    if (command === "next") {
      const r = ready(p);
      if (values.json)
        printJson(
          io,
          r.map((t) => t.key),
        );
      else
        io.out(
          r.length
            ? r.map((t) => `${t.key}${t.parallel ? "  (parallel)" : ""}  ${t.title}`).join("\n")
            : "no ready tasks",
        );
      return 0;
    }
    if (command === "blocked") {
      const b = blocked(p);
      if (values.json)
        printJson(
          io,
          b.map((x) => ({ task: x.task.key, reasons: x.reasons })),
        );
      else
        io.out(
          b.length ? b.map((x) => `${x.task.key}: ${x.reasons.join("; ")}`).join("\n") : "nothing is blocked",
        );
      return 0;
    }
    if (command === "standup") {
      const s = standup(p);
      if (values.json) printJson(io, s);
      else
        io.out(
          [
            `In progress: ${s.inProgress.join(", ") || "-"}`,
            `Done in the last 24h: ${s.recentlyDone.join(", ") || "-"}`,
            `Next: ${s.next.join(", ") || "-"}`,
            `Blocked: ${s.blocked.map((b) => `${b.task} (${b.reasons[0]})`).join(", ") || "-"}`,
            ...s.warnings.map((w) => `Warning: ${w}`),
          ].join("\n"),
        );
      return 0;
    }
    if (command === "start" || command === "done") {
      const t = findTask(p, rest[0]);
      if (command === "start") {
        const w = start(io.cwd, t.slug);
        writeFileSync(t.path, setField(readFileSync(t.path, "utf8"), "status", "in-progress"));
        io.out(`${t.key} is in progress\nworktree: ${w.dir}\nbranch: ${w.branch}`);
      } else {
        writeFileSync(t.path, setField(readFileSync(t.path, "utf8"), "status", "done"));
        if (values["remove-worktree"]) remove(io.cwd, t.slug, values.force ?? false);
        io.out(`${t.key} is done. Run: agent-pm sync`);
      }
      return 0;
    }
    if (command === "sync") {
      const v = validate(p);
      if (v.errors.length) {
        for (const e of v.errors) io.err(`error: ${e}`);
        io.err("fix these before syncing");
        return 1;
      }
      if (values["dry-run"]) {
        for (const a of syncPlan(p))
          io.out(
            a.kind === "create"
              ? `create ${a.what} ${a.target}`
              : `check  ${a.what} ${a.target} (#${a.issue}): edit, close or reopen only if it differs`,
          );
        io.out("dry run: no backend calls were made");
        return 0;
      }
      const rep = apply(p, backendFactory(io.cwd, values.backend), io.cwd);
      for (const [k, list] of Object.entries(rep)) for (const item of list) io.out(`${k}: ${item}`);
      if (Object.values(rep).every((l) => l.length === 0)) io.out("already in sync: nothing to do");
      return rep.warnings.length ? 3 : 0;
    }
    io.err(`error: unknown command "${command}". Run agent-pm --help`);
    return 2;
  } catch (error) {
    io.err(`error: ${(error as Error).message}`);
    return error instanceof BackendError || error instanceof WorktreeError ? 3 : 2;
  }
}
