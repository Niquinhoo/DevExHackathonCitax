import { readFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_FEE_BPS,
  DEFAULT_MIN_FEE_LOVELACE,
  MAX_FEE_BPS,
} from "./protocol-settings.js";
import {
  MAX_INLINE_EXTRA_RULES,
  countExtraRules,
  vaultFeeFor,
  vaultScripts,
  type VaultDeployment,
  type VaultRules,
} from "./vault.js";

export type JsonRpcRequest = {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
};

export type JsonRpcResponse = {
  jsonrpc: "2.0";
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string };
};

type RawDeploymentFile = {
  vaults: Record<string, VaultDeployment>;
};

const HERE = dirname(fileURLToPath(import.meta.url));
const DEFAULT_DEPLOYMENT_PATH = resolve(HERE, "../deployments/preprod.json");

export function loadVaultDeployment(
  vaultId = "ai-agent-card",
  deploymentPath = DEFAULT_DEPLOYMENT_PATH,
): { vaultId: string; deployment: VaultDeployment } {
  const parsed = JSON.parse(readFileSync(deploymentPath, "utf8")) as RawDeploymentFile;
  const entry = parsed.vaults?.[vaultId];
  if (!entry) {
    const available = Object.keys(parsed.vaults ?? {}).join(", ") || "(none)";
    throw new Error(`Vault '${vaultId}' not found in deployment file. Available: ${available}`);
  }
  return {
    vaultId,
    deployment: {
      ...entry,
      rules: entry.rules ?? ({} as VaultRules),
    },
  };
}

export type GuardrailCheck = {
  rule: string;
  passed: boolean;
  detail: string;
};

export type GuardrailEvaluation = {
  vaultId: string;
  allowed: boolean;
  summary: string;
  requestedLovelace: string;
  protocolFeeLovelace: string;
  totalOutflowLovelace: string;
  checks: GuardrailCheck[];
};

export function evaluateAgentGuardrails(args: {
  vaultId?: string;
  recipient: string;
  amountLovelace: bigint;
  feeBps?: number;
  simulatedLastSpendAtMs?: number;
  deploymentPath?: string;
}): GuardrailEvaluation {
  const { vaultId, deployment } = loadVaultDeployment(args.vaultId, args.deploymentPath);
  const rules = deployment.rules ?? {};
  const feeBps = args.feeBps ?? DEFAULT_FEE_BPS;
  const protocolFee = vaultFeeFor(args.amountLovelace, {
    feeBps,
    minFeeLovelace: DEFAULT_MIN_FEE_LOVELACE,
  });
  const totalOutflow = args.amountLovelace + protocolFee;
  const checks: GuardrailCheck[] = [];

  if (rules.spendingLimit !== undefined) {
    const limit = BigInt(rules.spendingLimit);
    const passed = totalOutflow < limit;
    checks.push({
      rule: "lovelace_spending_limit",
      passed,
      detail: passed
        ? `Outflow ${totalOutflow} < limit ${limit} lovelace`
        : `Blocked on-chain: outflow ${totalOutflow} >= limit ${limit} lovelace`,
    });
  }

  if (rules.allowList && rules.allowList.length > 0) {
    const passed = rules.allowList.includes(args.recipient.trim());
    checks.push({
      rule: "full_recipient_allow_list",
      passed,
      detail: passed
        ? "Recipient is on the on-chain allowlist"
        : "Blocked on-chain: recipient is not in the authorized allowlist",
    });
  }

  if (rules.window !== undefined) {
    const now = Date.now();
    const passed =
      args.simulatedLastSpendAtMs === undefined ||
      now - args.simulatedLastSpendAtMs >= rules.window;
    checks.push({
      rule: "spending_window",
      passed,
      detail: passed
        ? `Cooldown window (${rules.window} ms) satisfied`
        : `Blocked on-chain: cooldown (${rules.window} ms) active`,
    });
  }

  const feeOk = feeBps >= 0 && feeBps <= MAX_FEE_BPS;
  checks.push({
    rule: "protocol_fee_guard",
    passed: feeOk,
    detail: `Fee ${feeBps} bps -> ${protocolFee} lovelace with InlineDatum(FeeTag)`,
  });

  const allowed = checks.every((c) => c.passed);
  const failed = checks
    .filter((c) => !c.passed)
    .map((c) => c.rule)
    .join(", ");

  return {
    vaultId,
    allowed,
    summary: allowed
      ? `APPROVED by ${checks.length} on-chain withdraw-0 guardrails.`
      : `BLOCKED on-chain by: ${failed}`,
    requestedLovelace: args.amountLovelace.toString(),
    protocolFeeLovelace: protocolFee.toString(),
    totalOutflowLovelace: totalOutflow.toString(),
    checks,
  };
}

