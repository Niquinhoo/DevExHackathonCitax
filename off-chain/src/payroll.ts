import {
  type BuiltTx,
  deserializeDatum,
  type IFetcher,
  type PartEntry,
  TxBuilder,
  type UTxO,
} from "@meshsdk/core";
import {
  cancelParts,
  claimParts,
  type Credential,
  lockParts,
  vestedQuantity,
  type VestingDatum,
  vestingScriptAddress,
} from "@contracts-library/meshjs";

import { chainTime, type CitaxInput, networkIdOf, paymentKeyHash } from "./protocol-settings.js";

// Streaming payroll on the contracts-library Linear Vesting validator
// (spec/citax-vault.md §4.4.2, §5.5, §5.6). A payroll stream locks lovelace
// for a beneficiary, released linearly from `startTime` to `endTime`; after
// `recoveryTime` the locker can take back what is left. The vault-funded
// (atomic Smart Wallet → Vesting) variant lives in ./vault.ts and reuses
// `payrollLockParts`.
//
// MVP: lovelace-only streams (spec §7). Browser-safe: no Node-only imports.

/** Terms of one payroll stream. Times are POSIX milliseconds. */
export type PayrollTerms = {
  beneficiary: Credential;
  /** Who may recover the remainder after `recoveryTime`. */
  locker: Credential;
  amountLovelace: bigint;
  startTime: number;
  endTime: number;
  recoveryTime: number;
};

/** The Vesting datum of a payroll stream. */
export function payrollDatum(terms: PayrollTerms): VestingDatum {
  if (terms.amountLovelace <= 0n) throw new Error("Payroll amount must be > 0");
  return {
    beneficiary: terms.beneficiary,
    locker: terms.locker,
    vesting: [{ policyId: "", assetName: "", total: terms.amountLovelace }],
    startTime: terms.startTime,
    endTime: terms.endTime,
    recoveryTime: terms.recoveryTime,
  };
}

/** The output locking a stream at the vesting script (validates the schedule). */
export function payrollLockParts(terms: PayrollTerms, networkId: number): PartEntry[] {
  return lockParts({ datum: payrollDatum(terms), networkId });
}

type PlutusJson = {
  constructor?: number | bigint;
  fields?: PlutusJson[];
  list?: PlutusJson[];
  int?: number | bigint;
  bytes?: string;
};

function decodeCredential(c: PlutusJson | undefined): Credential {
  const hash = c?.fields?.[0]?.bytes;
  const kind = Number(c?.constructor);
  if (hash === undefined || (kind !== 0 && kind !== 1)) throw new Error("Bad credential");
  return { kind: kind === 0 ? "key" : "script", hash };
}

/** Decode a vesting UTxO's inline datum (CBOR hex). */
export function decodeVestingDatum(datumCbor: string): VestingDatum {
  const [beneficiary, locker, vesting, start, end, recovery] =
    deserializeDatum<PlutusJson>(datumCbor).fields ?? [];
  if (start?.int === undefined || end?.int === undefined || recovery?.int === undefined) {
    throw new Error("Datum is not a VestingDatum");
  }
  return {
    beneficiary: decodeCredential(beneficiary),
    locker: decodeCredential(locker),
    vesting: (vesting?.list ?? []).map((a) => {
      const [policyId, assetName, total] = a.fields ?? [];
      return {
        policyId: policyId?.bytes ?? "",
        assetName: assetName?.bytes ?? "",
        total: BigInt(total?.int ?? 0),
      };
    }),
    startTime: Number(start.int),
    endTime: Number(end.int),
    recoveryTime: Number(recovery.int),
  };
}

export type VestedPreview = {
  totalLovelace: bigint;
  /** Vested by `now` since the stream started (claimed or not). */
  vestedLovelace: bigint;
  /** Vested and still locked: what a claim at `now` would release. */
  claimableLovelace: bigint;
  /** Not vested yet. */
  unvestedLovelace: bigint;
  /** 0..100, two decimals. */
  percentVested: number;
};

