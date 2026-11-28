# Confidential Battleship — contract notes

Two-player Battleship on a 6×6 board, built on Zama's FHEVM (`@fhevm/solidity` v0.11). Both fleets live onchain
**encrypted**; shots are resolved under FHE and only the hit/miss result of the fired cell ever becomes public. The game
cannot be played on a transparent chain — if the boards were public, there would be no game.

## Files

- `contracts/ConfidentialBattleship.sol` — the game contract
- `test/ConfidentialBattleship.ts` — mock test suite (8 tests, `@fhevm/hardhat-plugin`)

## How it works

### Board representation

Each fleet is a single encrypted 64-bit bitmask (`euint64`): bit _i_ set ⇔ cell _i_ occupied, where
`cell = row * 6 + col` (36 cells). Ships are sizes 3 + 2 + 2 = **7 cells**. A bitmask keeps every operation to a handful
of FHE ops (AND / shift / compare) instead of 36 per-cell ciphertexts, which keeps gas and latency sane.

### Game flow (phases)

`WaitingForPlayers → Placing → Active → Finished`

1. `createGame()` — caller becomes player1. Returns a `gameId`; many games can coexist.
2. `joinGame(gameId)` — a second player joins.
3. `placeFleet(gameId, encBoard, inputProof)` — each player submits their fleet as an encrypted bitmask. When both have
   placed, the game becomes `Active`, player1 first.
4. `fire(gameId, cell)` — players strictly alternate. Coordinates are public (as in real Battleship); the board is not.
   Re-firing at the same cell reverts (tracked with a public shots bitmask).
5. `finalizeGame(gameId, abiEncodedCleartexts, decryptionProof)` — once someone has hit all 7 ship cells, anyone can
   finalize (see "Verifiable winner" below).

### What stays encrypted, what becomes public

| Data                            | Visibility                                                                                              |
| ------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Fleet bitmask                   | Encrypted; decryptable **only by its owner** (ACL). The opponent cannot decrypt it (covered by a test). |
| Fleet legality flag             | Encrypted, but **publicly decryptable** — anyone can verify a fleet was legal.                          |
| Hit/miss of each shot           | Computed under FHE, then made **publicly decryptable**.                                                 |
| Running hit counts              | Encrypted, **publicly decryptable** after every shot (public scoreboard).                               |
| Winner code (0/1/2)             | Encrypted, **publicly decryptable**; verified onchain at finalize.                                      |
| Shot coordinates, turns, phases | Plaintext (public game state).                                                                          |

"Publicly decryptable" means anyone can decrypt the value through the relayer with no key — the value is revealed, but
nothing else about the board leaks. A hit reveals one cell's occupancy (exactly like calling "hit" in real Battleship);
a miss reveals one empty cell. The remaining cells stay hidden.

### Fleet legality, enforced onchain

At placement, the contract counts occupied cells with an FHE population count (SWAR algorithm over `euint64`: shifts,
ANDs, adds). Exactly 7 ⇒ fleet stored as submitted. Any other count ⇒ the fleet is replaced (via `FHE.select`) with a
fully-occupied board, so every opponent shot hits and the illegal placement only hurts its owner. The legality flag is
publicly decryptable either way, so cheating is both useless and visible.

**Known simplification:** ship _shapes_ (contiguity; sizes 3/2/2) are not enforced onchain — only the total
occupied-cell count. Enforcing shapes would need encrypted pattern matching over all placements, which is
disproportionately expensive for a demo-scale game. The frontend should guide players to place legal ships; the contract
guarantees the fleet size and that illegal fleets lose fast.

### Verifiable winner (no oracle callbacks)

An encrypted winner code (0 = none, 1 = player1, 2 = player2) is updated on every shot via `FHE.select(hits == 7, …)`
and made publicly decryptable. To finish the game, anyone publicly decrypts the code through the relayer and calls
`finalizeGame` with the result and its KMS decryption proof; the contract verifies the KMS signatures with
`FHE.checkSignatures` before recording the winner. The outcome is therefore verified onchain and cannot be forged — and
because finalization is a separate, permissionless step, the flow is naturally async-friendly (public decryption on
Sepolia takes a few seconds; the game simply waits in `Active` until someone finalizes).

### Async design

Every state-changing step is a single transaction; results (hit/miss, score, winner code) are read afterwards by public
decryption. There are no decryption-oracle callbacks in the hot path, so the frontend flow is: send tx → wait for
receipt → publicly decrypt the result handles → render. This matches the ~5s decryption latency observed on Sepolia
without blocking gameplay on it.

## Running the tests

```bash
npm install          # already done in this checkout
npx hardhat compile
npx hardhat test     # full suite (template FHECounter + ConfidentialBattleship)
npx hardhat test test/ConfidentialBattleship.ts   # Battleship only
```

Tests run against the FHEVM mock (local, no network, no keys). They cover: game creation/join and phase transitions,
legal fleet acceptance, illegal-fleet replacement, miss/hit resolution with turn alternation, double-fire and off-board
reverts, fleet privacy (opponent decryption attempt fails), premature-finalize revert, and a complete game played to a
verified winner.

## Status

- **Sepolia deployment** — not deployed yet; deployment uses the project owner's wallet. A deploy script is ready at
  `deploy/deployBattleship.ts` (tag `ConfidentialBattleship`): set `MNEMONIC` and `INFURA_API_KEY` via
  `npx hardhat vars set`, fund the deployer with Sepolia ETH, then run
  `npx hardhat deploy --network sepolia --tags ConfidentialBattleship`.
- **Frontend** — done (`frontend/`, Vite + React + `@zama-fhe/relayer-sdk`): ship placement, battle view, and the async
  decryption flow. Build is clean and a full game was smoke-tested on a local chain; see `frontend/README.md` for what
  is verified vs. pending live Sepolia play.
- **Ship-shape enforcement** — deferred (see above).
- **Abandonment/timeouts** — a player who never places or never fires stalls the game; acceptable for the demo scope.
