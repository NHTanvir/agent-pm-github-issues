export interface RemoteIssue {
  number: number;
  title: string;
  body: string;
  state: "open" | "closed";
}

export class BackendError extends Error {}

export interface Backend {
  name: string;
  /** True when parent/child links are native; otherwise sync keeps a checklist in the parent body. */
  nativeSubIssues: boolean;
  create(title: string, body: string, labels: string[]): RemoteIssue;
  get(n: number): RemoteIssue | null;
  edit(n: number, patch: { title?: string; body?: string }): void;
  setState(n: number, state: "open" | "closed"): void;
  link(parent: number, child: number): void;
}

/** In-memory backend for tests; records every call. */
export class FakeBackend implements Backend {
  name = "fake";
  nativeSubIssues: boolean;
  issues = new Map<number, RemoteIssue>();
  links: [number, number][] = [];
  calls: string[] = [];
  private next = 1;

  constructor(nativeSubIssues = true) {
    this.nativeSubIssues = nativeSubIssues;
  }

  create(title: string, body: string): RemoteIssue {
    this.calls.push("create");
    const issue: RemoteIssue = { number: this.next++, title, body, state: "open" };
    this.issues.set(issue.number, issue);
    return issue;
  }

  get(n: number): RemoteIssue | null {
    this.calls.push("get");
    return this.issues.get(n) ?? null;
  }

  edit(n: number, patch: { title?: string; body?: string }): void {
    this.calls.push("edit");
    Object.assign(this.issues.get(n) as RemoteIssue, patch);
  }

  setState(n: number, state: "open" | "closed"): void {
    this.calls.push("state");
    (this.issues.get(n) as RemoteIssue).state = state;
  }

  link(parent: number, child: number): void {
    this.calls.push("link");
    this.links.push([parent, child]);
  }
}
