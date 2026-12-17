import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse, type Value } from "./frontmatter.ts";

export const STATUSES = ["open", "in-progress", "blocked", "done"] as const;
export type Status = (typeof STATUSES)[number];

export interface PmConfig {
  backend: "github" | "gitlab";
  dir: string;
}

export interface Task {
  key: string;
  epic: string;
  slug: string;
  title: string;
  status: string;
  depends_on: string[];
  parallel: boolean;
  files: string[];
  issue: number | null;
  body: string;
  path: string;
}

export interface Epic {
  name: string;
  title: string;
  status: string;
  issue: number | null;
  body: string;
  path: string;
  tasks: Task[];
}

export interface Plan {
  root: string;
  epics: Epic[];
  prds: string[];
  problems: string[];
}

const strList = (v: Value | undefined): string[] =>
  Array.isArray(v) ? v.map(String) : typeof v === "string" && v ? [v] : [];
const issueNo = (v: Value | undefined): number | null =>
  typeof v === "number" && Number.isInteger(v) && v > 0 ? v : null;

export function loadConfig(cwd: string): PmConfig {
  const file = join(cwd, ".pm", "config.json");
  if (!existsSync(file)) return { backend: "github", dir: ".pm" };
  const raw = JSON.parse(readFileSync(file, "utf8")) as Partial<PmConfig>;
  return { backend: raw.backend === "gitlab" ? "gitlab" : "github", dir: raw.dir ?? ".pm" };
}

/** Load `<dir>/epics/<epic>/epic.md` and its sibling task files. Problems are collected, not thrown. */
export function load(cwd: string, dir = ".pm"): Plan {
  const root = join(cwd, dir);
  const plan: Plan = { root, epics: [], prds: [], problems: [] };
  if (!existsSync(root)) return plan;
  const prds = join(root, "prds");
  if (existsSync(prds))
    plan.prds = readdirSync(prds)
      .filter((f) => f.endsWith(".md"))
      .sort();
  const epicsDir = join(root, "epics");
  if (!existsSync(epicsDir)) return plan;
  for (const name of readdirSync(epicsDir).sort()) {
    const edir = join(epicsDir, name);
    let files: string[];
    try {
      files = readdirSync(edir)
        .filter((f) => f.endsWith(".md"))
        .sort();
    } catch {
      continue;
    }
    const epicFile = join(edir, "epic.md");
    const epic: Epic = {
      name,
      title: name,
      status: "open",
      issue: null,
      body: "",
      path: epicFile,
      tasks: [],
    };
    for (const f of files) {
      const path = join(edir, f);
      try {
        const p = parse(readFileSync(path, "utf8"), path);
        if (f === "epic.md") {
          epic.title = typeof p.data.title === "string" ? p.data.title : name;
          epic.status = typeof p.data.status === "string" ? p.data.status : "open";
          epic.issue = issueNo(p.data.issue);
          epic.body = p.body.trim();
        } else {
          const slug = f.replace(/\.md$/, "");
          epic.tasks.push({
            key: `${name}/${slug}`,
            epic: name,
            slug,
            title: typeof p.data.title === "string" ? p.data.title : slug,
            status: typeof p.data.status === "string" ? p.data.status : "open",
            depends_on: strList(p.data.depends_on),
            parallel: p.data.parallel === true,
            files: strList(p.data.files),
            issue: issueNo(p.data.issue),
            body: p.body.trim(),
            path,
          });
        }
      } catch (error) {
        plan.problems.push((error as Error).message);
      }
    }
    plan.epics.push(epic);
  }
  return plan;
}

export const allTasks = (plan: Plan): Task[] => plan.epics.flatMap((e) => e.tasks);
