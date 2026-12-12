import { describe, expect, it } from "vitest";
import { MCP_TOOLS, handleMcpRequest, loadVaultDeployment } from "./mcp.js";

describe("Citax Vault Mini MCP Server (stdio JSON-RPC)", () => {
  it("responds to initialize and lists the 3 agent tools", () => {
    const init = handleMcpRequest({ jsonrpc: "2.0", id: 1, method: "initialize" });
    expect(init?.error).toBeUndefined();
    expect((init!.result as { serverInfo: { name: string } }).serverInfo.name).toBe(
      "citax-vault-mcp",
    );

    const list = handleMcpRequest({ jsonrpc: "2.0", id: 2, method: "tools/list" });
    expect(list?.error).toBeUndefined();
    const tools = (list!.result as { tools: typeof MCP_TOOLS }).tools;
    expect(tools.map((t) => t.name)).toEqual([
      "get_vault_status",
      "check_agent_guardrails",
      "build_agent_payout_tx",
    ]);
  });

  it("get_vault_status returns live Preprod ai-agent-card derivation and L1 budget", () => {
    const res = handleMcpRequest({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "get_vault_status", arguments: { vaultId: "ai-agent-card" } },
    });
    expect(res?.error).toBeUndefined();
    const result = res?.result as { content: Array<{ text: string }> };
    const data = JSON.parse(result.content[0].text);
    expect(data.vaultId).toBe("ai-agent-card");
    expect(data.walletAddress).toMatch(/^addr_test1/);
    expect(data.l1Budget.within16KbInlineLimit).toBe(true);
    expect(data.guardrails.allowList.length).toBeGreaterThan(0);
  });

  it("check_agent_guardrails approves valid allowlisted payout and rejects overspend / attacker", () => {
    const { deployment } = loadVaultDeployment("ai-agent-card");
    const allowlisted = deployment.rules?.allowList?.[0];
    expect(allowlisted).toBeTruthy();

    const okRes = handleMcpRequest({
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: {
        name: "check_agent_guardrails",
        arguments: { recipient: allowlisted, amountLovelace: "12000000" },
      },
    });
    const okBody = okRes?.result as { isError?: boolean; content: Array<{ text: string }> };
    expect(okBody.isError).toBe(false);
    expect(JSON.parse(okBody.content[0].text).allowed).toBe(true);

    const attackRes = handleMcpRequest({
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: {
        name: "check_agent_guardrails",
        arguments: {
          recipient: "addr_test1q_attacker_prompt_injection",
          amountLovelace: "150000000",
        },
      },
    });
    const attackBody = attackRes?.result as { isError?: boolean; content: Array<{ text: string }> };
    expect(attackBody.isError).toBe(true);
    const parsedAttack = JSON.parse(attackBody.content[0].text);
    expect(parsedAttack.allowed).toBe(false);
    expect(parsedAttack.summary).toContain("lovelace_spending_limit");
    expect(parsedAttack.summary).toContain("full_recipient_allow_list");
  });

  it("build_agent_payout_tx returns ready_for_signature plan for valid payout and blocks invalid ones", () => {
    const { deployment } = loadVaultDeployment("ai-agent-card");
    const allowlisted = deployment.rules?.allowList?.[0];

    const okRes = handleMcpRequest({
      jsonrpc: "2.0",
      id: 6,
      method: "tools/call",
      params: {
        name: "build_agent_payout_tx",
        arguments: {
          recipient: allowlisted,
          amountLovelace: "15000000",
          memo: "Demeter Cloud RPC",
        },
      },
    });
    const okBody = okRes?.result as { isError?: boolean; content: Array<{ text: string }> };
    expect(okBody.isError).toBeUndefined();
    const plan = JSON.parse(okBody.content[0].text);
    expect(plan.status).toBe("ready_for_signature");
    expect(plan.feeTagRequired).toBe(true);
    expect(plan.protocolFeeLovelace).toBe("1500000");

    const blockedRes = handleMcpRequest({
      jsonrpc: "2.0",
      id: 7,
      method: "tools/call",
      params: {
        name: "build_agent_payout_tx",
        arguments: {
          recipient: "addr_test1q_unauthorized",
          amountLovelace: "10000000",
        },
      },
    });
    const blockedBody = blockedRes?.result as { isError?: boolean; content: Array<{ text: string }> };
    expect(blockedBody.isError).toBe(true);
    expect(JSON.parse(blockedBody.content[0].text).rejected).toBe(true);
  });
});
