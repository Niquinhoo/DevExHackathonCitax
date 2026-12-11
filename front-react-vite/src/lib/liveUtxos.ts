import type { IFetcher, UTxO } from "@meshsdk/core";

const DEFAULT_FILTER_TIMEOUT_MS = 4_000;
const MAX_ADDRESSES_TO_CHECK = 6;

function utxoKey(u: UTxO): string {
  return `${u.input.txHash}#${u.input.outputIndex}`;
}

/**
 * Pure intersection helper: keeps only wallet UTxOs that are still unspent on-chain
 * according to `chainUtxos`.
 */
export function intersectLiveUtxos(
  walletUtxos: readonly UTxO[],
  chainUtxos: readonly UTxO[],
): UTxO[] {
  const liveKeys = new Set(chainUtxos.map(utxoKey));
  return walletUtxos.filter((u) => liveKeys.has(utxoKey(u)));
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = globalThis.setTimeout(() => {
      reject(new Error(`UTxO provider check timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    promise.then(
      (value) => {
        globalThis.clearTimeout(timer);
        resolve(value);
      },
      (err: unknown) => {
        globalThis.clearTimeout(timer);
        reject(err);
      },
    );
  });
}

export interface LiveUtxoWalletLike {
  getUtxos: () => Promise<UTxO[]>;
}

/**
 * Cross-checks CIP-30 `wallet.getUtxos()` against the chain provider to strip
 * stale/already-spent UTxOs that cause `BadInputsUTxO` when submitting two
 * consecutive transactions in Lace/Eternl.
 *
 * Safe fallback: if the provider fails, times out, or returns an empty set for
 * an address whose wallet UTxOs cannot be confirmed yet, falls back gracefully
 * to the wallet's UTxO set rather than breaking the flow.
 */
export async function fetchLiveWalletUtxos(
  wallet: LiveUtxoWalletLike,
  provider: Pick<IFetcher, "fetchAddressUTxOs">,
  fallbackAddress?: string,
  timeoutMs: number = DEFAULT_FILTER_TIMEOUT_MS,
): Promise<UTxO[]> {
  const walletUtxos = await wallet.getUtxos();
  if (walletUtxos.length === 0) return walletUtxos;

  const addresses = Array.from(
    new Set(
      walletUtxos
        .map((u) => u.output?.address)
        .filter((a): a is string => typeof a === "string" && a.length > 0),
    ),
  );
  if (addresses.length === 0 && fallbackAddress) {
    addresses.push(fallbackAddress);
  }
  if (addresses.length === 0 || addresses.length > MAX_ADDRESSES_TO_CHECK) {
    return walletUtxos;
  }

  try {
    const settled = await Promise.allSettled(
      addresses.map((addr) => withTimeout(provider.fetchAddressUTxOs(addr), timeoutMs)),
    );

    const liveByAddress = new Map<string, Set<string>>();
    for (let i = 0; i < addresses.length; i++) {
      const outcome = settled[i]!;
      if (outcome.status === "fulfilled") {
        liveByAddress.set(addresses[i]!, new Set(outcome.value.map(utxoKey)));
      }
    }

    if (liveByAddress.size === 0) {
      return walletUtxos;
    }

    const filtered = walletUtxos.filter((u) => {
      const addr = u.output?.address || fallbackAddress;
      if (!addr) return true;
      const confirmedLive = liveByAddress.get(addr);
      // If provider failed for this address, keep wallet UTxOs for it.
      if (!confirmedLive) return true;
      return confirmedLive.has(utxoKey(u));
    });

    // If every single UTxO was filtered out (e.g. indexer lag right after funding),
    // fall back to walletUtxos so the user isn't falsely blocked with 0 inputs.
    return filtered.length > 0 ? filtered : walletUtxos;
  } catch {
    return walletUtxos;
  }
}

/**
 * Wraps a CIP-30 BrowserWallet with a lightweight Proxy so every off-chain
 * builder call to `wallet.getUtxos()` automatically filters stale UTxOs.
 */
export function wrapWalletWithLiveUtxos<T extends object & LiveUtxoWalletLike>(
  wallet: T,
  provider: Pick<IFetcher, "fetchAddressUTxOs">,
  changeAddress?: string,
): T {
  return new Proxy(wallet, {
    get(target, prop, receiver) {
      if (prop === "getUtxos") {
        return () => fetchLiveWalletUtxos(target, provider, changeAddress);
      }
      const value = Reflect.get(target, prop, receiver);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}
