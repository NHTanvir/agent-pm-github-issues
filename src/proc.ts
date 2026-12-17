import { spawnSync } from "node:child_process";

export interface Result {
  code: number;
  stdout: string;
  stderr: string;
  missing: boolean;
}

/** argv only, never a shell. */
export function run(file: string, args: string[], cwd?: string): Result {
  const r = spawnSync(file, args, { cwd, encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
  const missing = (r.error as NodeJS.ErrnoException | undefined)?.code === "ENOENT";
  return { code: r.status ?? (missing ? 127 : 1), stdout: r.stdout ?? "", stderr: r.stderr ?? "", missing };
}
