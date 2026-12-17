import { readFileSync, writeFileSync } from "node:fs";
import { relative } from "node:path";
import type { Backend } from "./backends/types.ts";
import { setField } from "./frontmatter.ts";
import type { Epic, Plan, Task } from "./model.ts";

export type Action =
  | { kind: "create"; what: string; target: string }
  | { kind: "check"; what: string; target: string; issue: number };

const FOOTER = (rel: string): string =>
  `\n\n---\n_Managed by agent-pm from \`${rel}\`. Edit the file, not this issue._`;

export const taskBody = (t: Task, rel: string): string => `${t.body}${FOOTER(rel)}`;

export function epicBody(e: Epic, rel: string, numbers: Map<string, number>, checklist: boolean): string {
  const list = checklist
    ? `\n\n## Tasks\n${e.tasks.map((t) => `- [${t.status === "done" ? "x" : " "}] ${numbers.get(t.key) ? `#${numbers.get(t.key)}` : t.title} ${t.title}`).join("\n")}`
    : "";
  return `${e.body}${list}${FOOTER(rel)}`;
}

/** What a sync would do, from local files only (no backend calls). Existing issues are compared at apply time. */
export function plan(p: Plan): Action[] {
  const out: Action[] = [];
  for (const e of p.epics) {
    out.push(
      e.issue === null
        ? { kind: "create", what: "epic", target: e.name }
        : { kind: "check", what: "epic", target: e.name, issue: e.issue },
    );
    for (const t of e.tasks)
      out.push(
        t.issue === null
          ? { kind: "create", what: "task", target: t.key }
          : { kind: "check", what: "task", target: t.key, issue: t.issue },
      );
  }
  return out;
}

export interface Report {
  created: string[];
  edited: string[];
  closed: string[];
  reopened: string[];
  linked: string[];
  warnings: string[];
}

function writeIssue(path: string, n: number): void {
  writeFileSync(path, setField(readFileSync(path, "utf8"), "issue", n));
}

/** Create missing issues, write their numbers into frontmatter (files are never renamed), then bring existing ones in line. */
export function apply(p: Plan, backend: Backend, cwd: string): Report {
  const rep: Report = { created: [], edited: [], closed: [], reopened: [], linked: [], warnings: [] };
  const numbers = new Map<string, number>();
  for (const e of p.epics) {
    const rel = relative(cwd, e.path);
    if (e.issue === null) {
      const made = backend.create(e.title, epicBody(e, rel, numbers, !backend.nativeSubIssues), ["epic"]);
      e.issue = made.number;
      writeIssue(e.path, made.number);
      rep.created.push(`epic ${e.name} -> #${made.number}`);
    }
    const created: Task[] = [];
    for (const t of e.tasks) {
      if (t.issue === null) {
        const made = backend.create(t.title, taskBody(t, relative(cwd, t.path)), ["task"]);
        t.issue = made.number;
        writeIssue(t.path, made.number);
        created.push(t);
        rep.created.push(`task ${t.key} -> #${made.number}`);
      }
      numbers.set(t.key, t.issue as number);
    }
    for (const t of created) {
      try {
        if (backend.nativeSubIssues) {
          backend.link(e.issue as number, t.issue as number);
          rep.linked.push(`#${t.issue} under #${e.issue}`);
        }
      } catch (error) {
        rep.warnings.push((error as Error).message);
      }
    }
    reconcile(
      backend,
      e.issue as number,
      e.title,
      epicBody(e, rel, numbers, !backend.nativeSubIssues),
      e.status === "done",
      `epic ${e.name}`,
      rep,
    );
    for (const t of e.tasks)
      reconcile(
        backend,
        t.issue as number,
        t.title,
        taskBody(t, relative(cwd, t.path)),
        t.status === "done",
        `task ${t.key}`,
        rep,
      );
  }
  return rep;
}

function reconcile(
  backend: Backend,
  n: number,
  title: string,
  body: string,
  done: boolean,
  label: string,
  rep: Report,
): void {
  const remote = backend.get(n);
  if (!remote) {
    rep.warnings.push(
      `${label}: issue #${n} was not found on the remote; remove the issue: line to recreate it`,
    );
    return;
  }
  const patch: { title?: string; body?: string } = {};
  if (remote.title !== title) patch.title = title;
  if (remote.body.trim() !== body.trim()) patch.body = body;
  if (patch.title !== undefined || patch.body !== undefined) {
    backend.edit(n, patch);
    rep.edited.push(`${label} #${n}`);
  }
  if (done && remote.state === "open") {
    backend.setState(n, "closed");
    rep.closed.push(`${label} #${n}`);
  } else if (!done && remote.state === "closed") {
    backend.setState(n, "open");
    rep.reopened.push(`${label} #${n}`);
  }
}
