export const LEFTOVER_NAMES = [
  "DoubleRun",
  "StaleRun",
  "HangJob",
  "BlankGroup",
  "CronStack",
  "AlwaysStay",
  "ColdCache",
  "DraftBurn",
] as const;

export type LeftoverName = (typeof LEFTOVER_NAMES)[number];

export type RepoRef = {
  owner: string;
  repo: string;
};

export type PullRequestRef = {
  number: number;
  headSha?: string;
};

export type WorkflowRun = {
  id: number;
  name: string;
  workflowId: number;
  path: string;
  event: string;
  headSha: string;
  headBranch: string;
  status: string;
  conclusion: string | null;
  createdAt: string;
  runStartedAt: string;
  updatedAt: string;
  runAttempt: number;
  htmlUrl: string;
  headRepositoryFullName?: string;
  repositoryFullName?: string;
  pullRequests: PullRequestRef[];
  jobs?: Job[];
};

export type Job = {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
  startedAt: string | null;
  completedAt: string | null;
};

export type WorkflowFile = {
  path: string;
  content: string;
};

export type Finding = {
  name: LeftoverName;
  title: string;
  summary: string;
  details: string;
  workflowPath?: string;
  workflowName?: string;
  headSha?: string;
  wastedMinutes?: number;
  evidence: string[];
};

export type CheckRunInput = {
  owner: string;
  repo: string;
  name: string;
  headSha: string;
  conclusion: "success" | "failure" | "neutral";
  title: string;
  summary: string;
  text: string;
};

export type GitHubClient = {
  listWorkflowRuns(repo: RepoRef, headSha: string): Promise<WorkflowRun[]>;
  listInProgressRuns(repo: RepoRef): Promise<WorkflowRun[]>;
  listWorkflowJobs(repo: RepoRef, runId: number): Promise<Job[]>;
  listWorkflowFiles(repo: RepoRef, ref: string): Promise<WorkflowFile[]>;
  upsertCheckRun(input: CheckRunInput): Promise<void>;
};

export const DEFAULT_DOUBLE_RUN_WINDOW_MS = 30 * 60 * 1000;
export const DEFAULT_BRANCH_NAMES = ["main", "master"] as const;
