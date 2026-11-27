/**
 * Ethers v6 wrapper around the ConfidentialBattleship contract.
 */
import {
  Contract,
  type ContractRunner,
  type Provider,
  type Signer,
  type TransactionReceipt,
} from "ethers";
import { BATTLESHIP_ABI, type PhaseValue } from "./abi";
import { CONTRACT_ADDRESS } from "./config";

export interface GameState {
  player1: string;
  player2: string;
  phase: PhaseValue;
  currentTurn: string;
  shotsBy1: bigint;
  shotsBy2: bigint;
  winner: string;
}

export interface GameHandles {
  /** My fleet board handle (decryptable only by me). Zero until placed. */
  myBoard: string;
  myFleetValid: string;
  opponentFleetValid: string;
  myHits: string;
  opponentHits: string;
  lastShotHit: string;
  winnerCode: string;
}

export function getContract(runner: ContractRunner): Contract {
  return new Contract(CONTRACT_ADDRESS, BATTLESHIP_ABI, runner);
}

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";
export const isZeroAddress = (a: string) =>
  !a || a.toLowerCase() === ZERO_ADDRESS;

export async function fetchGame(
  provider: Provider,
  gameId: bigint,
): Promise<GameState> {
  const contract = getContract(provider);
  const g = await contract.getGame(gameId);
  return {
    player1: g[0] as string,
    player2: g[1] as string,
    phase: Number(g[2]) as PhaseValue,
    currentTurn: g[3] as string,
    shotsBy1: BigInt(g[4]),
    shotsBy2: BigInt(g[5]),
    winner: g[6] as string,
  };
}

/**
 * Fetch the encrypted handles the UI needs. `me`/`opponent` may be the zero
 * address for spectators; board/hits lookups for non-players revert, so they
 * are only requested when the address is actually in the game.
 */
export async function fetchHandles(
  provider: Provider,
  gameId: bigint,
  me: string | null,
  opponent: string | null,
  blockTag?: number,
): Promise<GameHandles> {
  const contract = getContract(provider);
  const overrides = blockTag !== undefined ? { blockTag } : {};
  const zero =
    "0x0000000000000000000000000000000000000000000000000000000000000000";
  const [myBoard, myFleetValid, opponentFleetValid, myHits, opponentHits, lastShotHit, winnerCode] =
    await Promise.all([
      me ? contract.getBoard(gameId, me, overrides) : Promise.resolve(zero),
      me ? contract.getFleetValid(gameId, me, overrides) : Promise.resolve(zero),
      opponent
        ? contract.getFleetValid(gameId, opponent, overrides)
        : Promise.resolve(zero),
      me ? contract.getHits(gameId, me, overrides) : Promise.resolve(zero),
      opponent
        ? contract.getHits(gameId, opponent, overrides)
        : Promise.resolve(zero),
      contract.getLastShotHit(gameId, overrides),
      contract.getWinnerCode(gameId, overrides),
    ]);
  return {
    myBoard: myBoard as string,
    myFleetValid: myFleetValid as string,
    opponentFleetValid: opponentFleetValid as string,
    myHits: myHits as string,
    opponentHits: opponentHits as string,
    lastShotHit: lastShotHit as string,
    winnerCode: winnerCode as string,
  };
}

/** Create a game; resolves with the new gameId parsed from the receipt. */
export async function createGame(signer: Signer): Promise<bigint> {
  const contract = getContract(signer);
  const tx = await contract.createGame();
  const receipt: TransactionReceipt = await tx.wait();
  for (const log of receipt.logs) {
    try {
      const parsed = contract.interface.parseLog(log);
      if (parsed?.name === "GameCreated") return BigInt(parsed.args[0]);
    } catch {
      // not one of our logs
    }
  }
  throw new Error("GameCreated event not found in transaction receipt.");
}

export async function joinGame(signer: Signer, gameId: bigint): Promise<void> {
  const contract = getContract(signer);
  const tx = await contract.joinGame(gameId);
  await tx.wait();
}

export async function placeFleet(
  signer: Signer,
  gameId: bigint,
  encBoardHandle: string,
  inputProof: string,
): Promise<void> {
  const contract = getContract(signer);
  const tx = await contract.placeFleet(gameId, encBoardHandle, inputProof);
  await tx.wait();
}

/**
 * Fire at a cell. Returns the receipt so the caller can read `lastShotHit`
 * pinned to that block (the handle then provably belongs to this shot).
 */
export async function fire(
  signer: Signer,
  gameId: bigint,
  cell: number,
): Promise<TransactionReceipt> {
  const contract = getContract(signer);
  const tx = await contract.fire(gameId, cell);
  return tx.wait();
}

export async function finalizeGame(
  signer: Signer,
  gameId: bigint,
  abiEncodedCleartexts: string,
  decryptionProof: string,
): Promise<void> {
  const contract = getContract(signer);
  const tx = await contract.finalizeGame(
    gameId,
    abiEncodedCleartexts,
    decryptionProof,
  );
  await tx.wait();
}

const ERROR_MESSAGES: Record<string, string> = {
  GameNotFound: "That game ID doesn't exist yet.",
  WrongPhase: "That action isn't available in the game's current phase.",
  NotAPlayer: "Your wallet isn't a player in this game.",
  CannotPlayYourself: "You can't join your own game — share the ID with an opponent.",
  FleetAlreadyPlaced: "You've already placed your fleet in this game.",
  NotYourTurn: "It's not your turn yet.",
  InvalidCell: "That cell is off the board.",
  CellAlreadyTargeted: "You've already fired at that cell.",
  NoWinnerYet: "Nobody has sunk all 7 ship cells yet.",
};

/** Turn an ethers/contract error into a short human-readable message. */
export function friendlyError(err: unknown): string {
  if (err instanceof Error) {
    const anyErr = err as Error & { data?: string; revert?: { name?: string } };
    const name = anyErr.revert?.name;
    if (name && ERROR_MESSAGES[name]) return ERROR_MESSAGES[name];
    // ethers v6 surfaces the custom error name in the message for reverts.
    for (const key of Object.keys(ERROR_MESSAGES)) {
      if (err.message.includes(key)) return ERROR_MESSAGES[key];
    }
    if (/user rejected|denied/i.test(err.message)) {
      return "Transaction rejected in wallet.";
    }
    if (/insufficient funds/i.test(err.message)) {
      return "Insufficient funds for gas.";
    }
    return err.message.length > 220 ? `${err.message.slice(0, 220)}…` : err.message;
  }
  return String(err);
}
