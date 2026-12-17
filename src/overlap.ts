import { allTasks, type Plan, type Task } from "./model.ts";

export function globToRegExp(glob: string): RegExp {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i] as string;
    if (c === "*") {
      if (glob[i + 1] === "*") {
        re += ".*";
        i++;
        if (glob[i + 1] === "/") i++;
      } else re += "[^/]*";
    } else if (c === "?") re += "[^/]";
    else re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}

export const badGlob = (g: string): string | null =>
  !g.trim()
    ? "empty glob"
    : g.startsWith("/") || /^[A-Za-z]:/.test(g)
      ? "glob must be relative"
      : g.split("/").includes("..")
        ? "glob must not contain .."
        : null;

const staticPrefix = (g: string): string => g.slice(0, g.search(/[*?]/) === -1 ? g.length : g.search(/[*?]/));
const literal = (g: string): boolean => !/[*?]/.test(g);

/** Two globs overlap when one matches the other's literal path, or their fixed directory prefixes nest. */
export function globsOverlap(a: string, b: string): boolean {
  if (literal(b) && globToRegExp(a).test(b)) return true;
  if (literal(a) && globToRegExp(b).test(a)) return true;
  const pa = staticPrefix(a);
  const pb = staticPrefix(b);
  return pa.startsWith(pb) || pb.startsWith(pa);
}

export interface Overlap {
  a: Task;
  b: Task;
  globs: [string, string];
}

/** Pairs of parallel, unfinished tasks whose `files` globs overlap. */
export function overlaps(plan: Plan): Overlap[] {
  const live = allTasks(plan).filter((t) => t.parallel && t.status !== "done");
  const out: Overlap[] = [];
  for (let i = 0; i < live.length; i++) {
    for (let j = i + 1; j < live.length; j++) {
      const a = live[i] as Task;
      const b = live[j] as Task;
      const hit = a.files.flatMap((x) =>
        b.files.filter((y) => globsOverlap(x, y)).map((y): [string, string] => [x, y]),
      )[0];
      if (hit) out.push({ a, b, globs: hit });
    }
  }
  return out;
}
