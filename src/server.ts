import { createServer } from "node:http";
import { pathToFileURL } from "node:url";
import { App, createNodeMiddleware } from "@octokit/app";
import { handlePullRequest, handleWorkflowRun, shouldHandleWorkflowRun } from "./app.ts";
import { createGitHubClient } from "./github.ts";
import type { GitHubClient } from "./types.ts";

function clientFromOctokit(octokit: unknown): GitHubClient {
  return createGitHubClient(octokit as Parameters<typeof createGitHubClient>[0]);
}

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing ${name}. Copy .env.example and set App credentials after registration.`);
  }
  return value;
}

function readPrivateKey(): string {
  return requiredEnv("PRIVATE_KEY").replace(/\\n/g, "\n");
}

export function createDoubleRunApp(): App {
  return new App({
    appId: requiredEnv("APP_ID"),
    privateKey: readPrivateKey(),
    webhooks: {
      secret: requiredEnv("WEBHOOK_SECRET"),
    },
  });
}

export function startServer(port = Number(process.env.PORT ?? 3000)): void {
  const app = createDoubleRunApp();

  app.webhooks.on("pull_request.opened", async ({ octokit, payload }) => {
    await handlePullRequest(clientFromOctokit(octokit), payload);
  });
  app.webhooks.on("pull_request.synchronize", async ({ octokit, payload }) => {
    await handlePullRequest(clientFromOctokit(octokit), payload);
  });
  app.webhooks.on("pull_request.reopened", async ({ octokit, payload }) => {
    await handlePullRequest(clientFromOctokit(octokit), payload);
  });
  app.webhooks.on("workflow_run", async ({ octokit, payload }) => {
    if (!shouldHandleWorkflowRun(payload.workflow_run.event)) return;
    await handleWorkflowRun(clientFromOctokit(octokit), payload);
  });

  const middleware = createNodeMiddleware(app);
  createServer(async (req, res) => {
    if (req.url === "/health") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true, name: "doublerun" }));
      return;
    }
    if (await middleware(req, res)) return;
    res.writeHead(404);
    res.end("not found");
  }).listen(port, () => {
    process.stderr.write(`DoubleRun listening on ${port}\n`);
  });
}

const isDirectRun = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isDirectRun) {
  startServer();
}
