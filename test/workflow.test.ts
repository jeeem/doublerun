import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { scanWorkflowFile } from "../src/detect/workflow.ts";

async function scanFixture(name: string) {
  const path = `.github/workflows/${name}`;
  const content = await readFile(new URL(`../fixtures/workflows/${name}`, import.meta.url), "utf8");
  return scanWorkflowFile({ path, content });
}

test("flags the classic push plus pull_request leftover", async () => {
  const findings = await scanFixture("double-trigger.yml");
  assert.equal(findings.some((finding) => finding.name === "DoubleRun"), true);
  assert.equal(findings.some((finding) => finding.name === "StaleRun"), true);
  assert.equal(findings.some((finding) => finding.name === "DraftBurn"), true);
});

test("does not flag the usual YAML fix", async () => {
  const findings = await scanFixture("fixed.yml");
  assert.deepEqual(
    findings.map((finding) => finding.name),
    [],
  );
});

test("flags the rest of the tight leftover set", async () => {
  const findings = [...(await scanFixture("leftovers.yml")), ...(await scanFixture("blank-group.yml"))];
  const names = new Set(findings.map((finding) => finding.name));
  for (const name of ["DoubleRun", "StaleRun", "HangJob", "BlankGroup", "CronStack", "AlwaysStay", "ColdCache", "DraftBurn"]) {
    assert.equal(names.has(name as (typeof findings)[number]["name"]), true, name);
  }
});

test("does not treat tag-only push as DoubleRun", () => {
  const findings = scanWorkflowFile({
    path: ".github/workflows/release.yml",
    content: `
on:
  push:
    tags: ["v*"]
  pull_request:
jobs:
  release:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    if: github.event.pull_request.draft == false
    steps:
      - run: echo release
`,
  });
  assert.equal(findings.some((finding) => finding.name === "DoubleRun"), false);
});
