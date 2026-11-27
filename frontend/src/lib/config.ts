/**
 * App configuration, driven by Vite env vars (see .env.example).
 *
 * The contract is not deployed yet: set VITE_CONTRACT_ADDRESS once it is.
 * VITE_CHAIN_ID defaults to Sepolia (11155111), the submission target.
 * Local Hardhat (31337) is selectable for dev, but note that FHE input
 * encryption and decryption go through Zama's relayer HTTP service, which
 * only exists for real networks — those steps are disabled on 31337.
 */

export const CONTRACT_ADDRESS: string = (
  import.meta.env.VITE_CONTRACT_ADDRESS ?? ""
).trim();

export const EXPECTED_CHAIN_ID: number = Number(
  import.meta.env.VITE_CHAIN_ID ?? 11155111,
);

export interface NetworkInfo {
  chainId: number;
  name: string;
  /** Block explorer base URL, if any. */
  explorer?: string;
  /** True when Zama's relayer serves this chain (FHE steps available). */
  hasRelayer: boolean;
}

export const NETWORKS: Record<number, NetworkInfo> = {
  11155111: {
    chainId: 11155111,
    name: "Ethereum Sepolia",
    explorer: "https://sepolia.etherscan.io",
    hasRelayer: true,
  },
  31337: {
    chainId: 31337,
    name: "Hardhat Local",
    hasRelayer: false,
  },
};

export function networkInfo(chainId: number): NetworkInfo {
  return (
    NETWORKS[chainId] ?? {
      chainId,
      name: `Chain ${chainId}`,
      hasRelayer: false,
    }
  );
}

/** True when a plausible contract address is configured. */
export function isContractConfigured(): boolean {
  return /^0x[0-9a-fA-F]{40}$/.test(CONTRACT_ADDRESS) && !/^0x0{40}$/.test(CONTRACT_ADDRESS);
}
