import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { detectDoubleRuns, detectStaleRuns } from "../src/detect/doublerun.ts";
import type { WorkflowRun } from "../src/types.ts";
import { makeRun } from "./helpers.ts";

test("detects a same-SHA push and pull_request pair", async () => {
  const runs = JSON.parse(await readFile(new URL("../fixtures/runs/double.json", import.meta.url), "utf8")) as WorkflowRun[];
  const findings = detectDoubleRuns(runs);
  assert.equal(findings.length, 1);
  assert.equal(findings[0]?.name, "DoubleRun");
  assert.equal(findings[0]?.wastedMinutes, 8);
  assert.match(findings[0]?.title ?? "", /ran twice/);
});

test("does not flag a pull_request-only run", async () => {
  const runs = JSON.parse(await readFile(new URL("../fixtures/runs/single.json", import.meta.url), "utf8")) as WorkflowRun[];
  assert.deepEqual(detectDoubleRuns(runs), []);
});

test("ignores fork runs, reruns, different workflows, and distant starts", () => {
  const push = makeRun({ id: 1, event: "push" });
  const fork = makeRun({
    id: 2,
    event: "pull_request",
    headRepositoryFullName: "contributor/app",
  });
  const rerun = makeRun({ id: 3, event: "pull_request", runAttempt: 2 });
  const otherWorkflow = makeRun({ id: 4, event: "pull_request", workflowId: 10 });
  const late = makeRun({
    id: 5,
    event: "pull_request",
    runStartedAt: "2026-12-21T12:00:00Z",
    createdAt: "2026-12-21T12:00:00Z",
  });

  assert.deepEqual(detectDoubleRuns([push, fork]), []);
  assert.deepEqual(detectDoubleRuns([push, rerun]), []);
  assert.deepEqual(detectDoubleRuns([push, otherWorkflow]), []);
  assert.deepEqual(detectDoubleRuns([push, late]), []);
});

test("requires overlapping job names when both runs have jobs", () => {
  const push = makeRun({
    id: 1,
    event: "push",
    jobs: [{ id: 1, name: "lint", status: "completed", conclusion: "success", startedAt: "2026-12-21T10:00:00Z", completedAt: "2026-12-21T10:02:00Z" }],
  });
  const pull = makeRun({
    id: 2,
    event: "pull_request",
    jobs: [{ id: 2, name: "test", status: "completed", conclusion: "success", startedAt: "2026-12-21T10:00:00Z", completedAt: "2026-12-21T10:05:00Z" }],
  });
  assert.deepEqual(detectDoubleRuns([push, pull]), []);
});

test("detects a stale in-progress run after a newer pull request commit", () => {
  const current = makeRun({
    id: 20,
    event: "pull_request",
    headSha: "cccccccccccccccccccccccccccccccccccccccc",
    pullRequests: [{ number: 12 }],
  });
  const stale = makeRun({
    id: 19,
    event: "pull_request",
    status: "in_progress",
    conclusion: null,
    pullRequests: [{ number: 12 }],
  });
  const findings = detectStaleRuns([current], [stale]);
  assert.equal(findings.length, 1);
  assert.equal(findings[0]?.name, "StaleRun");
});
