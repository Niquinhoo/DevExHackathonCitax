import { BrowserWallet, resolvePaymentKeyHash } from "@meshsdk/core";
import type { UTxO } from "@meshsdk/core";
import { config, expectedWalletNetworkId } from "../config";

export interface InstalledWalletInfo {
  id: string;
  name: string;
  icon: string;
  version: string;
}

export interface ConnectedWalletSession {
  id: string;
  name: string;
  wallet: BrowserWallet;
  networkId: number;
  changeAddress: string;
  paymentKeyHash: string;
  lovelace: bigint;
  collateralCount: number;
}

export function listAvailableCip30Wallets(): InstalledWalletInfo[] {
  return BrowserWallet.getInstalledWallets().map((w) => ({
    id: w.id,
    name: w.name,
    icon: w.icon,
    version: w.version,
  }));
}

export async function connectCip30Wallet(walletId: string): Promise<ConnectedWalletSession> {
  const wallet = await BrowserWallet.enable(walletId);
  const networkId = await wallet.getNetworkId();
  const expected = expectedWalletNetworkId();

  if (networkId !== expected) {
    const label = expected === 0 ? "Preprod/Testnet (networkId 0)" : "Mainnet (networkId 1)";
    throw new Error(
      `Tu wallet está en la red ${networkId === 1 ? "Mainnet" : "Testnet"}, pero el proyecto apunta a ${config.network} (${label}). Cambiá la red en tu wallet y volvé a conectar.`
    );
  }

  const changeAddress = await wallet.getChangeAddress();
  const paymentKeyHash = resolvePaymentKeyHash(changeAddress).toLowerCase();
  const lovelaceStr = await wallet.getLovelace();
  const collateral: UTxO[] = await wallet.getCollateral().catch(() => []);

  const installed = listAvailableCip30Wallets().find((w) => w.id === walletId);

  return {
    id: walletId,
    name: installed?.name ?? walletId,
    wallet,
    networkId,
    changeAddress,
    paymentKeyHash,
    lovelace: BigInt(lovelaceStr || "0"),
    collateralCount: collateral.length,
  };
}

/**
 * Signs a transaction CBOR with `partialSign = true` for M-of-N multisig workflows
 * or `partialSign = false` for single-signer transactions.
 */
export async function signTxCbor(
  wallet: BrowserWallet,
  txCbor: string,
  partialSign = true
): Promise<string> {
  return wallet.signTx(txCbor, partialSign);
}

export async function submitSignedTx(wallet: BrowserWallet, signedTxCbor: string): Promise<string> {
  return wallet.submitTx(signedTxCbor);
}
