/**
 * Local persistence for data the contract intentionally does not keep in
 * plaintext:
 *  - your fleet mask (you know it — you placed it; the chain only has ciphertext)
 *  - per-cell results of YOUR shots (the chain keeps only the latest result
 *    handle + running hit counts; we record each result as it resolves)
 *
 * Keyed by chain + contract + game + player so multiple games/wallets coexist.
 */

function key(kind: string, chainId: number, contract: string, gameId: string, address: string): string {
  return `cb:${kind}:${chainId}:${contract.toLowerCase()}:${gameId}:${address.toLowerCase()}`;
}

export function saveFleetMask(
  chainId: number,
  contract: string,
  gameId: string,
  address: string,
  mask: bigint,
): void {
  try {
    localStorage.setItem(key("fleet", chainId, contract, gameId, address), mask.toString(10));
  } catch {
    // storage unavailable (private mode) — gameplay still works in-session
  }
}

export function loadFleetMask(
  chainId: number,
  contract: string,
  gameId: string,
  address: string,
): bigint | null {
  try {
    const raw = localStorage.getItem(key("fleet", chainId, contract, gameId, address));
    return raw ? BigInt(raw) : null;
  } catch {
    return null;
  }
}

export type ShotResult = "hit" | "miss";
export type ShotRecord = Record<number, ShotResult>;

export function saveShotRecord(
  chainId: number,
  contract: string,
  gameId: string,
  address: string,
  record: ShotRecord,
): void {
  try {
    localStorage.setItem(
      key("shots", chainId, contract, gameId, address),
      JSON.stringify(record),
    );
  } catch {
    // ignore
  }
}

export function loadShotRecord(
  chainId: number,
  contract: string,
  gameId: string,
  address: string,
): ShotRecord {
  try {
    const raw = localStorage.getItem(key("shots", chainId, contract, gameId, address));
    return raw ? (JSON.parse(raw) as ShotRecord) : {};
  } catch {
    return {};
  }
}

export function saveLastGame(gameId: string): void {
  try {
    localStorage.setItem("cb:lastGame", gameId);
  } catch {
    // ignore
  }
}

export function loadLastGame(): string | null {
  try {
    return localStorage.getItem("cb:lastGame");
  } catch {
    return null;
  }
}
