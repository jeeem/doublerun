import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { detectDoubleRuns, scanWorkflowFiles } from "./detect/index.ts";
import { formatScanReport } from "./report.ts";
import type { WorkflowFile, WorkflowRun } from "./types.ts";

async function readJson<T>(filePath: string): Promise<T> {
  return JSON.parse(await readFile(filePath, "utf8")) as T;
}

async function loadWorkflowFiles(target: string): Promise<WorkflowFile[]> {
  const info = await stat(target);
  if (info.isFile()) {
    return [{ path: target, content: await readFile(target, "utf8") }];
  }
  const names = await readdir(target);
  const files: WorkflowFile[] = [];
  for (const name of names) {
    if (!name.endsWith(".yml") && !name.endsWith(".yaml")) continue;
    const filePath = path.join(target, name);
    files.push({ path: filePath, content: await readFile(filePath, "utf8") });
  }
  return files;
}

function usage(): never {
  process.stderr.write("Usage:\n  node src/cli.ts runs <runs.json>\n  node src/cli.ts workflows <file-or-dir>\n");
  process.exit(2);
}

async function main(argv: string[]): Promise<void> {
  const [command, target] = argv;
  if (!command || !target) usage();

  if (command === "runs") {
    const runs = await readJson<WorkflowRun[]>(target);
    process.stdout.write(`${formatScanReport(detectDoubleRuns(runs))}\n`);
    return;
  }

  if (command === "workflows") {
    const files = await loadWorkflowFiles(target);
    process.stdout.write(`${formatScanReport(scanWorkflowFiles(files))}\n`);
    return;
  }

  usage();
}

await main(process.argv.slice(2));
