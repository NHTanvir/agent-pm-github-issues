import { run } from "../proc.ts";
import { type Backend, BackendError, type RemoteIssue } from "./types.ts";

type Runner = typeof run;

/** GitLab through the `glab` CLI. Free tier has no native child issues, so sync keeps a checklist in the parent. */
export class GitLabBackend implements Backend {
  name = "gitlab";
  nativeSubIssues = false;

  constructor(
    private cwd: string,
    private exec: Runner = run,
  ) {}

  private glab(args: string[]): string {
    const r = this.exec("glab", args, this.cwd);
    if (r.missing) throw new BackendError("the GitLab CLI (glab) is not installed or not on PATH");
    if (r.code !== 0)
      throw new BackendError(
        `glab ${args.slice(0, 2).join(" ")} failed: ${r.stderr.trim() || r.stdout.trim()}`,
      );
    return r.stdout;
  }

  create(title: string, body: string, labels: string[]): RemoteIssue {
    const out = this.glab([
      "issue",
      "create",
      "--title",
      title,
      "--description",
      body,
      "--yes",
      ...(labels.length ? ["--label", labels.join(",")] : []),
    ]);
    const m = /\/issues\/(\d+)/.exec(out);
    if (!m) throw new BackendError(`could not read the issue number from: ${out.trim()}`);
    return { number: Number(m[1]), title, body, state: "open" };
  }

  get(n: number): RemoteIssue | null {
    const r = this.exec("glab", ["issue", "view", String(n), "-F", "json"], this.cwd);
    if (r.missing) throw new BackendError("the GitLab CLI (glab) is not installed or not on PATH");
    if (r.code !== 0) return null;
    const j = JSON.parse(r.stdout) as {
      iid: number;
      title: string;
      description: string | null;
      state: string;
    };
    return {
      number: j.iid,
      title: j.title,
      body: j.description ?? "",
      state: j.state === "opened" ? "open" : "closed",
    };
  }

  edit(n: number, patch: { title?: string; body?: string }): void {
    this.glab([
      "issue",
      "update",
      String(n),
      ...(patch.title !== undefined ? ["--title", patch.title] : []),
      ...(patch.body !== undefined ? ["--description", patch.body] : []),
    ]);
  }

  setState(n: number, state: "open" | "closed"): void {
    this.glab(["issue", state === "closed" ? "close" : "reopen", String(n)]);
  }

  link(): void {
    // Handled by the parent checklist that sync writes into the epic body.
  }
}
