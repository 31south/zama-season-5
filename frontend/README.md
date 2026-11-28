# Confidential Battleship — frontend

Playable web frontend for the `ConfidentialBattleship` contract (`../contracts/ConfidentialBattleship.sol`, see
`../BATTLESHIP.md` for the contract design). Two players place encrypted fleets on a 6×6 board; shots are resolved under
FHE and only hit/miss results are ever revealed.

## Stack

- **Vite + React + TypeScript**
- **ethers v6** for contract calls (MetaMask via `window.ethereum`)
- **@zama-fhe/relayer-sdk 0.4.x** (web build) for FHE input encryption, public decryption, and EIP-712-authorized user
  decryption — the version line matching `@fhevm/solidity` 0.11.1. (The deprecated `zama-fhe` / `fhevmjs` packages are
  not used.)

## Run it

```bash
cd frontend
npm install
cp .env.example .env   # then fill in VITE_CONTRACT_ADDRESS after deployment
npm run dev            # http://localhost:5173
npm run build          # production build into dist/
npm run preview        # serve the production build
```

## Configuration

| Env var                 | Meaning                                                                                           |
| ----------------------- | ------------------------------------------------------------------------------------------------- |
| `VITE_CONTRACT_ADDRESS` | Deployed `ConfidentialBattleship` address. Empty until deployment — the app shows a setup notice. |
| `VITE_CHAIN_ID`         | `11155111` (Sepolia, default — the submission target) or `31337` (local Hardhat).                 |

**Sepolia is required for actual gameplay.** Fleet encryption and all decryption go through Zama's relayer HTTP service,
which only serves real networks. On a local Hardhat chain the wallet connects and plain calls (create/join/read state)
work, but the FHE steps are disabled with an explanatory banner — there is no local relayer to talk to (the Hardhat
plugin's mock is in-process only).

### Hosting note (WASM threads)

The relayer SDK's WASM can use multiple threads when the page is cross-origin isolated. `vite dev`/`vite preview`
already send `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`. If you host
`dist/` elsewhere, set the same headers for best performance — without them the SDK still works, just single-threaded.

## How the UI maps to the contract

| UI step                                                                | Contract / SDK call                                                                                                                           |
| ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Create game                                                            | `createGame()` → game ID parsed from the `GameCreated` event                                                                                  |
| Join game                                                              | `joinGame(gameId)`                                                                                                                            |
| Place ships (3+2+2, rotate with **R**, click a placed ship to move it) | UI builds the 36-bit mask → `createEncryptedInput(...).add64(mask).encrypt()` → `placeFleet(gameId, handle, inputProof)`                      |
| Fire                                                                   | `fire(gameId, cell)` → read `getLastShotHit` **pinned to the receipt block** → `publicDecrypt` (~5s on Sepolia; UI shows a "resolving" state) |
| Scoreboard                                                             | `getHits` handles → `publicDecrypt` (cached per handle)                                                                                       |
| Fleet legality badge                                                   | `getFleetValid` handle → `publicDecrypt`                                                                                                      |
| Your fleet view                                                        | Your placed mask (kept in `localStorage`) + opponent's public shot mask; fallback button user-decrypts `getBoard` via EIP-712                 |
| Finalize                                                               | `publicDecrypt(getWinnerCode)` → `finalizeGame(gameId, abiEncodedClearValues, decryptionProof)` (contract verifies KMS signatures)            |

Notes on data the contract deliberately does not keep in plaintext:

- **Per-cell results of your shots**: the chain stores only the latest shot's result handle plus running hit counts. The
  UI records each of your shot results as it resolves (persisted in `localStorage`), so your target grid stays complete
  across reloads in the same browser.
- **Opponent shots on your fleet**: computed exactly from your own fleet mask ∩ their public shot mask. If you resume in
  a different browser, the "Decrypt my fleet from chain" button recovers your _remaining_ ships (hit cells are cleared
  onchain after each hit, so historical opponent shots can't be classified exactly from chain data alone).
- Game state is polled every 5 seconds; no server or indexer needed.

## What's verified vs. pending

**Verified (2026-11-27):**

- `npm run build` — clean TypeScript + production build (WASM assets and worker glue emitted correctly; SDK lazy-loaded
  as its own chunk).
- Contract mock suite: `npx hardhat test test/ConfidentialBattleship.ts` — 8/8 passing.
- **Full game against a local Hardhat node** (`hardhat node` + `--network localhost`), driven through _this frontend's
  ABI_ and call sequence: deploy → create → join → place both fleets → 7 hits with block-pinned `lastShotHit` public
  decryption → user-decrypt own fleet → public-decrypt winner code → `finalizeGame` → Finished. FHE
  encryption/decryption in that run used the Hardhat plugin's mock engine.
- **Relayer SDK against live Sepolia** (Node entry, read-only): `createInstance(SepoliaConfig)` loaded chain config and
  fetched FHE keys from Zama's relayer; `createEncryptedInput().add64(mask).encrypt()` completed the input-proof
  round-trip (32-byte handle, 230-byte proof); `generateKeypair` + `createEIP712` work.
- `vite preview` serves the app with COOP/COEP headers.

**Pending Sepolia deployment (by design — no keys handled here):**

- The contract is **not deployed yet**. After deploying with the project owner's wallet, set `VITE_CONTRACT_ADDRESS` and
  the full browser flow (MetaMask → encrypt → place → fire → decrypt → finalize) can be exercised end-to-end on Sepolia.
- Browser WASM path (`initSDK` in a real browser) is built and bundled but has not been run in an actual browser in this
  environment.
- `publicDecrypt` / `userDecrypt` against a live game contract (needs the deployment above).

## File map

```
src/
  App.tsx                  wallet, lobby, game screens, polling, actions
  components/
    Grid.tsx               6x6 board renderer (A–F / 1–6 labels)
    PlacementGrid.tsx      ship placement (preview, rotate, random, clear)
  lib/
    config.ts              env-driven config + network table
    abi.ts                 ConfidentialBattleship ABI + Phase enum
    board.ts               cell/mask math, placement validation
    battleship.ts          ethers contract wrapper + friendly errors
    fhe.ts                 relayer SDK wrapper (encrypt / public & user decrypt)
    storage.ts             localStorage: fleet mask, shot results, last game
```
