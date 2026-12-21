import type { CheckRunInput, GitHubClient, Job, RepoRef, WorkflowFile, WorkflowRun } from "../src/types.ts";

export function makeRun(overrides: Partial<WorkflowRun> & Pick<WorkflowRun, "id" | "event">): WorkflowRun {
  return {
    name: "CI",
    workflowId: 9,
    path: ".github/workflows/ci.yml",
    headSha: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    headBranch: "feature/login",
    status: "completed",
    conclusion: "success",
    createdAt: "2026-12-21T10:00:00Z",
    runStartedAt: "2026-12-21T10:00:00Z",
    updatedAt: "2026-12-21T10:08:00Z",
    runAttempt: 1,
    htmlUrl: `https://github.com/acme/app/actions/runs/${overrides.id}`,
    headRepositoryFullName: "acme/app",
    repositoryFullName: "acme/app",
    pullRequests: [],
    ...overrides,
  };
}

export class MemoryGitHub implements GitHubClient {
  runs: WorkflowRun[] = [];
  inProgress: WorkflowRun[] = [];
  jobs = new Map<number, Job[]>();
  files: WorkflowFile[] = [];
  checks: CheckRunInput[] = [];

  async listWorkflowRuns(_repo: RepoRef, headSha: string): Promise<WorkflowRun[]> {
    return this.runs.filter((run) => run.headSha === headSha);
  }

  async listInProgressRuns(_repo: RepoRef): Promise<WorkflowRun[]> {
    return this.inProgress;
  }

  async listWorkflowJobs(_repo: RepoRef, runId: number): Promise<Job[]> {
    return this.jobs.get(runId) ?? [];
  }

  async listWorkflowFiles(_repo: RepoRef, _ref: string): Promise<WorkflowFile[]> {
    return this.files;
  }

  async upsertCheckRun(input: CheckRunInput): Promise<void> {
    const index = this.checks.findIndex((check) => check.name === input.name && check.headSha === input.headSha);
    if (index >= 0) this.checks[index] = input;
    else this.checks.push(input);
  }
}
