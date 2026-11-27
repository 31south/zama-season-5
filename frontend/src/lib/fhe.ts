/**
 * Zama relayer-SDK wrapper (@zama-fhe/relayer-sdk, web build).
 *
 * - Input encryption: fleet bitmask -> externalEuint64 + input proof.
 * - Public decryption: hit/miss, hit counts, winner code (no key needed).
 * - User decryption: your own fleet board, authorized by an EIP-712 signature.
 *
 * The relayer is an HTTP service that only exists for real networks
 * (Sepolia here). On a local Hardhat chain these calls have nowhere to go,
 * so `getFheInstance` throws a clear error and the UI disables FHE actions.
 */
import type { FhevmInstance } from "@zama-fhe/relayer-sdk/web";
import { hexlify, type Signer } from "ethers";

/**
 * The SDK (with its multi-MB WASM) is loaded lazily on first use so the
 * initial page load stays fast; it is only needed for fleet encryption
 * and decryption.
 */
async function loadSdk() {
  return import("@zama-fhe/relayer-sdk/web");
}

export const ZERO_HANDLE =
  "0x0000000000000000000000000000000000000000000000000000000000000000";

export function isZeroHandle(handle: string | null | undefined): boolean {
  return !handle || handle.toLowerCase() === ZERO_HANDLE;
}

let instancePromise: Promise<FhevmInstance> | null = null;

/** Lazily initialize the WASM SDK and create the Sepolia FHE instance. */
export function getFheInstance(chainId: number): Promise<FhevmInstance> {
  if (chainId !== 11155111) {
    return Promise.reject(
      new Error(
        "FHE encryption/decryption needs Zama's relayer, which only serves Sepolia. " +
          "Switch to Sepolia to place fleets and resolve shots.",
      ),
    );
  }
  if (!instancePromise) {
    instancePromise = (async () => {
      const { initSDK, createInstance, SepoliaConfig } = await loadSdk();
      await initSDK();
      const ethereum = (window as unknown as { ethereum?: unknown }).ethereum;
      return createInstance({
        ...SepoliaConfig,
        network: ethereum as never,
      });
    })();
    // Allow a retry if initialization fails (e.g. transient network error).
    instancePromise.catch(() => {
      instancePromise = null;
    });
  }
  return instancePromise;
}

/**
 * Encrypt a 36-bit fleet mask as an externalEuint64 for `placeFleet`.
 * Returns the ciphertext handle and input proof as 0x-hex strings for ethers.
 */
export async function encryptFleetMask(
  chainId: number,
  contractAddress: string,
  userAddress: string,
  mask: bigint,
): Promise<{ handle: string; inputProof: string }> {
  const instance = await getFheInstance(chainId);
  const buffer = instance.createEncryptedInput(contractAddress, userAddress);
  buffer.add64(mask);
  const encrypted = await buffer.encrypt();
  return {
    handle: hexlify(encrypted.handles[0]),
    inputProof: hexlify(encrypted.inputProof),
  };
}

// Public decryption results are deterministic per handle, so cache them —
// this keeps polling cheap and avoids hammering the relayer.
const publicValueCache = new Map<string, bigint | boolean | string>();

function normalize(handle: string): string {
  return handle.toLowerCase();
}

/**
 * Publicly decrypt one or more handles (values only).
 * Returns a map from normalized handle -> clear value.
 */
export async function publicDecryptValues(
  chainId: number,
  handles: string[],
): Promise<Map<string, bigint | boolean | string>> {
  const result = new Map<string, bigint | boolean | string>();
  const missing: string[] = [];
  for (const handle of handles) {
    if (isZeroHandle(handle)) continue;
    const key = normalize(handle);
    const cached = publicValueCache.get(key);
    if (cached !== undefined) result.set(key, cached);
    else missing.push(handle);
  }
  if (missing.length > 0) {
    const instance = await getFheInstance(chainId);
    const res = await instance.publicDecrypt(missing);
    for (const [handle, value] of Object.entries(res.clearValues)) {
      const key = normalize(handle);
      publicValueCache.set(key, value);
      result.set(key, value);
    }
  }
  return result;
}

/**
 * Publicly decrypt a single handle and also return the ABI-encoded
 * cleartexts + KMS decryption proof — the pair `finalizeGame` verifies.
 */
export async function publicDecryptWithProof(
  chainId: number,
  handle: string,
): Promise<{
  value: bigint | boolean | string;
  abiEncodedClearValues: string;
  decryptionProof: string;
}> {
  const instance = await getFheInstance(chainId);
  const res = await instance.publicDecrypt([handle]);
  const value = res.clearValues[normalize(handle) as `0x${string}`] ??
    Object.values(res.clearValues)[0];
  if (value !== undefined) publicValueCache.set(normalize(handle), value);
  return {
    value,
    abiEncodedClearValues: res.abiEncodedClearValues,
    decryptionProof: res.decryptionProof,
  };
}

// --- User decryption (your own fleet) -------------------------------------
// One EIP-712 signature per (user, contract) session; the ephemeral keypair
// and signature are cached in memory only (never persisted).

interface UserDecryptSession {
  privateKey: string;
  publicKey: string;
  signature: string;
  startTimestamp: number;
  durationDays: number;
}

const userSessions = new Map<string, UserDecryptSession>();

async function getUserSession(
  chainId: number,
  contractAddress: string,
  signer: Signer,
  userAddress: string,
): Promise<UserDecryptSession> {
  const key = `${userAddress.toLowerCase()}:${contractAddress.toLowerCase()}`;
  const existing = userSessions.get(key);
  if (existing) return existing;

  const instance = await getFheInstance(chainId);
  const keypair = instance.generateKeypair();
  const startTimestamp = Math.floor(Date.now() / 1000);
  const durationDays = 1;
  const eip712 = instance.createEIP712(
    keypair.publicKey,
    [contractAddress],
    startTimestamp,
    durationDays,
  );
  // ethers adds the EIP712Domain type itself; pass only the request type.
  const signature = await signer.signTypedData(
    eip712.domain,
    {
      UserDecryptRequestVerification: [
        ...eip712.types.UserDecryptRequestVerification,
      ],
    },
    eip712.message,
  );
  const session: UserDecryptSession = {
    privateKey: keypair.privateKey,
    publicKey: keypair.publicKey,
    signature,
    startTimestamp,
    durationDays,
  };
  userSessions.set(key, session);
  return session;
}

/**
 * Decrypt a handle that only `userAddress` is ACL-authorized for
 * (e.g. their own fleet board). Prompts for one EIP-712 signature per session.
 */
export async function userDecryptValue(
  chainId: number,
  handle: string,
  contractAddress: string,
  signer: Signer,
  userAddress: string,
): Promise<bigint | boolean | string> {
  const instance = await getFheInstance(chainId);
  const session = await getUserSession(chainId, contractAddress, signer, userAddress);
  const results = await instance.userDecrypt(
    [{ handle, contractAddress }],
    session.privateKey,
    session.publicKey,
    session.signature,
    [contractAddress],
    userAddress,
    session.startTimestamp,
    session.durationDays,
  );
  const value =
    results[normalize(handle) as `0x${string}`] ?? Object.values(results)[0];
  if (value === undefined) {
    throw new Error("User decryption returned no value for this handle.");
  }
  return value;
}
