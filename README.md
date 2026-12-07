# Confidential Battleship

Two-player Battleship on a 6×6 board where **both fleets live onchain encrypted**. Shots are resolved under fully
homomorphic encryption (Zama's FHEVM) and only the hit/miss result of the fired cell ever becomes public. The game
cannot exist on a transparent chain — if the boards were public, there would be no game.

Built for the **Zama Developer Program — Mainnet Season 5 (Confidential Gaming)**, targeting deployment on Ethereum
Sepolia.

## How it works

- Each fleet is a single encrypted 64-bit bitmask (`euint64`): 36 cells, ships of sizes 3 + 2 + 2 = 7 occupied cells.
- `createGame()` / `joinGame(gameId)` — two players, many concurrent games.
- `placeFleet(gameId, encBoard, inputProof)` — fleets submitted encrypted. The contract counts occupied cells under FHE;
  an illegal fleet is replaced with a fully-occupied board, so cheating only hurts the cheater.
- `fire(gameId, cell)` — strict alternation; hit/miss computed under FHE and made publicly decryptable. Nothing else
  about either board leaks.
- `finalizeGame(gameId, cleartexts, decryptionProof)` — the winner code is publicly decrypted through the relayer and
  verified onchain against the KMS signatures, so the outcome cannot be forged.

Full design notes: [`BATTLESHIP.md`](./BATTLESHIP.md). Frontend details: [`frontend/README.md`](./frontend/README.md).

## Repository layout

| Path                                   | Contents                                                   |
| -------------------------------------- | ---------------------------------------------------------- |
| `contracts/ConfidentialBattleship.sol` | The game contract                                          |
| `test/ConfidentialBattleship.ts`       | Mock test suite (8 tests, `@fhevm/hardhat-plugin`)         |
| `deploy/deployBattleship.ts`           | Sepolia deployment script (tag `ConfidentialBattleship`)   |
| `frontend/`                            | Vite + React + TypeScript UI using `@zama-fhe/relayer-sdk` |

## Run the tests

```bash
npm install
npx hardhat compile
npx hardhat test test/ConfidentialBattleship.ts   # 8/8 passing
```

Tests run against the FHEVM mock — local, no network, no keys. They cover phase transitions, legal/illegal fleet
handling, hit/miss resolution with turn alternation, double-fire and off-board reverts, fleet privacy (an opponent
decryption attempt fails), premature-finalize revert, and a complete game played to a verified winner.

## Deploy to Sepolia

Set your own vars first — the config falls back to a public test mnemonic and a placeholder Infura key if these are
unset:

```bash
npx hardhat vars set MNEMONIC
npx hardhat vars set INFURA_API_KEY
npx hardhat deploy --network sepolia --tags ConfidentialBattleship
```

Fund the deployer (account 0 of the mnemonic) with Sepolia ETH first. Then set `VITE_CONTRACT_ADDRESS` in
`frontend/.env` (see `frontend/.env.example`) and run `npm run build` in `frontend/`.

## Frontend

```bash
cd frontend
npm install
cp .env.example .env   # fill in VITE_CONTRACT_ADDRESS after deployment
npm run dev            # http://localhost:5173
```

Sepolia is required for real gameplay: fleet encryption and decryption go through Zama's relayer, which only serves real
networks. See `frontend/README.md` for the full UI-to-contract mapping and hosting notes (COOP/COEP headers).

## Status

- ✅ Contract + mock tests (8/8)
- ✅ Frontend (build clean; full game smoke-tested on a local chain; relayer round-trip verified against live Sepolia)
- ✅ Sepolia deployment — `0x61e1eAE480a3fA87AA79ed3b054Fb3aE8E1b6909`
  ([Sepolia Etherscan](https://sepolia.etherscan.io/address/0x61e1eAE480a3fA87AA79ed3b054Fb3aE8E1b6909))
- ⏳ Live two-wallet playtest on Sepolia
- ⏳ Demo site, video pitch, submission

## Credits

Scaffolded from Zama's official [fhevm-hardhat-template](https://github.com/zama-ai/fhevm-hardhat-template)
(`@fhevm/solidity` v0.11). The template's `FHECounter` example is still present for reference but is not part of the
game.
