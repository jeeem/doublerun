import assert from "node:assert/strict";
import { test } from "node:test";
import { buildCheckRuns } from "../src/report.ts";
import type { Finding } from "../src/types.ts";

test("always emits the DoubleRun check and extra leftover checks", () => {
  const findings: Finding[] = [
    {
      name: "HangJob",
      title: "jobs missing timeout",
      summary: "A stuck job can burn 6 hours.",
      details: "Set timeout-minutes.",
      evidence: ["job test"],
    },
  ];
  const checks = buildCheckRuns("abc", "acme", "app", findings);
  assert.equal(checks[0]?.name, "DoubleRun");
  assert.equal(checks[0]?.conclusion, "success");
  assert.equal(checks[1]?.name, "HangJob");
  assert.equal(checks[1]?.conclusion, "failure");
});
