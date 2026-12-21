import { parse } from "yaml";
import { DEFAULT_BRANCH_NAMES, type Finding, type WorkflowFile } from "../types.ts";

type Dict = Record<string, unknown>;

const INSTALL_MARKERS = [
  "npm ci",
  "npm install",
  "npm i",
  "yarn install",
  "yarn --frozen-lockfile",
  "pnpm install",
  "pnpm i",
  "pip install",
  "poetry install",
  "bundle install",
  "go mod download",
  "cargo fetch",
  "composer install",
];

const CACHE_MARKERS = [
  "actions/cache",
  "Swatinem/rust-cache",
  "gradle/actions/setup-gradle",
];

export function parseWorkflowYaml(content: string): Dict | null {
  try {
    const parsed = parse(content);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return parsed as Dict;
  } catch {
    return null;
  }
}

function asDict(value: unknown): Dict | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Dict;
}

function asStringArray(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

function triggerMap(onValue: unknown): Dict {
  if (typeof onValue === "string") return { [onValue]: null };
  if (Array.isArray(onValue)) {
    const mapped: Dict = {};
    for (const item of onValue) {
      if (typeof item === "string") mapped[item] = null;
    }
    return mapped;
  }
  return asDict(onValue) ?? {};
}

function hasTrigger(triggers: Dict, name: string): boolean {
  return Object.prototype.hasOwnProperty.call(triggers, name);
}

function pushFilter(triggers: Dict): Dict | null {
  if (!hasTrigger(triggers, "push")) return null;
  return asDict(triggers.push);
}

function hasPullRequestTrigger(triggers: Dict): boolean {
  return hasTrigger(triggers, "pull_request") || hasTrigger(triggers, "pull_request_target");
}

function branchListIsDefaultOnly(branches: string[]): boolean {
  if (branches.length === 0) return false;
  return branches.every((branch) =>
    (DEFAULT_BRANCH_NAMES as readonly string[]).includes(branch.replace(/^refs\/heads\//, "")),
  );
}

export function pushCanFireOnPullRequestBranch(triggers: Dict): boolean {
  const push = pushFilter(triggers);
  if (!hasTrigger(triggers, "push")) return false;
  if (push == null) return true;

  const tags = asStringArray(push.tags);
  const branches = asStringArray(push.branches);
  const branchesIgnore = asStringArray(push["branches-ignore"]);

  if (tags.length > 0 && branches.length === 0 && branchesIgnore.length === 0) {
    return false;
  }
  if (branchListIsDefaultOnly(branches)) return false;
  return true;
}

function jobsOf(doc: Dict): Array<{ id: string; job: Dict }> {
  const jobs = asDict(doc.jobs);
  if (!jobs) return [];
  return Object.entries(jobs)
    .map(([id, value]) => {
      const job = asDict(value);
      return job ? { id, job } : null;
    })
    .filter((item): item is { id: string; job: Dict } => item != null);
}

function jobIf(job: Dict): string {
  return typeof job.if === "string" ? job.if : "";
}

function includesAlways(condition: string): boolean {
  const normalized = condition.replace(/\s+/g, "");
  return (
    normalized === "always()" ||
    normalized === "${{always()}}" ||
    normalized.includes("always()")
  );
}

function skipsDrafts(condition: string): boolean {
  const normalized = condition.replace(/\s+/g, "").toLowerCase();
  return (
    normalized.includes("github.event.pull_request.draft==false") ||
    normalized.includes("github.event.pull_request.draft!=true") ||
    normalized.includes("!github.event.pull_request.draft")
  );
}

function pullRequestTypes(triggers: Dict): string[] {
  const filter = asDict(triggers.pull_request) ?? asDict(triggers.pull_request_target);
  if (!filter) return [];
  return asStringArray(filter.types);
}

function defaultPullRequestTypesRunOnDrafts(types: string[]): boolean {
  if (types.length === 0) return true;
  return types.some((type) => type === "opened" || type === "synchronize" || type === "reopened");
}

function concurrencyGroup(doc: Dict): { group: string; cancelInProgress: boolean } | null {
  const concurrency = doc.concurrency;
  if (typeof concurrency === "string") {
    return { group: concurrency, cancelInProgress: false };
  }
  const dict = asDict(concurrency);
  if (!dict) return null;
  return {
    group: typeof dict.group === "string" ? dict.group : "",
    cancelInProgress: dict["cancel-in-progress"] === true,
  };
}

function scheduleCrons(triggers: Dict): string[] {
  const schedule = triggers.schedule;
  if (!Array.isArray(schedule)) return [];
  return schedule
    .map((item) => asDict(item)?.cron)
    .filter((cron): cron is string => typeof cron === "string");
}

function workflowMentions(content: string, markers: string[]): boolean {
  const lower = content.toLowerCase();
  return markers.some((marker) => lower.includes(marker.toLowerCase()));
}

function setupActionHasCache(content: string): boolean {
  return /actions\/setup-(node|python|go|java)@[\s\S]{0,500}cache\s*:/i.test(content);
}

function finding(
  name: Finding["name"],
  path: string,
  title: string,
  summary: string,
  details: string,
  evidence: string[],
): Finding {
  return {
    name,
    title,
    summary,
    details,
    workflowPath: path,
    evidence,
  };
}

export function scanWorkflowFile(file: WorkflowFile): Finding[] {
  const doc = parseWorkflowYaml(file.content);
  if (!doc) return [];

  const findings: Finding[] = [];
  const triggers = triggerMap(doc.on);
  const jobs = jobsOf(doc);
  const concurrency = concurrencyGroup(doc);
  const path = file.path;

  if (hasTrigger(triggers, "push") && hasPullRequestTrigger(triggers) && pushCanFireOnPullRequestBranch(triggers)) {
    findings.push(
      finding(
        "DoubleRun",
        path,
        `${path} listens to both push and pull_request`,
        "A same-repo pull request push can start this workflow twice for one commit.",
        [
          "This workflow triggers on `push` without limiting branches to `main`, and also on `pull_request`.",
          "",
          "Usual fix:",
          "```yaml",
          "on:",
          "  pull_request:",
          "  push:",
          "    branches: [main]",
          "```",
        ].join("\n"),
        ["workflow trigger leftover"],
      ),
    );
  }

  if (hasPullRequestTrigger(triggers) && !(concurrency && concurrency.cancelInProgress)) {
    findings.push(
      finding(
        "StaleRun",
        path,
        `${path} does not cancel in-progress pull request runs`,
        "A new pull request commit can leave the previous run burning minutes.",
        [
          "This workflow runs on pull requests and has no `concurrency.cancel-in-progress: true`.",
          "",
          "Usual fix:",
          "```yaml",
          "concurrency:",
          "  group: ${{ github.workflow }}-${{ github.event.pull_request.number || github.ref }}",
          "  cancel-in-progress: true",
          "```",
        ].join("\n"),
        ["missing cancel-in-progress"],
      ),
    );
  }

  const hangJobs = jobs.filter(({ job }) => job["timeout-minutes"] == null && (job["runs-on"] != null || job.uses != null));
  if (hangJobs.length > 0) {
    findings.push(
      finding(
        "HangJob",
        path,
        `${path} has jobs with no timeout-minutes`,
        "A stuck job can run until GitHub's 6-hour default timeout.",
        [
          `Jobs missing timeout-minutes: ${hangJobs.map(({ id }) => id).join(", ")}`,
          "",
          "Usual fix: set `timeout-minutes` on each job.",
        ].join("\n"),
        hangJobs.map(({ id }) => `job ${id} has no timeout-minutes`),
      ),
    );
  }

  const groupUsesPullRequestNumber = Boolean(
    concurrency && /github\.event\.pull_request\.number|github\.event\.number/.test(concurrency.group),
  );
  const groupHasPushFallback = Boolean(
    concurrency && /\|\|\s*github\.(ref|sha|workflow|run_id)/.test(concurrency.group),
  );
  if (concurrency && groupUsesPullRequestNumber && !groupHasPushFallback && hasTrigger(triggers, "push")) {
    findings.push(
      finding(
        "BlankGroup",
        path,
        `${path} keys concurrency on pull_request.number and also runs on push`,
        "On push, that pull request number is empty, so unrelated runs can share one group.",
        [
          `concurrency.group: ${concurrency.group}`,
          "",
          "Usual fix: include `github.ref` or `github.workflow` so the group stays unique on push.",
        ].join("\n"),
        ["concurrency group uses pull_request.number"],
      ),
    );
  }

  const crons = scheduleCrons(triggers);
  if (crons.length > 0 && !concurrency) {
    findings.push(
      finding(
        "CronStack",
        path,
        `${path} is scheduled and has no concurrency group`,
        "A scheduled run that lasts longer than its cron interval can overlap the next run.",
        [
          `schedule: ${crons.join(", ")}`,
          "",
          "Usual fix:",
          "```yaml",
          "concurrency:",
          "  group: ${{ github.workflow }}-schedule",
          "  cancel-in-progress: false",
          "```",
        ].join("\n"),
        crons.map((cron) => `cron ${cron}`),
      ),
    );
  }

  const alwaysJobs = jobs.filter(({ job }) => {
    if (includesAlways(jobIf(job))) return true;
    const steps = Array.isArray(job.steps) ? job.steps : [];
    return steps.some((step) => {
      const dict = asDict(step);
      return dict ? includesAlways(typeof dict.if === "string" ? dict.if : "") : false;
    });
  });
  if (alwaysJobs.length > 0) {
    findings.push(
      finding(
        "AlwaysStay",
        path,
        `${path} uses always() and can keep running after cancel`,
        "Cancelled workflows can still spend minutes in always() jobs or steps.",
        [
          `always() found in: ${alwaysJobs.map(({ id }) => id).join(", ")}`,
          "",
          "Usual fix: use `if: ${{ !cancelled() }}` when the work should stop with the workflow.",
        ].join("\n"),
        alwaysJobs.map(({ id }) => `job ${id} uses always()`),
      ),
    );
  }

  const installs = workflowMentions(file.content, INSTALL_MARKERS);
  const caches =
    workflowMentions(file.content, CACHE_MARKERS) ||
    setupActionHasCache(file.content) ||
    /cache:\s*(npm|yarn|pnpm|pip|pipenv|poetry|gradle|maven|sbt)/i.test(file.content);
  if (installs && !caches) {
    findings.push(
      finding(
        "ColdCache",
        path,
        `${path} installs dependencies without restoring a lockfile cache`,
        "Every run reinstalls from scratch and spends extra minutes.",
        [
          "This workflow installs packages and does not restore a dependency cache.",
          "",
          "Usual fix: restore a lockfile-keyed cache with `actions/cache` or `setup-node` `cache:`.",
        ].join("\n"),
        ["install without cache restore"],
      ),
    );
  }

  if (hasPullRequestTrigger(triggers) && defaultPullRequestTypesRunOnDrafts(pullRequestTypes(triggers))) {
    const jobConditions = jobs.map(({ job }) => jobIf(job));
    const allJobsSkipDrafts = jobs.length > 0 && jobConditions.every((condition) => skipsDrafts(condition));
    const fileSkipsDrafts = skipsDrafts(file.content);
    if (!allJobsSkipDrafts && !fileSkipsDrafts) {
      findings.push(
        finding(
          "DraftBurn",
          path,
          `${path} runs full CI on draft pull requests`,
          "Draft pull requests still start this workflow on every push.",
          [
            "This workflow runs on pull_request opened/synchronize and does not skip drafts.",
            "",
            "Usual fix:",
            "```yaml",
            "if: github.event.pull_request.draft == false",
            "```",
          ].join("\n"),
          ["draft pull requests are not skipped"],
        ),
      );
    }
  }

  return findings;
}

export function scanWorkflowFiles(files: WorkflowFile[]): Finding[] {
  return files.flatMap(scanWorkflowFile);
}

