import { run } from "../proc.ts";
import { type Backend, BackendError, type RemoteIssue } from "./types.ts";

type Runner = typeof run;

/** GitHub through the `gh` CLI, so authentication stays in gh. `{owner}/{repo}` are expanded by gh itself. */
export class GitHubBackend implements Backend {
  name = "github";
  nativeSubIssues = true;

  constructor(
    private cwd: string,
    private exec: Runner = run,
  ) {}

  private gh(args: string[]): string {
    const r = this.exec("gh", args, this.cwd);
    if (r.missing) throw new BackendError("the GitHub CLI (gh) is not installed or not on PATH");
    if (r.code !== 0)
      throw new BackendError(
        `gh ${args.slice(0, 2).join(" ")} failed: ${r.stderr.trim() || r.stdout.trim()}`,
      );
    return r.stdout;
  }

  create(title: string, body: string, labels: string[]): RemoteIssue {
    const out = this.gh([
      "issue",
      "create",
      "--title",
      title,
      "--body",
      body,
      ...labels.flatMap((l) => ["--label", l]),
    ]);
    const m = /\/issues\/(\d+)/.exec(out);
    if (!m) throw new BackendError(`could not read the issue number from: ${out.trim()}`);
    return { number: Number(m[1]), title, body, state: "open" };
  }

  get(n: number): RemoteIssue | null {
    const r = this.exec("gh", ["issue", "view", String(n), "--json", "number,title,body,state"], this.cwd);
    if (r.missing) throw new BackendError("the GitHub CLI (gh) is not installed or not on PATH");
    if (r.code !== 0) return null;
    const j = JSON.parse(r.stdout) as { number: number; title: string; body: string; state: string };
    return {
      number: j.number,
      title: j.title,
      body: j.body ?? "",
      state: j.state.toUpperCase() === "OPEN" ? "open" : "closed",
    };
  }

  edit(n: number, patch: { title?: string; body?: string }): void {
    this.gh([
      "issue",
      "edit",
      String(n),
      ...(patch.title !== undefined ? ["--title", patch.title] : []),
      ...(patch.body !== undefined ? ["--body", patch.body] : []),
    ]);
  }

  setState(n: number, state: "open" | "closed"): void {
    this.gh(["issue", state === "closed" ? "close" : "reopen", String(n)]);
  }

  /** Native sub-issue: the child's numeric id (not its number) goes in `sub_issue_id`. */
  link(parent: number, child: number): void {
    const id = this.gh(["api", `repos/{owner}/{repo}/issues/${child}`, "--jq", ".id"]).trim();
    const r = this.exec(
      "gh",
      ["api", "-X", "POST", `repos/{owner}/{repo}/issues/${parent}/sub_issues`, "-F", `sub_issue_id=${id}`],
      this.cwd,
    );
    if (r.code !== 0 && !/duplicate|already/i.test(r.stderr + r.stdout))
      throw new BackendError(`linking #${child} under #${parent} failed: ${r.stderr.trim()}`);
  }
}