/**
 * Preview a stream at `now`, mirroring the on-chain schedule. Pass the lovelace
 * currently locked in the UTxO to account for earlier claims (default: total,
 * i.e. nothing claimed yet).
 */
export function computeVestedPreview(
  datum: VestingDatum,
  now: number,
  lockedLovelace?: bigint,
): VestedPreview {
  const total = datum.vesting.find((a) => a.policyId === "")?.total ?? 0n;
  const vested = vestedQuantity(total, datum.startTime, datum.endTime, now);
  const unvested = total - vested;
  const locked = lockedLovelace ?? total;
  const claimable = locked > unvested ? locked - unvested : 0n;
  return {
    totalLovelace: total,
    vestedLovelace: vested,
    claimableLovelace: claimable,
    unvestedLovelace: unvested,
    percentVested: total === 0n ? 0 : Number((vested * 10_000n) / total) / 100,
  };
}

/** Lovelace held by a UTxO. */
export function lovelaceOf(utxo: UTxO): bigint {
  return BigInt(utxo.output.amount.find((a) => a.unit === "lovelace")?.quantity ?? 0);
}

/** Every payroll stream at the vesting script, optionally for one beneficiary. */
export async function findPayrolls(
  fetcher: IFetcher,
  networkId: number,
  beneficiaryHash?: string,
): Promise<{ utxo: UTxO; datum: VestingDatum }[]> {
  const utxos = await fetcher.fetchAddressUTxOs(vestingScriptAddress(networkId));
  const streams: { utxo: UTxO; datum: VestingDatum }[] = [];
  for (const utxo of utxos) {
    if (!utxo.output.plutusData) continue;
    try {
      const datum = decodeVestingDatum(utxo.output.plutusData);
      if (!beneficiaryHash || datum.beneficiary.hash === beneficiaryHash) {
        streams.push({ utxo, datum });
      }
    } catch {
      // Someone else's malformed datum at the shared script: skip it.
    }
  }
  return streams;
}

/**
 * Build a payroll stream funded from the connected wallet; the wallet's key is
 * the locker unless `terms.locker` is given. Returns the UNSIGNED transaction.
 */
export async function buildCreatePayrollTx(
  input: CitaxInput,
  terms: Omit<PayrollTerms, "locker"> & { locker?: Credential },
): Promise<BuiltTx> {
  const builder = new TxBuilder({ network: input.network, provider: input.provider });
  const locker =
    terms.locker ??
    ({ kind: "key", hash: paymentKeyHash((await builder.readPayer(input.wallet)).changeAddress) } as const);
  return builder.build(payrollLockParts({ ...terms, locker }, networkIdOf(input.network)), {
    payer: input.wallet,
  });
}

/**
 * Claim the vested part of a stream; the wallet must be the (key) beneficiary
 * and receives the claim as change. Valid from `now` (default: the chain's).
 */
export async function buildClaimPayrollTx(
  input: CitaxInput,
  vestingUtxo: UTxO,
  now?: number,
): Promise<BuiltTx> {
  const datum = decodeVestingDatum(vestingUtxo.output.plutusData!);
  const validFrom = now ?? (await chainTime(input.provider));
  if (validFrom <= datum.startTime) throw new Error("Nothing vested yet: stream has not started");
  const builder = new TxBuilder({ network: input.network, provider: input.provider });
  return builder.build(claimParts({ vestingUtxo, datum, validFrom }), { payer: input.wallet });
}

/** After `recoveryTime`, the (key) locker recovers what is left of a stream. */
export async function buildCancelPayrollTx(
  input: CitaxInput,
  vestingUtxo: UTxO,
  now?: number,
): Promise<BuiltTx> {
  const datum = decodeVestingDatum(vestingUtxo.output.plutusData!);
  const validFrom = now ?? (await chainTime(input.provider));
  const builder = new TxBuilder({ network: input.network, provider: input.provider });
  return builder.build(cancelParts({ vestingUtxo, datum, validFrom }), { payer: input.wallet });
}
