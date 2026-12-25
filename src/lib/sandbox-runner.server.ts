import {
  reserveAgentSandboxUsage,
  settleAgentSandboxUsage,
} from "@/lib/agent-usage.server";

export const SANDBOX_RUNNER_CONFIG = {
  region: "fra1",
  vcpus: 1,
  timeoutMs: 300_000,
  persistent: false,
  networkPolicy: "deny-all",
  maxFiles: 12,
  maxFileBytes: 65_536,
  maxTotalBytes: 262_144,
  maxOutputBytes: 16_384,
} as const;

export type SandboxInputFile = { path: string; content: string };
export type SandboxCheckResult = {
  path: string;
  command: "node --check" | "python3 -m py_compile";
  exitCode: number;
  stdout: string;
  stderr: string;
};
export type SandboxRunResult = {
  checks: SandboxCheckResult[];
  skipped: string[];
  durationMs: number;
  provisionedDurationMs: number | null;
  activeCpuDurationMs: number | null;
  networkTransferBytes: number | null;
};

const encoder = new TextEncoder();

export function validateSandboxFiles(files: SandboxInputFile[]) {
  if (!Array.isArray(files) || files.length < 1 || files.length > SANDBOX_RUNNER_CONFIG.maxFiles)
    return { ok: false as const, reason: "file_count" as const };

  const seen = new Set<string>();
  let totalBytes = 0;
  for (const file of files) {
    if (!file || typeof file.path !== "string" || typeof file.content !== "string")
      return { ok: false as const, reason: "invalid_file" as const };
    const path = file.path;
    const segments = path.split("/");
    const bytes = encoder.encode(file.content).byteLength;
    if (
      !path || path.startsWith("/") || path.includes("\\") || path.includes(":") ||
      /[\x00-\x1f\x7f]/.test(path) ||
      segments.some((segment) => !segment || segment === "." || segment === "..") ||
      seen.has(path) || bytes > SANDBOX_RUNNER_CONFIG.maxFileBytes
    ) return { ok: false as const, reason: "unsafe_path_or_file_size" as const };
    seen.add(path);
    totalBytes += bytes;
    if (totalBytes > SANDBOX_RUNNER_CONFIG.maxTotalBytes)
      return { ok: false as const, reason: "total_size" as const };
  }
  return { ok: true as const, totalBytes };
}

function truncate(value: string, maxBytes: number) {
  const bytes = encoder.encode(value);
  if (bytes.byteLength <= maxBytes) return value;
  return new TextDecoder().decode(bytes.slice(0, maxBytes)) + "\n[output truncated]";
}

/**
 * Executes only fixed, non-shell syntax checks in a disposable, network-isolated
 * Vercel Sandbox. This is intentionally not called while the worker gate is closed.
 */
