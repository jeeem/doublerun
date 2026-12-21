import type { Job, WorkflowRun } from "./types.ts";

export function parseTime(value: string | null | undefined): number | null {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

export function durationMinutes(startedAt: string | null, endedAt: string | null): number | null {
  const start = parseTime(startedAt);
  const end = parseTime(endedAt);
  if (start == null || end == null || end < start) return null;
  return Math.max(1, Math.ceil((end - start) / 60_000));
}

export function jobBillableMinutes(job: Job): number | null {
  return durationMinutes(job.startedAt, job.completedAt);
}

export function runBillableMinutes(run: WorkflowRun): number | null {
  if (run.jobs && run.jobs.length > 0) {
    const minutes = run.jobs
      .map(jobBillableMinutes)
      .filter((value): value is number => value != null);
    if (minutes.length === 0) return null;
    return minutes.reduce((sum, value) => sum + value, 0);
  }
  if (run.status !== "completed") return null;
  return durationMinutes(run.runStartedAt || run.createdAt, run.updatedAt);
}

export function wastedMinutesForPair(a: WorkflowRun, b: WorkflowRun): number | undefined {
  const left = runBillableMinutes(a);
  const right = runBillableMinutes(b);
  if (left == null && right == null) return undefined;
  if (left == null) return right ?? undefined;
  if (right == null) return left;
  return Math.min(left, right);
}

export function startedAtMs(run: WorkflowRun): number {
  return parseTime(run.runStartedAt) ?? parseTime(run.createdAt) ?? 0;
}
