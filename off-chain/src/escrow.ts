import {
  applyParamsToScript,
  type BuiltTx,
  type Data,
  deserializeDatum,
  type IFetcher,
  mConStr0,
  mConStr1,
  output,
  type PartEntry,
  type PlutusScript,
  referenceInput,
  resolveScriptHash,
  serializeAddressObj,
  serializePlutusScript,
  spend,
  TxBuilder,
  type UTxO,
  validity,
} from "@meshsdk/core";
import {
  addressToData,
  authorizationParts,
  type Credential,
  credentialToData,
  type ScriptAuthorizer,
  slotStart,
} from "@contracts-library/meshjs";

import { findValidator, LANGUAGE_VERSION } from "./blueprint.js";
import {
  chainTime,
  type CitaxInput,
  computeFee,
  decodeProtocolSettings,
  findSettingsUtxo,
  networkIdOf,
  type SettingsRef,
} from "./protocol-settings.js";

// Milestone escrow (spec/citax-vault.md §4.3, §5.7, §5.8): a contractor payout
// locked at `milestone_escrow` until the payer or arbiter approves it (paying
// the payee minus the protocol fee, both outputs tagged with the escrow's
// OutputReference) or, after `deadline`, the payer refunds it — even while the
// protocol is paused. The vault-funded variant is in ./vault.ts.
//
// Browser-safe: no Node-only imports.

/** Escrow terms. `deadline` is POSIX ms; `milestoneHash` is hex. */
export type EscrowTerms = {
  payer: Credential;
  /** Bech32 address of the contractor. */
  payee: string;
  arbiter: Credential;
  amountLovelace: bigint;
  deadline: number;
  milestoneHash: string;
};

/** The protocol settings NFT the escrow script is parameterised by. */
export type ProtocolNft = Pick<SettingsRef, "policyId" | "tokenName">;

/** Floor on the escrowed amount: payout and fee outputs each need min-UTxO. */
export const MIN_ESCROW_LOVELACE = 2_000_000n;

export function escrowScript(protocol: ProtocolNft): PlutusScript {
  const code = applyParamsToScript(findValidator("milestone_escrow.spend"), [
    protocol.policyId,
    protocol.tokenName,
  ]);
  return { code, version: LANGUAGE_VERSION };
}

export function escrowAddress(protocol: ProtocolNft, networkId: number): string {
  return serializePlutusScript(escrowScript(protocol), undefined, networkId).address;
}

export function escrowScriptHash(protocol: ProtocolNft): string {
  const s = escrowScript(protocol);
  return resolveScriptHash(s.code, s.version);
}

/** `EscrowDatum` as Plutus data (field order of milestone_escrow.ak). */
export function escrowDatumToData(t: EscrowTerms): Data {
  return mConStr0([
    credentialToData(t.payer),
    addressToData(t.payee),
    credentialToData(t.arbiter),
    t.amountLovelace,
    t.deadline,
    t.milestoneHash,
  ]);
}

export const approveRedeemer = (): Data => mConStr0([]);
export const refundRedeemer = (): Data => mConStr1([]);

/** `EscrowPayoutTag { escrow_ref }` binding payout and fee to one escrow UTxO. */
export function escrowPayoutTag(ref: { txHash: string; outputIndex: number }): Data {
  return mConStr0([mConStr0([ref.txHash, ref.outputIndex])]);
}

type PlutusJson = {
  constructor?: number | bigint;
  fields?: PlutusJson[];
  int?: number | bigint;
  bytes?: string;
};

function decodeCredential(c: PlutusJson | undefined): Credential {
  const hash = c?.fields?.[0]?.bytes;
  const kind = Number(c?.constructor);
  if (hash === undefined || (kind !== 0 && kind !== 1)) throw new Error("Bad credential");
  return { kind: kind === 0 ? "key" : "script", hash };
}

export function decodeEscrowDatum(datumCbor: string, networkId: number): EscrowTerms {
  const [payer, payee, arbiter, amount, deadline, hash] =
    deserializeDatum<PlutusJson>(datumCbor).fields ?? [];
  if (amount?.int === undefined || deadline?.int === undefined || hash?.bytes === undefined) {
    throw new Error("Datum is not an EscrowDatum");
  }
  return {
    payer: decodeCredential(payer),
    payee: serializeAddressObj(payee as never, networkId),
    arbiter: decodeCredential(arbiter),
    amountLovelace: BigInt(amount.int),
    deadline: Number(deadline.int),
    milestoneHash: hash.bytes,
  };
}

function assertTerms(t: EscrowTerms): void {
  if (t.amountLovelace < MIN_ESCROW_LOVELACE) {
    throw new Error(`Escrow amount must be >= ${MIN_ESCROW_LOVELACE} lovelace`);
  }
  if (!/^([0-9a-f]{2})*$/i.test(t.milestoneHash)) throw new Error("milestoneHash must be hex");
  addressToData(t.payee);
}

