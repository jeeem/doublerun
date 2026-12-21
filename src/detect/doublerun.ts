import { startedAtMs, wastedMinutesForPair } from "../minutes.ts";
import {
  DEFAULT_DOUBLE_RUN_WINDOW_MS,
  type Finding,
  type Job,
  type WorkflowRun,
} from "../types.ts";

const PULL_REQUEST_EVENTS = new Set(["pull_request", "pull_request_target"]);

export type DoubleRunOptions = {
  windowMs?: number;
};

export function isPullRequestEvent(event: string): boolean {
  return PULL_REQUEST_EVENTS.has(event);
}

export function isFirstAttempt(run: WorkflowRun): boolean {
  return run.runAttempt <= 1;
}

export function isSameRepoRun(run: WorkflowRun): boolean {
  if (!run.headRepositoryFullName || !run.repositoryFullName) return true;
  return run.headRepositoryFullName === run.repositoryFullName;
}

export function overlappingJobNames(left: Job[] | undefined, right: Job[] | undefined): string[] {
  if (!left || !right || left.length === 0 || right.length === 0) return [];
  const rightNames = new Set(right.map((job) => job.name));
  return [...new Set(left.map((job) => job.name).filter((name) => rightNames.has(name)))];
}

function workflowKey(run: WorkflowRun): string {
  return `${run.workflowId}:${run.headSha}`;
}

function pairKey(pushRun: WorkflowRun, pullRun: WorkflowRun): string {
  return `${workflowKey(pushRun)}:${Math.min(pushRun.id, pullRun.id)}:${Math.max(pushRun.id, pullRun.id)}`;
}

export function detectDoubleRuns(
  runs: WorkflowRun[],
  options: DoubleRunOptions = {},
): Finding[] {
  const windowMs = options.windowMs ?? DEFAULT_DOUBLE_RUN_WINDOW_MS;
  const eligible = runs.filter(
    (run) => isFirstAttempt(run) && isSameRepoRun(run) && (run.event === "push" || isPullRequestEvent(run.event)),
  );

  const groups = new Map<string, WorkflowRun[]>();
  for (const run of eligible) {
    const key = workflowKey(run);
    const group = groups.get(key);
    if (group) group.push(run);
    else groups.set(key, [run]);
  }

  const findings: Finding[] = [];
  const seen = new Set<string>();

  for (const group of groups.values()) {
    const pushRuns = group.filter((run) => run.event === "push");
    const pullRuns = group.filter((run) => isPullRequestEvent(run.event));
    for (const pushRun of pushRuns) {
      for (const pullRun of pullRuns) {
        const delta = Math.abs(startedAtMs(pushRun) - startedAtMs(pullRun));
        if (delta > windowMs) continue;

        const overlap = overlappingJobNames(pushRun.jobs, pullRun.jobs);
        if (pushRun.jobs && pullRun.jobs && pushRun.jobs.length > 0 && pullRun.jobs.length > 0 && overlap.length === 0) {
          continue;
        }

        const key = pairKey(pushRun, pullRun);
        if (seen.has(key)) continue;
        seen.add(key);

        const wastedMinutes = wastedMinutesForPair(pushRun, pullRun);
        const workflowName = pushRun.name || pullRun.name;
        const evidence = [
          `push run ${pushRun.id} (${pushRun.htmlUrl})`,
          `${pullRun.event} run ${pullRun.id} (${pullRun.htmlUrl})`,
        ];
        if (overlap.length > 0) {
          evidence.push(`overlapping jobs: ${overlap.join(", ")}`);
        }

        findings.push({
          name: "DoubleRun",
          title: `${workflowName} ran twice for ${pushRun.headSha.slice(0, 7)}`,
          summary: `The same workflow started from both push and ${pullRun.event} for one commit.`,
          details: [
            `Workflow: ${workflowName}`,
            `Path: ${pushRun.path || pullRun.path}`,
            `Commit: ${pushRun.headSha}`,
            `Branch: ${pushRun.headBranch || pullRun.headBranch}`,
            wastedMinutes != null ? `Estimated wasted minutes: ${wastedMinutes}` : "Estimated wasted minutes: still running",
            "",
            "Usual fix:",
            "```yaml",
            "on:",
            "  pull_request:",
            "  push:",
            "    branches: [main]",
            "```",
          ].join("\n"),
          workflowPath: pushRun.path || pullRun.path,
          workflowName,
          headSha: pushRun.headSha,
          wastedMinutes,
          evidence,
        });
      }
    }
  }

  return findings;
}

export function detectStaleRuns(
  currentRuns: WorkflowRun[],
  inProgressRuns: WorkflowRun[],
): Finding[] {
  const findings: Finding[] = [];
  const currentPullRuns = currentRuns.filter(
    (run) => isPullRequestEvent(run.event) && isFirstAttempt(run) && isSameRepoRun(run),
  );

  for (const current of currentPullRuns) {
    const stale = inProgressRuns.filter((older) => {
      if (older.id === current.id) return false;
      if (!isPullRequestEvent(older.event) || !isSameRepoRun(older)) return false;
      if (older.workflowId !== current.workflowId) return false;
      if (older.headSha === current.headSha) return false;
      if (older.status === "completed") return false;
      const sameBranch = older.headBranch && older.headBranch === current.headBranch;
      const samePr = older.pullRequests.some((pr) =>
        current.pullRequests.some((currentPr) => currentPr.number === pr.number),
      );
      return Boolean(sameBranch || samePr);
    });

    if (stale.length === 0) continue;

    const wastedMinutes = stale
      .map((run) => runBillableOrUndefined(run))
      .filter((value): value is number => value != null)
      .reduce((sum, value) => sum + value, 0);

    findings.push({
      name: "StaleRun",
      title: `${current.name} is still running an older pull request commit`,
      summary: "A newer pull request commit started while the previous run was still in progress.",
      details: [
        `Workflow: ${current.name}`,
        `Current commit: ${current.headSha}`,
        ...stale.map((run) => `Stale run ${run.id} for ${run.headSha} (${run.htmlUrl})`),
        "",
        "Usual fix:",
        "```yaml",
        "concurrency:",
        "  group: ${{ github.workflow }}-${{ github.event.pull_request.number || github.ref }}",
        "  cancel-in-progress: true",
        "```",
      ].join("\n"),
      workflowPath: current.path,
      workflowName: current.name,
      headSha: current.headSha,
      wastedMinutes: wastedMinutes > 0 ? wastedMinutes : undefined,
      evidence: stale.map((run) => `in-progress run ${run.id} sha ${run.headSha}`),
    });
  }

  return findings;
}

function runBillableOrUndefined(run: WorkflowRun): number | undefined {
  const started = startedAtMs(run);
  if (!started) return undefined;
  const end = Date.now();
  return Math.max(1, Math.ceil((end - started) / 60_000));
}
