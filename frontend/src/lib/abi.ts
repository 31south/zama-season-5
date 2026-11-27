/**
 * ABI for ConfidentialBattleship (contracts/ConfidentialBattleship.sol).
 * Encrypted types (euint64/ebool/euint8, externalEuint64) are bytes32 on the wire.
 */
export const BATTLESHIP_ABI = [
  // --- writes ---
  {
    type: "function",
    name: "createGame",
    stateMutability: "nonpayable",
    inputs: [],
    outputs: [{ name: "gameId", type: "uint256" }],
  },
  {
    type: "function",
    name: "joinGame",
    stateMutability: "nonpayable",
    inputs: [{ name: "gameId", type: "uint256" }],
    outputs: [],
  },
  {
    type: "function",
    name: "placeFleet",
    stateMutability: "nonpayable",
    inputs: [
      { name: "gameId", type: "uint256" },
      { name: "encBoard", type: "bytes32" },
      { name: "inputProof", type: "bytes" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "fire",
    stateMutability: "nonpayable",
    inputs: [
      { name: "gameId", type: "uint256" },
      { name: "cell", type: "uint8" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "finalizeGame",
    stateMutability: "nonpayable",
    inputs: [
      { name: "gameId", type: "uint256" },
      { name: "abiEncodedCleartexts", type: "bytes" },
      { name: "decryptionProof", type: "bytes" },
    ],
    outputs: [],
  },
  // --- reads ---
  {
    type: "function",
    name: "nextGameId",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "getGame",
    stateMutability: "view",
    inputs: [{ name: "gameId", type: "uint256" }],
    outputs: [
      { name: "player1", type: "address" },
      { name: "player2", type: "address" },
      { name: "phase", type: "uint8" },
      { name: "currentTurn", type: "address" },
      { name: "shotsBy1", type: "uint64" },
      { name: "shotsBy2", type: "uint64" },
      { name: "winner", type: "address" },
    ],
  },
  {
    type: "function",
    name: "getBoard",
    stateMutability: "view",
    inputs: [
      { name: "gameId", type: "uint256" },
      { name: "player", type: "address" },
    ],
    outputs: [{ name: "", type: "bytes32" }],
  },
  {
    type: "function",
    name: "getFleetValid",
    stateMutability: "view",
    inputs: [
      { name: "gameId", type: "uint256" },
      { name: "player", type: "address" },
    ],
    outputs: [{ name: "", type: "bytes32" }],
  },
  {
    type: "function",
    name: "getHits",
    stateMutability: "view",
    inputs: [
      { name: "gameId", type: "uint256" },
      { name: "player", type: "address" },
    ],
    outputs: [{ name: "", type: "bytes32" }],
  },
  {
    type: "function",
    name: "getLastShotHit",
    stateMutability: "view",
    inputs: [{ name: "gameId", type: "uint256" }],
    outputs: [{ name: "", type: "bytes32" }],
  },
  {
    type: "function",
    name: "getWinnerCode",
    stateMutability: "view",
    inputs: [{ name: "gameId", type: "uint256" }],
    outputs: [{ name: "", type: "bytes32" }],
  },
  // --- events ---
  {
    type: "event",
    name: "GameCreated",
    inputs: [
      { name: "gameId", type: "uint256", indexed: true },
      { name: "player1", type: "address", indexed: true },
    ],
  },
  {
    type: "event",
    name: "GameJoined",
    inputs: [
      { name: "gameId", type: "uint256", indexed: true },
      { name: "player2", type: "address", indexed: true },
    ],
  },
  {
    type: "event",
    name: "FleetPlaced",
    inputs: [
      { name: "gameId", type: "uint256", indexed: true },
      { name: "player", type: "address", indexed: true },
    ],
  },
  {
    type: "event",
    name: "GameStarted",
    inputs: [{ name: "gameId", type: "uint256", indexed: true }],
  },
  {
    type: "event",
    name: "ShotFired",
    inputs: [
      { name: "gameId", type: "uint256", indexed: true },
      { name: "shooter", type: "address", indexed: true },
      { name: "cell", type: "uint8", indexed: false },
    ],
  },
  {
    type: "event",
    name: "GameFinished",
    inputs: [
      { name: "gameId", type: "uint256", indexed: true },
      { name: "winner", type: "address", indexed: true },
    ],
  },
  // --- errors ---
  { type: "error", name: "GameNotFound", inputs: [] },
  { type: "error", name: "WrongPhase", inputs: [] },
  { type: "error", name: "NotAPlayer", inputs: [] },
  { type: "error", name: "CannotPlayYourself", inputs: [] },
  { type: "error", name: "FleetAlreadyPlaced", inputs: [] },
  { type: "error", name: "NotYourTurn", inputs: [] },
  { type: "error", name: "InvalidCell", inputs: [] },
  { type: "error", name: "CellAlreadyTargeted", inputs: [] },
  { type: "error", name: "NoWinnerYet", inputs: [] },
] as const;

/** Game phases, mirroring the contract enum. */
export const Phase = {
  WaitingForPlayers: 0,
  Placing: 1,
  Active: 2,
  Finished: 3,
} as const;

export type PhaseValue = (typeof Phase)[keyof typeof Phase];
