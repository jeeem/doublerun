import { detectDoubleRuns, detectStaleRuns, scanWorkflowFiles } from "./detect/index.ts";
import { buildCheckRuns } from "./report.ts";
import type { Finding, GitHubClient, RepoRef, WorkflowRun } from "./types.ts";

export type HandleResult = {
  findings: Finding[];
  checksPosted: string[];
};

export type PullRequestPayload = {
  repository: { name: string; owner: { login: string } };
  pull_request: { head: { sha: string }; draft?: boolean };
};

export type WorkflowRunPayload = {
  repository: { name: string; owner: { login: string } };
  workflow_run: { head_sha: string; event: string };
};

function repoFromPayload(payload: { repository: { name: string; owner: { login: string } } }): RepoRef {
  return {
    owner: payload.repository.owner.login,
    repo: payload.repository.name,
  };
}

async function withJobs(client: GitHubClient, repo: RepoRef, runs: WorkflowRun[]): Promise<WorkflowRun[]> {
  const loaded: WorkflowRun[] = [];
  for (const run of runs) {
    try {
      const jobs = await client.listWorkflowJobs(repo, run.id);
      loaded.push({ ...run, jobs });
    } catch {
      loaded.push(run);
    }
  }
  return loaded;
}

async function collectFindings(
  client: GitHubClient,
  repo: RepoRef,
  headSha: string,
): Promise<Finding[]> {
  const [runs, files, inProgress] = await Promise.all([
    client.listWorkflowRuns(repo, headSha),
    client.listWorkflowFiles(repo, headSha),
    client.listInProgressRuns(repo),
  ]);

  const candidateRuns = runs.filter((run) => run.event === "push" || run.event === "pull_request" || run.event === "pull_request_target");
  const runsWithJobs = candidateRuns.length >= 2 ? await withJobs(client, repo, candidateRuns) : candidateRuns;

  return [
    ...detectDoubleRuns(runsWithJobs),
    ...detectStaleRuns(runsWithJobs, inProgress),
    ...scanWorkflowFiles(files),
  ];
}

async function postChecks(
  client: GitHubClient,
  repo: RepoRef,
  headSha: string,
  findings: Finding[],
): Promise<string[]> {
  const checks = buildCheckRuns(headSha, repo.owner, repo.repo, findings);
  for (const check of checks) {
    await client.upsertCheckRun(check);
  }
  return checks.map((check) => check.name);
}

export async function handleCommit(
  client: GitHubClient,
  repo: RepoRef,
  headSha: string,
): Promise<HandleResult> {
  const findings = await collectFindings(client, repo, headSha);
  const checksPosted = await postChecks(client, repo, headSha, findings);
  return { findings, checksPosted };
}

export async function handlePullRequest(
  client: GitHubClient,
  payload: PullRequestPayload,
): Promise<HandleResult> {
  return handleCommit(client, repoFromPayload(payload), payload.pull_request.head.sha);
}

export async function handleWorkflowRun(
  client: GitHubClient,
  payload: WorkflowRunPayload,
): Promise<HandleResult> {
  return handleCommit(client, repoFromPayload(payload), payload.workflow_run.head_sha);
}

export function shouldHandleWorkflowRun(event: string): boolean {
  return event === "push" || event === "pull_request" || event === "pull_request_target";
}
