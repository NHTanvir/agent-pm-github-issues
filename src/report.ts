import { statSync } from "node:fs";
import { blocked, ready } from "./graph.ts";
import { allTasks, type Plan } from "./model.ts";
import { overlaps } from "./overlap.ts";

export function status(p: Plan): {
  epics: {
    epic: string;
    open: number;
    "in-progress": number;
    blocked: number;
    done: number;
    total: number;
    percent: number;
  }[];
  total: number;
  done: number;
} {
  const epics = p.epics.map((e) => {
    const c = { open: 0, "in-progress": 0, blocked: 0, done: 0 };
    for (const t of e.tasks) if (t.status in c) c[t.status as keyof typeof c]++;
    return {
      epic: e.name,
      ...c,
      total: e.tasks.length,
      percent: e.tasks.length ? Math.round((c.done * 100) / e.tasks.length) : 0,
    };
  });
  const tasks = allTasks(p);
  return { epics, total: tasks.length, done: tasks.filter((t) => t.status === "done").length };
}

export function standup(
  p: Plan,
  now = Date.now(),
): {
  inProgress: string[];
  recentlyDone: string[];
  next: string[];
  blocked: { task: string; reasons: string[] }[];
  warnings: string[];
} {
  const recent = (path: string): boolean => {
    try {
      return now - statSync(path).mtimeMs < 86_400_000;
    } catch {
      return false;
    }
  };
  return {
    inProgress: allTasks(p)
      .filter((t) => t.status === "in-progress")
      .map((t) => t.key),
    recentlyDone: allTasks(p)
      .filter((t) => t.status === "done" && recent(t.path))
      .map((t) => t.key),
    next: ready(p).map((t) => t.key),
    blocked: blocked(p).map((b) => ({ task: b.task.key, reasons: b.reasons })),
    warnings: overlaps(p).map((o) => `${o.a.key} and ${o.b.key} both touch ${o.globs[0]} / ${o.globs[1]}`),
  };
}
