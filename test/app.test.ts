import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { handleCommit } from "../src/app.ts";
import type { WorkflowRun } from "../src/types.ts";
import { MemoryGitHub } from "./helpers.ts";

test("posts a failing DoubleRun check when the same commit ran twice", async () => {
  const github = new MemoryGitHub();
  github.runs = JSON.parse(await readFile(new URL("../fixtures/runs/double.json", import.meta.url), "utf8")) as WorkflowRun[];
  github.files = [
    {
      path: ".github/workflows/ci.yml",
      content: await readFile(new URL("../fixtures/workflows/double-trigger.yml", import.meta.url), "utf8"),
    },
  ];

  const result = await handleCommit(github, { owner: "acme", repo: "app" }, "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
  const doubleCheck = github.checks.find((check) => check.name === "DoubleRun");

  assert.equal(result.findings.some((finding) => finding.name === "DoubleRun"), true);
  assert.equal(doubleCheck?.conclusion, "failure");
  assert.match(doubleCheck?.text ?? "", /push and pull_request/);
});

test("posts a passing DoubleRun check when only pull_request ran", async () => {
  const github = new MemoryGitHub();
  github.runs = JSON.parse(await readFile(new URL("../fixtures/runs/single.json", import.meta.url), "utf8")) as WorkflowRun[];
  github.files = [
    {
      path: ".github/workflows/ci.yml",
      content: await readFile(new URL("../fixtures/workflows/fixed.yml", import.meta.url), "utf8"),
    },
  ];

  await handleCommit(github, { owner: "acme", repo: "app" }, "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb");
  const doubleCheck = github.checks.find((check) => check.name === "DoubleRun");
  assert.equal(doubleCheck?.conclusion, "success");
  assert.equal(github.checks.some((check) => check.name === "HangJob"), false);
});