export async function runSandboxStaticChecks(files: SandboxInputFile[]): Promise<SandboxRunResult> {
  const validation = validateSandboxFiles(files);
  if (!validation.ok) throw new Error("Sandbox input rejected: " + validation.reason);

  // Variable-based import keeps the SDK optional during the disabled rollout.
  // Install @vercel/sandbox and regenerate bun.lock before enabling this runner.
  const sdkPackage = "@vercel/sandbox";
  let sdk: { Sandbox?: { create(options: Record<string, unknown>): Promise<any> } };
  try {
    sdk = await import(sdkPackage) as typeof sdk;
  } catch {
    throw new Error("Vercel Sandbox SDK is not installed. The coding runner remains unavailable.");
  }
  if (!sdk.Sandbox) throw new Error("Vercel Sandbox SDK did not expose Sandbox.");

  const startedAt = Date.now();
  const sandbox = await sdk.Sandbox.create({
    resources: { vcpus: SANDBOX_RUNNER_CONFIG.vcpus },
    timeout: SANDBOX_RUNNER_CONFIG.timeoutMs,
    region: SANDBOX_RUNNER_CONFIG.region,
    persistent: SANDBOX_RUNNER_CONFIG.persistent,
    networkPolicy: SANDBOX_RUNNER_CONFIG.networkPolicy,
    ports: [],
  });

  const sessionHandle = sandbox.currentSession();
  const checks: SandboxCheckResult[] = [];
  const skipped: string[] = [];
  let provisionedDurationMs: number | null = null;
  let activeCpuDurationMs: number | null = null;
  let networkTransferBytes: number | null = null;
  try {
    await sandbox.writeFiles(files.map((file) => ({
      path: "workspace/" + file.path,
      content: Buffer.from(file.content, "utf8"),
    })));

    for (const file of files) {
      let cmd: string;
      let args: string[];
      if (/\.(?:js|mjs|cjs)$/i.test(file.path)) {
        cmd = "node";
        args = ["--check", file.path];
      } else if (/\.py$/i.test(file.path)) {
        cmd = "python3";
        args = ["-m", "py_compile", file.path];
      } else {
        skipped.push(file.path);
        continue;
      }

      const result = await sandbox.runCommand({
        cmd,
        args,
        cwd: "workspace",
        timeoutMs: 30_000,
      });
      const stdout = truncate(await result.stdout(), SANDBOX_RUNNER_CONFIG.maxOutputBytes);
      const stderr = truncate(await result.stderr(), SANDBOX_RUNNER_CONFIG.maxOutputBytes);
      checks.push({
        path: file.path,
        command: cmd === "node" ? "node --check" : "python3 -m py_compile",
        exitCode: result.exitCode,
        stdout,
        stderr,
      });
      if (result.exitCode !== 0) break;
    }
  } finally {
    try {
      const stopped = await sandbox.stop();
      activeCpuDurationMs = typeof stopped?.activeCpuDurationMs === "number" ? stopped.activeCpuDurationMs : null;
      provisionedDurationMs = typeof sessionHandle?.duration === "number" ? sessionHandle.duration : null;
      const ingress = stopped?.networkTransfer?.ingress;
      const egress = stopped?.networkTransfer?.egress;
      networkTransferBytes = typeof ingress === "number" && typeof egress === "number"
        ? ingress + egress
        : null;
    } catch {
      provisionedDurationMs = null;
      activeCpuDurationMs = null;
      networkTransferBytes = null;
    }
  }

  return {
    checks,
    skipped,
    durationMs: Date.now() - startedAt,
    provisionedDurationMs,
    activeCpuDurationMs,
    networkTransferBytes,
  };
}


/**
 * Budgeted entry point. Pricing and the user's enabled budget are checked before
 * the first billable Sandbox is created. If execution starts but metrics are
 * unavailable, the full reservation is settled conservatively.
 */
export async function runBudgetedSandboxStaticChecks(input: {
  userId: string;
  projectId: string;
  taskId: string;
  files: SandboxInputFile[];
}): Promise<SandboxRunResult> {
  const validation = validateSandboxFiles(input.files);
  if (!validation.ok) throw new Error("Sandbox input rejected: " + validation.reason);

  // Fail before reserving budget if the SDK is not installed.
  const sdkPackage = "@vercel/sandbox";
  try {
    await import(sdkPackage);
  } catch {
    throw new Error("Vercel Sandbox SDK is not installed. The coding runner remains unavailable.");
  }

  const reservation = await reserveAgentSandboxUsage({
    userId: input.userId,
    projectId: input.projectId,
    taskId: input.taskId,
  });

  try {
    const result = await runSandboxStaticChecks(input.files);
    const metrics = result.activeCpuDurationMs !== null &&
      result.provisionedDurationMs !== null &&
      result.provisionedDurationMs <= SANDBOX_RUNNER_CONFIG.timeoutMs &&
      result.activeCpuDurationMs <= result.provisionedDurationMs
      ? {
          activeCpuDurationMs: result.activeCpuDurationMs,
          provisionedDurationMs: result.provisionedDurationMs,
        }
      : null;
    await settleAgentSandboxUsage(reservation, metrics);
    return result;
  } catch (error) {
    try {
      await settleAgentSandboxUsage(reservation, null);
    } catch {
      // The reservation expires automatically and is reclaimed by the next reservation.
    }
    throw error;
  }
}