/** The output locking an escrow (no inputs: the payer's selection funds it). */
export function escrowLockParts(t: EscrowTerms, protocol: ProtocolNft, networkId: number): PartEntry[] {
  assertTerms(t);
  return [
    output({
      address: escrowAddress(protocol, networkId),
      value: { lovelace: t.amountLovelace },
      datum: { type: "inline", data: escrowDatumToData(t) },
    }),
  ];
}

/** Every escrow at the script, optionally filtered. */
export async function findEscrows(
  fetcher: IFetcher,
  protocol: ProtocolNft,
  networkId: number,
  filter: (t: EscrowTerms) => boolean = () => true,
): Promise<{ utxo: UTxO; terms: EscrowTerms }[]> {
  const utxos = await fetcher.fetchAddressUTxOs(escrowAddress(protocol, networkId));
  const found: { utxo: UTxO; terms: EscrowTerms }[] = [];
  for (const utxo of utxos) {
    if (!utxo.output.plutusData) continue;
    try {
      const terms = decodeEscrowDatum(utxo.output.plutusData, networkId);
      if (filter(terms)) found.push({ utxo, terms });
    } catch {
      // Not an EscrowDatum: skip.
    }
  }
  return found;
}

export type EscrowInput = CitaxInput & { protocol: SettingsRef };

/** Lock an escrow funded from the connected wallet. Returns the UNSIGNED tx. */
export async function buildLockEscrowTx(input: EscrowInput, terms: EscrowTerms): Promise<BuiltTx> {
  const builder = new TxBuilder({ network: input.network, provider: input.provider });
  return builder.build(escrowLockParts(terms, input.protocol, networkIdOf(input.network)), {
    payer: input.wallet,
  });
}

/**
 * Approve an escrow as `approver` (its payer or arbiter): pays the payee the
 * amount minus the protocol fee and the collector the fee, both tagged.
 * A script approver needs its `authorizer` (withdraw-0). Fails while paused.
 */
export async function buildApproveEscrowTx(
  input: EscrowInput,
  escrowUtxo: UTxO,
  opts: { approver: "payer" | "arbiter"; authorizer?: ScriptAuthorizer },
): Promise<BuiltTx> {
  const networkId = networkIdOf(input.network);
  const terms = decodeEscrowDatum(escrowUtxo.output.plutusData!, networkId);
  const settingsUtxo = await findSettingsUtxo(input.provider, input.protocol);
  if (!settingsUtxo) throw new Error("ProtocolSettings UTxO not found");
  const settings = decodeProtocolSettings(settingsUtxo.output.plutusData!, networkId).state.current;
  if (settings.paused) throw new Error("Protocol is paused: approvals are disabled");

  const fee = computeFee(terms.amountLovelace, settings);
  const payout = terms.amountLovelace - fee;
  if (payout <= 0n) throw new Error("Escrow amount does not cover the protocol fee");
  const tag = escrowPayoutTag(escrowUtxo.input);
  const builder = new TxBuilder({ network: input.network, provider: input.provider });
  return builder.build(
    [
      spend.plutus({
        utxo: escrowUtxo,
        script: escrowScript(input.protocol),
        redeemer: { data: approveRedeemer() },
      }),
      referenceInput({ utxo: settingsUtxo }),
      authorizationParts(terms[opts.approver], opts.authorizer),
      output({ address: terms.payee, value: { lovelace: payout }, datum: { type: "inline", data: tag } }),
      fee > 0n &&
        output({ address: settings.feeCollector, value: { lovelace: fee }, datum: { type: "inline", data: tag } }),
    ],
    { payer: input.wallet },
  );
}

/**
 * After `deadline`, the payer recovers the escrow to the wallet's change.
 * Allowed while paused (spec §6 #5).
 */
export async function buildRefundEscrowTx(
  input: CitaxInput & { protocol: ProtocolNft },
  escrowUtxo: UTxO,
  opts: { authorizer?: ScriptAuthorizer; now?: number } = {},
): Promise<BuiltTx> {
  const terms = decodeEscrowDatum(escrowUtxo.output.plutusData!, networkIdOf(input.network));
  const now = opts.now ?? (await chainTime(input.provider));
  if (now < terms.deadline) throw new Error(`Refund opens at ${new Date(terms.deadline).toISOString()}`);
  const builder = new TxBuilder({ network: input.network, provider: input.provider });
  // Lower bound at a slot start >= deadline, so the on-chain check sees it exactly.
  const from = Math.max(slotStart(builder, now), builder.timeAt(builder.slotAt(terms.deadline, "up")));
  return builder.build(
    [
      spend.plutus({
        utxo: escrowUtxo,
        script: escrowScript(input.protocol),
        redeemer: { data: refundRedeemer() },
      }),
      authorizationParts(terms.payer, opts.authorizer),
      validity({ from }),
    ],
    { payer: input.wallet },
  );
}

