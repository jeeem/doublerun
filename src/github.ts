import type {
  CheckRunInput,
  GitHubClient,
  Job,
  RepoRef,
  WorkflowFile,
  WorkflowRun,
} from "./types.ts";

type AnyOctokit = {
  paginate: (method: unknown, params: Record<string, unknown>) => Promise<unknown[]>;
  rest: {
    actions: {
      listWorkflowRunsForRepo: unknown;
      listJobsForWorkflowRun: unknown;
    };
    repos: {
      getContent: (params: Record<string, unknown>) => Promise<{ data: unknown }>;
    };
    checks: {
      listForRef: (params: Record<string, unknown>) => Promise<{ data: { check_runs: Array<{ id: number; name: string }> } }>;
      create: (params: Record<string, unknown>) => Promise<unknown>;
      update: (params: Record<string, unknown>) => Promise<unknown>;
    };
  };
};

type ApiRun = {
  id: number;
  name: string | null;
  workflow_id: number;
  path: string;
  event: string;
  head_sha: string;
  head_branch: string | null;
  status: string | null;
  conclusion: string | null;
  created_at: string;
  run_started_at?: string;
  updated_at: string;
  run_attempt?: number;
  html_url: string;
  head_repository?: { full_name?: string } | null;
  repository?: { full_name?: string } | null;
  pull_requests?: Array<{ number: number; head?: { sha?: string } }> | null;
};

type ApiJob = {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
  started_at: string | null;
  completed_at: string | null;
};

type ContentFile = {
  type: string;
  path: string;
  name: string;
  content?: string;
  encoding?: string;
};

function mapRun(run: ApiRun): WorkflowRun {
  return {
    id: run.id,
    name: run.name ?? "",
    workflowId: run.workflow_id,
    path: run.path,
    event: run.event,
    headSha: run.head_sha,
    headBranch: run.head_branch ?? "",
    status: run.status ?? "",
    conclusion: run.conclusion,
    createdAt: run.created_at,
    runStartedAt: run.run_started_at ?? run.created_at,
    updatedAt: run.updated_at,
    runAttempt: run.run_attempt ?? 1,
    htmlUrl: run.html_url,
    headRepositoryFullName: run.head_repository?.full_name,
    repositoryFullName: run.repository?.full_name,
    pullRequests: (run.pull_requests ?? []).map((pr) => ({
      number: pr.number,
      headSha: pr.head?.sha,
    })),
  };
}

function mapJob(job: ApiJob): Job {
  return {
    id: job.id,
    name: job.name,
    status: job.status,
    conclusion: job.conclusion,
    startedAt: job.started_at,
    completedAt: job.completed_at,
  };
}

function decodeContent(file: ContentFile): string {
  if (!file.content) return "";
  if (file.encoding === "base64") {
    return Buffer.from(file.content, "base64").toString("utf8");
  }
  return file.content;
}

export function createGitHubClient(octokit: AnyOctokit): GitHubClient {
  return {
    async listWorkflowRuns(repo: RepoRef, headSha: string): Promise<WorkflowRun[]> {
      const runs = (await octokit.paginate(octokit.rest.actions.listWorkflowRunsForRepo, {
        owner: repo.owner,
        repo: repo.repo,
        head_sha: headSha,
        per_page: 100,
      })) as ApiRun[];
      return runs.map(mapRun);
    },

    async listInProgressRuns(repo: RepoRef): Promise<WorkflowRun[]> {
      const runs = (await octokit.paginate(octokit.rest.actions.listWorkflowRunsForRepo, {
        owner: repo.owner,
        repo: repo.repo,
        status: "in_progress",
        per_page: 100,
      })) as ApiRun[];
      return runs.map(mapRun);
    },

    async listWorkflowJobs(repo: RepoRef, runId: number): Promise<Job[]> {
      const jobs = (await octokit.paginate(octokit.rest.actions.listJobsForWorkflowRun, {
        owner: repo.owner,
        repo: repo.repo,
        run_id: runId,
        per_page: 100,
      })) as ApiJob[];
      return jobs.map(mapJob);
    },

    async listWorkflowFiles(repo: RepoRef, ref: string): Promise<WorkflowFile[]> {
      let listing: unknown;
      try {
        const response = await octokit.rest.repos.getContent({
          owner: repo.owner,
          repo: repo.repo,
          path: ".github/workflows",
          ref,
        });
        listing = response.data;
      } catch {
        return [];
      }

      const entries = Array.isArray(listing) ? (listing as ContentFile[]) : [];
      const files: WorkflowFile[] = [];
      for (const entry of entries) {
        if (entry.type !== "file") continue;
        if (!entry.name.endsWith(".yml") && !entry.name.endsWith(".yaml")) continue;
        const response = await octokit.rest.repos.getContent({
          owner: repo.owner,
          repo: repo.repo,
          path: entry.path,
          ref,
        });
        const file = response.data as ContentFile;
        files.push({ path: entry.path, content: decodeContent(file) });
      }
      return files;
    },

    async upsertCheckRun(input: CheckRunInput): Promise<void> {
      const existing = await octokit.rest.checks.listForRef({
        owner: input.owner,
        repo: input.repo,
        ref: input.headSha,
        check_name: input.name,
        per_page: 100,
      });
      const current = existing.data.check_runs.find((check) => check.name === input.name);
      const body = {
        owner: input.owner,
        repo: input.repo,
        name: input.name,
        head_sha: input.headSha,
        status: "completed" as const,
        conclusion: input.conclusion,
        output: {
          title: input.title,
          summary: input.summary,
          text: input.text,
        },
      };
      if (current) {
        await octokit.rest.checks.update({
          ...body,
          check_run_id: current.id,
        });
        return;
      }
      await octokit.rest.checks.create(body);
    },
  };
}
