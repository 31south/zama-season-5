# Confidential Battleship — live work log for a doc-generating agent

Created Tue Dec 1, 2026 ~5:47 PM CST (America/Chicago), in response to the user asking (2026-12-01T23:30:04Z) how a
doc-generating agent can follow along with this project. This file is the curated, work-product-only log: decisions,
progress, blockers, and file map. It contains no private chat content, no keys, no wallet addresses, and no account
identifiers. Contract addresses, tx hashes, and demo URLs are safe to add here when they exist; mnemonics, private keys,
seed phrases, and API keys never go in this file, in chat, or in email — terminal-only via `hardhat vars`.

**How to use:** the doc agent reads this file (plus the repo docs below) instead of the chat. Muse appends a dated entry
here at each milestone (deploy, playtest, demo live, video recorded, X thread posted, submitted). Suggested home once
the user picks a route: the GitHub repo (github.com/31south/zama-season-5) as `WORKLOG.md`, or this goal workspace file
shared as-is.

## Project in one paragraph

Confidential Battleship is a two-player asynchronous Battleship game for the Zama Developer Program Mainnet Season 5
(Confidential Gaming). Both fleets stay encrypted onchain (FHEVM, `@fhevm/solidity` 0.11.1) as `euint64` bitmasks on a
6×6 board (ships 3+2+2); shots resolve under FHE with only hit/miss publicly decryptable, fleet legality is checked
onchain, and the winner is verified at finalize via public-decryption proof (`FHE.checkSignatures`). Frontend: Vite +
React 19 + TypeScript, ethers v6, `@zama-fhe/relayer-sdk` 0.4.5. Deadline: Dec 14, 2026 23:59 AOE (= Dec 15, 05:59 CST).
Prize pool 5,000 cUSDT (2,500 / 1,500 / 1,000); the user's share is earmarked for childhood cancer research.

## Status as of Dec 1, 2026

Done:

- Concept picked 2026-11-27: Confidential Battleship (two-player async flow + privacy protocol as the originality
  pivot).
- Contract written and mock-tested 2026-11-27: `contracts/ConfidentialBattleship.sol` in `~/workspace/zama-season5`;
  full suite 11 passing + 1 pending (Sepolia-only), re-verified Dec 1.
- Frontend built 2026-11-27 (ship placement, lobby, battle view, async decryption flow); production build clean,
  re-verified Dec 1.
- Deploy script added and tested locally. CI fixes committed locally as `d45a9db` (format, NatSpec, test types, eslint
  ignores) — **not yet pushed** to github.com/31south/zama-season5 (local `main` is 1 commit ahead of `origin/main` at
  `7546119`; branch tracks `upstream/main`, so push explicitly to `origin`).
- Dev server kept alive by a 5-minute watchdog cron (`battleship-dev-server-watchdog`); production play reads state from
  Sepolia/relayer at each round's end, no dev server involved.
- Video script + demo plan finished 2026-11-28: `files/video-script-and-demo-plan-2026-11-28.md` (recording waits on the
  real Sepolia deploy so address/timing are on camera).
- Submission packet finished 2026-12-01: `files/submission-packet-2026-12-01.md` — ready-to-paste 6-post X thread (the
  form asks for "a thread or article published on X") and draft form answers, with three placeholders (demo, contract,
  video links) to fill on deploy day. Do not post until the game is live.

Blocked / waiting on the user (no action needed from the doc agent):

- **Sepolia deployment** waits on the signing-route choice: (a) user types `npx hardhat vars set MNEMONIC` and
  `npx hardhat vars set INFURA_API_KEY` in a terminal here, then deploy with
  `npx hardhat deploy --network sepolia --tags ConfidentialBattleship`; or (b) user deploys from their own machine and
  shares only the contract address. Hardhat vars are currently unset, so a deploy from this checkout would fall back to
  the public test mnemonic — do not deploy until vars are set. The user said Nov 28/29 to stand by for their next step
  as the signal.
- **Push of `d45a9db`** needs the user's GitHub auth (no credential helper stored here).
- **Video** must be a real-person pitch by the user (AI video/voice is disqualified); Muse scripts, user records.
- **X thread**: Muse drafts (done), user posts.

Known tradeoffs (documented, accepted): ship shapes guided by frontend, not enforced onchain; strict turn alternation;
no abandonment timeout; ~5 s Sepolia decryption per round drives the async design.