export const MCP_TOOLS = [
  {
    name: "get_vault_status",
    description:
      "Inspect a Citax Vault or AI Agent Card deployment on Cardano Preprod, including its derived Smart Wallet address, policy ID, protocol_fee_guard hash, and active withdraw-0 guardrails.",
    inputSchema: {
      type: "object",
      properties: {
        vaultId: {
          type: "string",
          description: "Vault identifier from deployments/preprod.json (default: 'ai-agent-card')",
        },
      },
    },
  },
  {
    name: "check_agent_guardrails",
    description:
      "Pre-flight check an autonomous AI Agent payout against on-chain Cardano withdraw-0 guardrails (lovelace_spending_limit, full_recipient_allow_list, spending_window, protocol_fee_guard).",
    inputSchema: {
      type: "object",
      required: ["recipient", "amountLovelace"],
      properties: {
        vaultId: { type: "string", description: "Default: 'ai-agent-card'" },
        recipient: { type: "string", description: "Bech32 Cardano recipient address" },
        amountLovelace: {
          type: ["string", "number"],
          description: "Payout amount in lovelace (1 ADA = 1000000)",
        },
        feeBps: { type: "number", description: "Protocol fee in bps (default: 50)" },
        simulatedLastSpendAtMs: {
          type: "number",
          description: "Optional epoch ms of last spend to test cooldown guardrail",
        },
      },
    },
  },
  {
    name: "build_agent_payout_tx",
    description:
      "Validate guardrails and prepare a Citax AI Agent Card payout plan (with exact FeeTag protocol fee and L1-safe script metadata) ready for CIP-30 or CLI signing.",
    inputSchema: {
      type: "object",
      required: ["recipient", "amountLovelace"],
      properties: {
        vaultId: { type: "string", description: "Default: 'ai-agent-card'" },
        recipient: { type: "string", description: "Bech32 Cardano recipient address" },
        amountLovelace: {
          type: ["string", "number"],
          description: "Payout amount in lovelace (1 ADA = 1000000)",
        },
        memo: { type: "string", description: "Optional human-readable invoice/memo" },
      },
    },
  },
] as const;

