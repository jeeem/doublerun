import type { CheckRunInput, Finding, LeftoverName } from "./types.ts";

export function groupFindings(findings: Finding[]): Map<LeftoverName, Finding[]> {
  const grouped = new Map<LeftoverName, Finding[]>();
  for (const finding of findings) {
    const list = grouped.get(finding.name);
    if (list) list.push(finding);
    else grouped.set(finding.name, [finding]);
  }
  return grouped;
}

export function renderFinding(finding: Finding): string {
  const lines = [`### ${finding.title}`, "", finding.summary, "", finding.details];
  if (finding.evidence.length > 0) {
    lines.push("", "Evidence:", ...finding.evidence.map((item) => `- ${item}`));
  }
  if (finding.wastedMinutes != null) {
    lines.push("", `Estimated wasted minutes: ${finding.wastedMinutes}`);
  }
  return lines.join("\n");
}

export function renderCheckText(findings: Finding[]): string {
  return findings.map(renderFinding).join("\n\n");
}

export function checkConclusion(findings: Finding[]): "success" | "failure" {
  return findings.length > 0 ? "failure" : "success";
}

export function buildCheckRuns(headSha: string, owner: string, repo: string, findings: Finding[]): CheckRunInput[] {
  const grouped = groupFindings(findings);
  const checks: CheckRunInput[] = [];

  const doubleRuns = grouped.get("DoubleRun") ?? [];
  checks.push({
    owner,
    repo,
    name: "DoubleRun",
    headSha,
    conclusion: checkConclusion(doubleRuns),
    title: doubleRuns.length > 0 ? "Same workflow ran twice for this commit" : "No double workflow run found",
    summary:
      doubleRuns.length > 0
        ? "One commit started the same workflow from both push and pull_request."
        : "This commit did not start the same workflow from both push and pull_request.",
    text: doubleRuns.length > 0 ? renderCheckText(doubleRuns) : "DoubleRun found no duplicate push and pull_request runs.",
  });

  for (const [name, group] of grouped) {
    if (name === "DoubleRun") continue;
    checks.push({
      owner,
      repo,
      name,
      headSha,
      conclusion: "failure",
      title: group[0]?.title ?? name,
      summary: group.map((finding) => finding.summary).join(" "),
      text: renderCheckText(group),
    });
  }

  return checks;
}

export function formatScanReport(findings: Finding[]): string {
  if (findings.length === 0) return "No leftover workflow habits found.";
  return renderCheckText(findings);
}