Competitor picture (checked Dec 1): no other Battleship entry in Season 5. Known entries: Sealed Fortune (hidden-number
guessing, Nov 9), Kryphochroma (hidden-hands card game, Nov 22), a smuggling bluffing game (full Sepolia match Nov 19),
Blind Cup (liar's dice, Nov 22).

## File map for the doc agent

Repo (`~/workspace/zama-season5`, github.com/31south/zama-season-5):

- `BATTLESHIP.md` — design notes for the contract.
- `README.md`, `frontend/README.md` — setup and frontend docs.
- `contracts/ConfidentialBattleship.sol`, `test/ConfidentialBattleship.ts`, `deploy/` (ConfidentialBattleship deploy
  script).

Goal workspace (`~/workspace/goals/win-zama-developer-program-season-5/files/`):

- `submission-packet-2026-12-01.md` — X thread + form answers (current).
- `video-script-and-demo-plan-2026-11-28.md` — 3-minute script + demo plan.
- `deploy-day-packet-2026-11-29.md`, `sepolia-deployment-runbook-2026-11-27.md` — deploy sequence and runbook.
- `week2-readiness-2026-11-30.md` — Week 2 (Dec 2–8) deploy window prep: backup faucets, hosting configs, 8-step
  deploy-day sequence.
- `build-plan-nov25-dec14.md` — overall plan to the deadline.

## Log

- 2026-11-22 — Project kicked off; three concepts proposed.
- 2026-11-27 — Battleship picked; template cloned; contract + tests done; frontend done; repo created by the user;
  initial commits pushed.
- 2026-11-28 — Dev-server "crashes" diagnosed as sandbox VM swaps; watchdog added. CI-fix commit `d45a9db` made locally
  (unpushed). Video script + demo plan finished.
- 2026-11-29 — Signing-route safety correction delivered (keys are terminal-only, never chat/email). Blind Cup
  competitor added to picture.
- 2026-11-30 — Readiness re-verified (11 tests green, build clean); Week 2 deploy window prepped.
- 2026-12-01 — Submission packet finished (X thread + form drafts). User asked how a doc-generating agent can follow
  along; this log created as the handoff artifact. Sepolia deploy still waits on the user's signing-route signal.
- 2026-12-02 — Week 2 deploy window (Dec 2–8) opened. Re-verified ~11:47 AM CST: Hardhat 11 passing / 1 pending,
  frontend production build clean (exit 0), dev server HTTP 200 on port 5173 (watchdog healthy), Hardhat vars still
  unset (no MNEMONIC / INFURA_API_KEY, no .env — deploy from this checkout would still fall back to the public test
  mnemonic, so no deploy run), git clean at `d45a9db`, 1 commit ahead of `origin/main` (`7546119`) — push still pending.
  Competitor sweep Dec 2: no other Battleship entry found; one new field entry since Nov 30 — Snare (raid game, hidden
  traps, playable on Sepolia, added Nov 29) — different lane, Battleship remains clear. Deadline Dec 14, 2026 23:59 AOE
  = Dec 15, 05:59 CST (~12 days from Dec 2). Deploy still waits on the user's signing-route signal; worklog home (repo
  `WORKLOG.md` vs shared file vs email) still the user's choice.

- 2026-12-02 (later) — **Sepolia deploy DONE.** User emailed
  `VITE_CONTRACT_ADDRESS=0x61e1eAE480a3fA87AA79ed3b054Fb3aE8E1b6909` (subject \"contract deployed\", 12:28 CST). Muse
  verified on-chain via `eth_getCode` on a public Sepolia RPC: non-empty bytecode at that address (Etherscan Sepolia
  listing lagging at check time). Muse wired `frontend/.env` (`VITE_CONTRACT_ADDRESS` + `VITE_CHAIN_ID=11155111`),
  production build clean with the address embedded, dev server restarted (HTTP 200). Added `frontend/public/_headers`
  with COOP/COEP for Cloudflare Pages (user has a Cloudflare API; free tier for now). Push of `d45a9db` + this log +
  deployment record prepared locally; push still needs the user's GitHub auth. Next: two-wallet playtest, then
  Cloudflare Pages demo deploy.

- 2026-12-04 — **Push landed (c571376).** User pushed via CLI; Muse verified `origin/main = c571376`. CI: Windows
  passed, Unix failed at `prettier:check` (6 files unformatted). Muse fixed formatting locally (commit `cbd24fb`, 11
  tests green) and sent a bundle for the user to push.

- 2026-12-05 — **Dec 5 bundle + demo zip prepared.** Muse committed `aa63204` (README now shows the deployed contract +
  Etherscan link) and packaged `zama-season5-push-2026-12-05.bundle` (`cbd24fb` + `aa63204` on top of `c571376`) plus a
  Cloudflare direct-upload zip of the production build, so the demo no longer waits on the push. Pacing plan set: push +
  demo by Dec 8, playtest Dec 9, video Dec 10–11, thread + submit Dec 12–13.

- 2026-12-07 — **Push landed (fd9a585 "bundle update") + demo LIVE.** User pushed their own commit on top of `c571376`
  (their own formatting pass + `keccak` allowScripts + file renames) and deployed the demo to
  `confidential-battleship.us31south.workers.dev`. Muse verified: demo HTTP 200, COOP `same-origin` + COEP
  `require-corp` headers present, contract address embedded in the JS bundle; `origin/main = fd9a585`. CI on `fd9a585`:
  Windows passed, Unix failed at `prettier:check` (`WORKLOG.md` only). Muse's local `cbd24fb`/`aa63204` were bypassed by
  the user's commit, so local main was reset to `fd9a585` and the formatting fix re-applied here. User also ran a
  Sepolia test suite and it passed. Next: two-wallet playtest (a day early), then video, X thread, submit by Dec 14,
  2026 23:59 AOE.

## Next milestones (in order)

1. ~~User picks signing route → Sepolia deploy~~ — DONE 2026-12-02: `0x61e1eAE480a3fA87AA79ed3b054Fb3aE8E1b6909`.
2. ~~Push to `origin`~~ — DONE 2026-12-07: `origin/main = fd9a585` (user's "bundle update"); CI Unix fix pending
   (WORKLOG.md formatting, fixed locally).
3. Two-wallet playtest on Sepolia (user setting up wallets; starting a day early Dec 7).
4. ~~Demo site live~~ — DONE 2026-12-07: `confidential-battleship.us31south.workers.dev` (HTTP 200, COOP/COEP verified).
5. Record 3-minute real-person video (script ready).
6. Fill the three links in the submission packet; user posts X thread.
7. Submit by Dec 14, 2026 23:59 AOE.