export function handleMcpRequest(
  req: JsonRpcRequest,
  options?: { deploymentPath?: string },
): JsonRpcResponse | null {
  const id = req.id ?? null;

  if (req.method === "notifications/initialized") {
    return null;
  }

  if (req.method === "initialize") {
    return {
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: "2024-11-05",
        capabilities: { tools: {} },
        serverInfo: { name: "citax-vault-mcp", version: "0.2.0" },
      },
    };
  }

  if (req.method === "tools/list") {
    return {
      jsonrpc: "2.0",
      id,
      result: { tools: MCP_TOOLS },
    };
  }

  if (req.method === "tools/call") {
    const name = String(req.params?.name ?? "");
    const args = (req.params?.arguments ?? {}) as Record<string, unknown>;
    try {
      if (name === "get_vault_status") {
        const { vaultId, deployment } = loadVaultDeployment(
          typeof args.vaultId === "string" ? args.vaultId : "ai-agent-card",
          options?.deploymentPath,
        );
        const scripts = vaultScripts(deployment, 0);
        const rules = deployment.rules ?? {};
        const extraRules = countExtraRules(rules);
        const feeGuardHash = scripts.rules.find((r) => r.kind === "feeGuard")?.hash ?? "";
        const payload = {
          vaultId,
          network: "preprod",
          threshold: deployment.threshold,
          membersCount: deployment.members.length,
          walletAddress: scripts.address,
          walletPolicy: scripts.walletPolicy,
          walletTokenName: deployment.walletTokenName,
          feeGuardHash,
          explorerUrl: `https://preprod.cardanoscan.io/address/${scripts.address}`,
          l1Budget: {
            extraInlineRules: extraRules,
            maxInlineExtraRules: MAX_INLINE_EXTRA_RULES,
            within16KbInlineLimit: extraRules <= MAX_INLINE_EXTRA_RULES,
          },
          guardrails: {
            spendingLimitLovelace: rules.spendingLimit?.toString() ?? null,
            allowList: rules.allowList ?? [],
            cooldownMs: rules.window ?? null,
            protocolFeeBps: DEFAULT_FEE_BPS,
            minFeeLovelace: DEFAULT_MIN_FEE_LOVELACE.toString(),
          },
        };
        return {
          jsonrpc: "2.0",
          id,
          result: {
            content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
          },
        };
      }

      if (name === "check_agent_guardrails") {
        const recipient = String(args.recipient ?? "");
        const amountLovelace = BigInt(String(args.amountLovelace ?? "0"));
        const evaluation = evaluateAgentGuardrails({
          vaultId: typeof args.vaultId === "string" ? args.vaultId : "ai-agent-card",
          recipient,
          amountLovelace,
          feeBps: typeof args.feeBps === "number" ? args.feeBps : undefined,
          simulatedLastSpendAtMs:
            typeof args.simulatedLastSpendAtMs === "number"
              ? args.simulatedLastSpendAtMs
              : undefined,
          deploymentPath: options?.deploymentPath,
        });
        return {
          jsonrpc: "2.0",
          id,
          result: {
            content: [{ type: "text", text: JSON.stringify(evaluation, null, 2) }],
            isError: !evaluation.allowed,
          },
        };
      }

      if (name === "build_agent_payout_tx") {
        const vaultId = typeof args.vaultId === "string" ? args.vaultId : "ai-agent-card";
        const recipient = String(args.recipient ?? "");
        const amountLovelace = BigInt(String(args.amountLovelace ?? "0"));
        const memo = typeof args.memo === "string" ? args.memo : undefined;

        const evaluation = evaluateAgentGuardrails({
          vaultId,
          recipient,
          amountLovelace,
          deploymentPath: options?.deploymentPath,
        });

        if (!evaluation.allowed) {
          return {
            jsonrpc: "2.0",
            id,
            result: {
              isError: true,
              content: [
                {
                  type: "text",
                  text: JSON.stringify(
                    {
                      rejected: true,
                      reason: evaluation.summary,
                      evaluation,
                    },
                    null,
                    2,
                  ),
                },
              ],
            },
          };
        }

        const { deployment } = loadVaultDeployment(vaultId, options?.deploymentPath);
        const scripts = vaultScripts(deployment, 0);
        const feeGuardHash = scripts.rules.find((r) => r.kind === "feeGuard")?.hash ?? "";
        const plan = {
          status: "ready_for_signature",
          vaultId,
          network: "preprod",
          memo: memo ?? "AI Agent autonomous payout",
          walletAddress: scripts.address,
          walletPolicy: scripts.walletPolicy,
          feeGuardHash,
          recipient,
          payoutLovelace: evaluation.requestedLovelace,
          protocolFeeLovelace: evaluation.protocolFeeLovelace,
          totalOutflowLovelace: evaluation.totalOutflowLovelace,
          feeTagRequired: true,
          guardrailsPassed: evaluation.checks,
          cliCommand: `npm --prefix off-chain start -- spend --vault ${vaultId} --to ${recipient} --ada ${Number(amountLovelace) / 1_000_000}`,
        };

        return {
          jsonrpc: "2.0",
          id,
          result: {
            content: [{ type: "text", text: JSON.stringify(plan, null, 2) }],
          },
        };
      }

      return {
        jsonrpc: "2.0",
        id,
        error: { code: -32601, message: `Unknown tool: ${name}` },
      };
    } catch (err) {
      return {
        jsonrpc: "2.0",
        id,
        result: {
          isError: true,
          content: [
            {
              type: "text",
              text: err instanceof Error ? err.message : String(err),
            },
          ],
        },
      };
    }
  }

  return {
    jsonrpc: "2.0",
    id,
    error: { code: -32601, message: `Method not found: ${req.method}` },
  };
}

export function startStdioMcpServer(): void {
  const rl = createInterface({ input: process.stdin, terminal: false });
  rl.on("line", (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    try {
      const req = JSON.parse(trimmed) as JsonRpcRequest;
      const res = handleMcpRequest(req);
      if (res) process.stdout.write(`${JSON.stringify(res)}\n`);
    } catch (err) {
      const parseErr: JsonRpcResponse = {
        jsonrpc: "2.0",
        id: null,
        error: {
          code: -32700,
          message: `Parse error: ${err instanceof Error ? err.message : String(err)}`,
        },
      };
      process.stdout.write(`${JSON.stringify(parseErr)}\n`);
    }
  });
}

const isDirectRun =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  startStdioMcpServer();
}
