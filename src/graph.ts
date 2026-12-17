import { allTasks, type Plan, STATUSES, type Task } from "./model.ts";

/** A dependency name resolves in the task's own epic, or as `epic/slug`. */
export const resolveDep = (t: Task, dep: string): string => (dep.includes("/") ? dep : `${t.epic}/${dep}`);

export interface Issue {
  level: "error" | "warning";
  message: string;
}

export function findCycle(plan: Plan): string[] | null {
  const tasks = new Map(allTasks(plan).map((t) => [t.key, t]));
  const state = new Map<string, 1 | 2>();
  const stack: string[] = [];
  const visit = (k: string): string[] | null => {
    state.set(k, 1);
    stack.push(k);
    for (const d of tasks.get(k)?.depends_on ?? []) {
      const dk = resolveDep(tasks.get(k) as Task, d);
      if (!tasks.has(dk)) continue;
      if (state.get(dk) === 1) return [...stack.slice(stack.indexOf(dk)), dk];
      if (!state.has(dk)) {
        const c = visit(dk);
        if (c) return c;
      }
    }
    stack.pop();
    state.set(k, 2);
    return null;
  };
  for (const k of tasks.keys()) {
    if (!state.has(k)) {
      const c = visit(k);
      if (c) return c;
    }
  }
  return null;
}

export function validateGraph(plan: Plan): Issue[] {
  const out: Issue[] = [];
  const keys = new Set(allTasks(plan).map((t) => t.key));
  for (const t of allTasks(plan)) {
    if (!(STATUSES as readonly string[]).includes(t.status))
      out.push({
        level: "error",
        message: `${t.key}: unknown status "${t.status}" (open, in-progress, blocked, done)`,
      });
    for (const d of t.depends_on)
      if (!keys.has(resolveDep(t, d)))
        out.push({ level: "error", message: `${t.key}: depends_on "${d}" does not exist` });
  }
  const cycle = findCycle(plan);
  if (cycle) out.push({ level: "error", message: `dependency cycle: ${cycle.join(" -> ")}` });
  return out;
}

export interface Blocked {
  task: Task;
  reasons: string[];
}

/** Tasks whose status is `open` and whose dependencies are all `done`. In-progress tasks are never listed. */
export function ready(plan: Plan): Task[] {
  const byKey = new Map(allTasks(plan).map((t) => [t.key, t]));
  return allTasks(plan).filter(
    (t) => t.status === "open" && t.depends_on.every((d) => byKey.get(resolveDep(t, d))?.status === "done"),
  );
}

export function blocked(plan: Plan): Blocked[] {
  const byKey = new Map(allTasks(plan).map((t) => [t.key, t]));
  const out: Blocked[] = [];
  for (const t of allTasks(plan)) {
    if (t.status === "done") continue;
    const reasons: string[] = [];
    if (t.status === "blocked") reasons.push("status is blocked");
    for (const d of t.depends_on) {
      const dep = byKey.get(resolveDep(t, d));
      if (!dep) reasons.push(`depends on unknown "${d}"`);
      else if (dep.status !== "done") reasons.push(`waiting for ${dep.key} (${dep.status})`);
    }
    if (reasons.length) out.push({ task: t, reasons });
  }
  return out;
}
