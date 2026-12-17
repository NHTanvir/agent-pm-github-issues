import { basename, dirname, join, resolve } from "node:path";
import { run } from "./proc.ts";

export class WorktreeError extends Error {}

export const slugBranch = (slug: string): string => `task/${slug}`;

export function repoRoot(cwd: string): string {
  const r = run("git", ["rev-parse", "--show-toplevel"], cwd);
  if (r.missing) throw new WorktreeError("git is not installed or not on PATH");
  if (r.code !== 0) throw new WorktreeError(`${cwd} is not inside a git repository`);
  return resolve(r.stdout.trim());
}

/** `../<repo>.wt/<task>` on branch `task/<slug>`. */
export function start(cwd: string, slug: string): { dir: string; branch: string } {
  const root = repoRoot(cwd);
  const dir = join(dirname(root), `${basename(root)}.wt`, slug);
  const branch = slugBranch(slug);
  const r = run("git", ["worktree", "add", "-b", branch, dir], root);
  if (r.code !== 0) throw new WorktreeError(`git worktree add failed: ${r.stderr.trim()}`);
  return { dir, branch };
}

export function remove(cwd: string, slug: string, force: boolean): void {
  const root = repoRoot(cwd);
  const dir = join(dirname(root), `${basename(root)}.wt`, slug);
  const r = run("git", ["worktree", "remove", ...(force ? ["--force"] : []), dir], root);
  if (r.code !== 0) throw new WorktreeError(`git worktree remove failed: ${r.stderr.trim()}`);
}
