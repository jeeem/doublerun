# DoubleRun

DoubleRun is a GitHub App that finds GitHub Actions minutes wasted by leftover workflow habits, then reports them on the next run.

The first check is the namesake: one pull-request commit starts the same workflow twice because the workflow listens to both `push` and `pull_request`.

Public repositories are free. Private repositories stay free until the App has about 100 installations, then a paid private tier.

## The DoubleRun case

A maintainer notices the same CI job running twice on one pull request. They search `github actions workflow runs twice` and install the App.

Typical leftover:

```yaml
on:
  push:
  pull_request:
```

A push to a same-repo pull request fires both events for one commit. The job runs twice, minutes double, Checks fill with duplicates, and comments, artifacts, or deploys can run twice.

The usual YAML fix is `pull_request` for pull requests, and `push` only on `main`. DoubleRun is the named check that catches the leftover double trigger after that habit is supposed to be gone.

## Tight utility set

Each item is a named leftover. The App comments or fails on the next run, then reports minutes saved after the fix.

1. **DoubleRun** — one PR commit starts the same workflow from both `push` and `pull_request`.
2. **StaleRun** — a new PR commit lands and the old run keeps going because `cancel-in-progress` is off.
3. **HangJob** — a job has no `timeout-minutes`, so a stuck test can burn the 6-hour default.
4. **BlankGroup** — a concurrency group keyed on `pull_request.number` goes empty on `push`, so unrelated runs share one group or cancel each other.
5. **CronStack** — a scheduled workflow lasts longer than its cron interval and has no concurrency group.
6. **AlwaysStay** — `if: always()` jobs keep running after the workflow is cancelled.
7. **ColdCache** — CI never restores a lockfile cache, so every run reinstalls from scratch.
8. **DraftBurn** — draft pull requests still run full CI on every push.

## Local scan

Detection runs locally from fixtures. No GitHub App registration is required for this.

```bash
npm install
npm test
npm run scan -- runs fixtures/runs/double.json
npm run scan -- workflows fixtures/workflows
```

`npm run scan -- workflows fixtures/workflows/fixed.yml` should report no leftovers.

## GitHub App

The webhook server is in `src/server.ts`. `app.yml` is the later registration manifest.

Permissions stay narrow: metadata read, contents read, actions read, checks write, pull requests read. There is no telemetry.

Do not register the App, create a Marketplace listing, or buy a domain until that is asked for.

After registration, copy `.env.example` and run `npm start`. The App listens for `pull_request` and `workflow_run`, then writes named checks on the commit.

## List and wait

The plan is to list DoubleRun on GitHub Marketplace and wait. There are no warm intros and no existing audience.

The first listing should stay findable as DoubleRun / wasted minutes. Install is one click, permissions stay narrow, and the first value should show up on the next pull request or push.

GitHub Marketplace paid listings require installations. GitHub keeps 5%. Payouts under $500/month do not go out.
