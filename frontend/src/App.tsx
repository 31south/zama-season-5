import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BrowserProvider, type Provider, type Signer } from "ethers";
import { Phase } from "./lib/abi";
import {
  CONTRACT_ADDRESS,
  EXPECTED_CHAIN_ID,
  isContractConfigured,
  networkInfo,
} from "./lib/config";
import {
  cellsFromMask,
  cellLabel,
  maskHas,
  SHIP_CELLS,
} from "./lib/board";
import {
  createGame,
  fetchGame,
  fetchHandles,
  finalizeGame,
  fire,
  friendlyError,
  isZeroAddress,
  joinGame,
  placeFleet,
  type GameHandles,
  type GameState,
} from "./lib/battleship";
import {
  encryptFleetMask,
  isZeroHandle,
  publicDecryptValues,
  publicDecryptWithProof,
  userDecryptValue,
} from "./lib/fhe";
import {
  loadFleetMask,
  loadLastGame,
  loadShotRecord,
  saveFleetMask,
  saveLastGame,
  saveShotRecord,
  type ShotRecord,
} from "./lib/storage";
import { Grid, type CellKind } from "./components/Grid";
import { PlacementGrid } from "./components/PlacementGrid";

interface Wallet {
  address: string;
  signer: Signer;
  provider: Provider;
  chainId: number;
}

type Role = "player1" | "player2" | "spectator";

const shortAddr = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const sameAddr = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

declare global {
  interface Window {
    ethereum?: {
      request: (args: { method: string; params?: unknown }) => Promise<unknown>;
      on?: (event: string, handler: (...args: unknown[]) => void) => void;
      removeListener?: (event: string, handler: (...args: unknown[]) => void) => void;
    };
  }
}

export default function App() {
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [noWallet, setNoWallet] = useState(false);
  const [connecting, setConnecting] = useState(false);

  const [gameId, setGameId] = useState<bigint | null>(null);
  const [game, setGame] = useState<GameState | null>(null);
  const [handles, setHandles] = useState<GameHandles | null>(null);

  const [myFleetMask, setMyFleetMask] = useState<bigint | null>(null);
  const [decryptedBoard, setDecryptedBoard] = useState<bigint | null>(null);
  const [myShots, setMyShots] = useState<ShotRecord>({});
  const [hitsA, setHitsA] = useState<number | null>(null);
  const [hitsB, setHitsB] = useState<number | null>(null);
  const [fleetValidA, setFleetValidA] = useState<boolean | null>(null);
  const [fleetValidB, setFleetValidB] = useState<boolean | null>(null);
  const [winnerCode, setWinnerCode] = useState<number | null>(null);

  const [busy, setBusy] = useState<string | null>(null);
  const [resolvingCell, setResolvingCell] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [joinIdInput, setJoinIdInput] = useState("");
  const [lastGameId] = useState<string | null>(() => loadLastGame());

  const refreshingRef = useRef(false);

  const configured = isContractConfigured();
  const chainId = wallet?.chainId ?? EXPECTED_CHAIN_ID;
  const net = networkInfo(chainId);
  const wrongNetwork = wallet !== null && wallet.chainId !== EXPECTED_CHAIN_ID;
  const fheAvailable = net.hasRelayer && !wrongNetwork;

  // ----- derived game facts -------------------------------------------------
  const role: Role | null = useMemo(() => {
    if (!game || !wallet) return null;
    if (sameAddr(game.player1, wallet.address)) return "player1";
    if (!isZeroAddress(game.player2) && sameAddr(game.player2, wallet.address))
      return "player2";
    return "spectator";
  }, [game, wallet]);

  const isPlayer = role === "player1" || role === "player2";
  // "A" is me (or player1 for spectators), "B" is the opponent (or player2).
  const addrA = !game
    ? null
    : role === "player2"
      ? game.player2
      : game.player1;
  const addrB = !game
    ? null
    : role === "player2"
      ? game.player1
      : isZeroAddress(game.player2)
        ? null
        : game.player2;

  const shotsMaskA = !game ? 0n : role === "player2" ? game.shotsBy2 : game.shotsBy1;
  const shotsMaskB = !game ? 0n : role === "player2" ? game.shotsBy1 : game.shotsBy2;
  const myTurn =
    !!game && !!wallet && isPlayer && sameAddr(game.currentTurn, wallet.address);
  const placedMe = !!handles && !isZeroHandle(handles.myBoard);
  const someoneWon = hitsA === SHIP_CELLS || hitsB === SHIP_CELLS;

  // ----- wallet -------------------------------------------------------------
  const connect = useCallback(async () => {
    setError(null);
    if (!window.ethereum) {
      setNoWallet(true);
      return;
    }
    setConnecting(true);
    try {
      const provider = new BrowserProvider(window.ethereum as never);
      const signer = await provider.getSigner();
      const address = await signer.getAddress();
      const network = await provider.getNetwork();
      setWallet({
        address,
        signer,
        provider,
        chainId: Number(network.chainId),
      });
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setConnecting(false);
    }
  }, []);

  useEffect(() => {
    const eth = window.ethereum;
    if (!eth?.on) return;
    const onAccounts = () => void connect();
    const onChain = () => window.location.reload();
    eth.on("accountsChanged", onAccounts);
    eth.on("chainChanged", onChain);
    return () => {
      eth.removeListener?.("accountsChanged", onAccounts);
      eth.removeListener?.("chainChanged", onChain);
    };
  }, [connect]);

  const switchNetwork = async () => {
    if (!window.ethereum) return;
    const hexChain = `0x${EXPECTED_CHAIN_ID.toString(16)}`;
    try {
      await window.ethereum.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: hexChain }],
      });
    } catch (e) {
      const code = (e as { code?: number }).code;
      if (code === 4902 && EXPECTED_CHAIN_ID === 31337) {
        await window.ethereum.request({
          method: "wallet_addEthereumChain",
          params: [
            {
              chainId: hexChain,
              chainName: "Hardhat Local",
              rpcUrls: ["http://127.0.0.1:8545"],
              nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
            },
          ],
        });
      } else {
        setError(friendlyError(e));
      }
    }
  };

  // ----- game loading / polling ---------------------------------------------
  const refresh = useCallback(async () => {
    if (!wallet || gameId === null || refreshingRef.current) return;
    refreshingRef.current = true;
    try {
      const g = await fetchGame(wallet.provider, gameId);
      setGame(g);
      // Derive "me"/"opponent" from the fresh game state (not stale role
      // state). Spectators get player1 as "me" for labeling purposes.
      const iAmP2 =
        !isZeroAddress(g.player2) && sameAddr(g.player2, wallet.address);
      const me = iAmP2 ? g.player2 : g.player1;
      const opp = iAmP2
        ? g.player1
        : isZeroAddress(g.player2)
          ? null
          : g.player2;
      const h = await fetchHandles(wallet.provider, gameId, me, opp);
      setHandles(h);

      // Publicly decrypt scoreboard values (cached per handle in fhe.ts).
      if (fheAvailable) {
        const toDecrypt = [h.myHits, h.opponentHits, h.myFleetValid, h.opponentFleetValid];
        if (g.phase === Phase.Active || g.phase === Phase.Finished) {
          toDecrypt.push(h.winnerCode);
        }
        const values = await publicDecryptValues(chainId, toDecrypt);
        const get = (handle: string) => values.get(handle.toLowerCase());
        const ha = get(h.myHits);
        const hb = get(h.opponentHits);
        const va = get(h.myFleetValid);
        const vb = get(h.opponentFleetValid);
        const wc = get(h.winnerCode);
        if (typeof ha === "bigint") setHitsA(Number(ha));
        if (typeof hb === "bigint") setHitsB(Number(hb));
        if (typeof va === "boolean") setFleetValidA(va);
        if (typeof vb === "boolean") setFleetValidB(vb);
        if (typeof wc === "bigint") setWinnerCode(Number(wc));
      }
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      refreshingRef.current = false;
    }
  }, [wallet, gameId, chainId, fheAvailable]);

  useEffect(() => {
    if (gameId === null || !wallet) return;
    void refresh();
    const id = window.setInterval(() => void refresh(), 5000);
    return () => window.clearInterval(id);
  }, [gameId, wallet, refresh]);

  const loadGame = useCallback(
    (id: bigint) => {
      setError(null);
      setNotice(null);
      setGame(null);
      setHandles(null);
      setHitsA(null);
      setHitsB(null);
      setFleetValidA(null);
      setFleetValidB(null);
      setWinnerCode(null);
      setDecryptedBoard(null);
      setGameId(id);
      saveLastGame(id.toString());
      if (wallet) {
        setMyFleetMask(
          loadFleetMask(chainId, CONTRACT_ADDRESS, id.toString(), wallet.address),
        );
        setMyShots(
          loadShotRecord(chainId, CONTRACT_ADDRESS, id.toString(), wallet.address),
        );
      }
    },
    [wallet, chainId],
  );

  // ----- actions --------------------------------------------------------------
  const runAction = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(null);
    }
  };

  const handleCreate = () =>
    runAction("Creating game…", async () => {
      if (!wallet) return;
      const id = await createGame(wallet.signer);
      loadGame(id);
      setNotice(`Game #${id} created. Share the ID with your opponent.`);
    });

  const handleJoin = () =>
    runAction("Joining game…", async () => {
      if (!wallet) return;
      const id = BigInt(joinIdInput.trim());
      await joinGame(wallet.signer, id);
      loadGame(id);
      setNotice(`Joined game #${id}. Place your fleet!`);
    });

  const handleLoad = () => {
    try {
      loadGame(BigInt(joinIdInput.trim()));
    } catch {
      setError("Enter a numeric game ID.");
    }
  };

  const handlePlaceFleet = (mask: bigint) =>
    runAction("Encrypting fleet…", async () => {
      if (!wallet || gameId === null) return;
      const { handle, inputProof } = await encryptFleetMask(
        chainId,
        CONTRACT_ADDRESS,
        wallet.address,
        mask,
      );
      setBusy("Sending placement transaction…");
      await placeFleet(wallet.signer, gameId, handle, inputProof);
      saveFleetMask(chainId, CONTRACT_ADDRESS, gameId.toString(), wallet.address, mask);
      setMyFleetMask(mask);
      setNotice("Fleet placed — encrypted onchain. Waiting for your opponent.");
      await refresh();
    });

  const handleFire = (cell: number) =>
    runAction("Firing…", async () => {
      if (!wallet || gameId === null) return;
      setResolvingCell(cell);
      try {
        const receipt = await fire(wallet.signer, gameId, cell);
        setBusy("Resolving shot (public decryption, ~5s)…");
        // Read lastShotHit pinned to the receipt block so the handle
        // provably belongs to this shot, then publicly decrypt it.
        const h = await fetchHandles(
          wallet.provider,
          gameId,
          addrA,
          addrB,
          receipt.blockNumber,
        );
        const values = await publicDecryptValues(chainId, [h.lastShotHit]);
        const hit = values.get(h.lastShotHit.toLowerCase()) === true;
        setMyShots((prev) => {
          const next = { ...prev, [cell]: hit ? ("hit" as const) : ("miss" as const) };
          saveShotRecord(
            chainId,
            CONTRACT_ADDRESS,
            gameId.toString(),
            wallet.address,
            next,
          );
          return next;
        });
        setNotice(hit ? `Direct hit at ${cellLabel(cell)}!` : `Miss at ${cellLabel(cell)}.`);
        await refresh();
      } finally {
        setResolvingCell(null);
      }
    });

  const handleFinalize = () =>
    runAction("Finalizing…", async () => {
      if (!wallet || gameId === null || !handles) return;
      setBusy("Fetching winner proof…");
      const { value, abiEncodedClearValues, decryptionProof } =
        await publicDecryptWithProof(chainId, handles.winnerCode);
      if (value !== 1n && value !== 2n) {
        setNotice("No winner yet — someone must hit all 7 ship cells first.");
        return;
      }
      setBusy("Recording winner onchain…");
      await finalizeGame(
        wallet.signer,
        gameId,
        abiEncodedClearValues,
        decryptionProof,
      );
      await refresh();
    });

  const handleDecryptMyBoard = () =>
    runAction("Decrypting your fleet…", async () => {
      if (!wallet || !handles) return;
      const value = await userDecryptValue(
        chainId,
        handles.myBoard,
        CONTRACT_ADDRESS,
        wallet.signer,
        wallet.address,
      );
      if (typeof value === "bigint") setDecryptedBoard(value);
    });

  // ----- grid cell kinds -------------------------------------------------------
  const fleetCellKind = useCallback(
    (cell: number): CellKind => {
      const oppShot = maskHas(shotsMaskB, cell);
      if (myFleetMask !== null) {
        const ship = maskHas(myFleetMask, cell);
        if (ship && oppShot) return "ship-hit";
        if (ship) return "ship";
        return oppShot ? "miss" : "water";
      }
      if (decryptedBoard !== null) {
        // Onchain board has hit cells cleared, so opponent shots here can't
        // be classified exactly without the original placement.
        if (maskHas(decryptedBoard, cell)) return "ship";
        return oppShot ? "fired" : "water";
      }
      return oppShot ? "fired" : "water";
    },
    [myFleetMask, decryptedBoard, shotsMaskB],
  );

  const targetCellKind = useCallback(
    (cell: number): CellKind => {
      if (resolvingCell === cell) return "pending";
      const recorded = myShots[cell];
      if (recorded) return recorded;
      return maskHas(shotsMaskA, cell) ? "fired" : "water";
    },
    [myShots, shotsMaskA, resolvingCell],
  );

  const spectatorCellKind = (mask: bigint) => (cell: number): CellKind =>
    maskHas(mask, cell) ? "fired" : "water";

  // ----- render ----------------------------------------------------------------
  const winnerText = (() => {
    if (!game || game.phase !== Phase.Finished || isZeroAddress(game.winner))
      return null;
    if (wallet && sameAddr(game.winner, wallet.address)) return "🏆 You win!";
    if (role === "spectator")
      return `🏆 ${sameAddr(game.winner, game.player1) ? "Player 1" : "Player 2"} wins!`;
    return "💥 Opponent wins — your fleet is sunk.";
  })();

  const fleetBadge = (valid: boolean | null) =>
    valid === null ? null : valid ? (
      <span className="badge badge-ok">fleet verified legal</span>
    ) : (
      <span className="badge badge-bad">illegal fleet — replaced by full board!</span>
    );

  return (
    <div className="app">
      <header className="topbar">
        <div>
          <h1>⚓ Confidential Battleship</h1>
          <p className="subtitle">
            Encrypted fleets on Zama FHEVM — your board never leaves ciphertext.
          </p>
        </div>
        <div className="wallet-box">
          {wallet ? (
            <>
              <span className="mono">{shortAddr(wallet.address)}</span>
              <span className={`badge ${wrongNetwork ? "badge-bad" : "badge-ok"}`}>
                {net.name}
              </span>
            </>
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void connect()}
              disabled={connecting}
            >
              {connecting ? "Connecting…" : "Connect wallet"}
            </button>
          )}
        </div>
      </header>

      {!configured && (
        <div className="banner banner-warn">
          <strong>Setup needed:</strong> no contract address configured. Deploy{" "}
          <span className="mono">ConfidentialBattleship</span>, then set{" "}
          <span className="mono">VITE_CONTRACT_ADDRESS</span> in{" "}
          <span className="mono">frontend/.env</span> (see .env.example) and restart.
        </div>
      )}

      {noWallet && (
        <div className="banner banner-warn">
          No Ethereum wallet detected. Install{" "}
          <a href="https://metamask.io" target="_blank" rel="noreferrer">
            MetaMask
          </a>{" "}
          (or another injected wallet) and reload to play.
        </div>
      )}

      {wrongNetwork && (
        <div className="banner banner-warn">
          You're on <strong>{net.name}</strong>, but this app is configured for{" "}
          <strong>{networkInfo(EXPECTED_CHAIN_ID).name}</strong>.{" "}
          <button type="button" className="btn btn-small" onClick={() => void switchNetwork()}>
            Switch network
          </button>
        </div>
      )}

      {wallet && !net.hasRelayer && !wrongNetwork && (
        <div className="banner banner-info">
          Local dev chain: wallet + plain calls work, but fleet encryption and
          decryption need Zama's relayer (Sepolia only) and are disabled here.
        </div>
      )}

      {error && (
        <div className="banner banner-error" role="alert">
          {error}{" "}
          <button type="button" className="btn btn-small" onClick={() => setError(null)}>
            Dismiss
          </button>
        </div>
      )}
      {notice && (
        <div className="banner banner-info">
          {notice}{" "}
          <button type="button" className="btn btn-small" onClick={() => setNotice(null)}>
            Dismiss
          </button>
        </div>
      )}

      {wallet && gameId === null && (
        <section className="card lobby">
          <h2>Lobby</h2>
          <div className="row gap wrap">
            <button
              type="button"
              className="btn btn-primary"
              disabled={!!busy || !configured}
              onClick={() => void handleCreate()}
            >
              {busy ?? "Create new game"}
            </button>
            {lastGameId && (
              <button
                type="button"
                className="btn"
                disabled={!!busy}
                onClick={() => loadGame(BigInt(lastGameId))}
              >
                Resume game #{lastGameId}
              </button>
            )}
          </div>
          <div className="row gap wrap">
            <input
              className="input"
              placeholder="Game ID"
              inputMode="numeric"
              value={joinIdInput}
              onChange={(e) => setJoinIdInput(e.target.value)}
            />
            <button
              type="button"
              className="btn"
              disabled={!!busy || !configured || !joinIdInput.trim()}
              onClick={() => void handleJoin()}
            >
              Join game
            </button>
            <button
              type="button"
              className="btn"
              disabled={!!busy || !configured || !joinIdInput.trim()}
              onClick={handleLoad}
            >
              Load / spectate
            </button>
          </div>
          <p className="hint subtle">
            Two players, 6×6 board, ships of 3+2+2. Fleets are encrypted onchain;
            only hit/miss results are ever revealed.
          </p>
        </section>
      )}

      {wallet && gameId !== null && (
        <section className="card game">
          <div className="row space-between wrap">
            <h2>
              Game #{gameId.toString()}{" "}
              {role && <span className="badge">{role === "spectator" ? "spectating" : role === "player1" ? "you are Player 1" : "you are Player 2"}</span>}
            </h2>
            <button type="button" className="btn btn-small" onClick={() => setGameId(null)}>
              ← Lobby
            </button>
          </div>

          {!game && <p className="hint">Loading game state…</p>}

          {game && (
            <>
              <div className="scoreboard">
                <div>
                  <span className="score-label">
                    {role === "spectator" ? "Player 1" : "You"} — hits
                  </span>
                  <span className="score-value">
                    {hitsA ?? "…"} / {SHIP_CELLS}
                  </span>
                  {fleetBadge(fleetValidA)}
                </div>
                <div className="turn-indicator">
                  {game.phase === Phase.WaitingForPlayers && "Waiting for opponent…"}
                  {game.phase === Phase.Placing && "Fleet placement"}
                  {game.phase === Phase.Active &&
                    (someoneWon
                      ? "All ship cells hit!"
                      : myTurn
                        ? "🎯 Your turn"
                        : role === "spectator"
                          ? `${sameAddr(game.currentTurn, game.player1) ? "Player 1" : "Player 2"} to fire`
                          : "Opponent's turn…")}
                  {game.phase === Phase.Finished && "Game over"}
                </div>
                <div>
                  <span className="score-label">
                    {role === "spectator" ? "Player 2" : "Opponent"} — hits
                  </span>
                  <span className="score-value">
                    {hitsB ?? "…"} / {SHIP_CELLS}
                  </span>
                  {fleetBadge(fleetValidB)}
                </div>
              </div>

              {game.phase === Phase.WaitingForPlayers && (
                <div className="panel">
                  {role === "player1" ? (
                    <p>
                      Share this game ID with your opponent:{" "}
                      <strong className="mono big">#{gameId.toString()}</strong>{" "}
                      <button
                        type="button"
                        className="btn btn-small"
                        onClick={() => void navigator.clipboard?.writeText(gameId.toString())}
                      >
                        Copy
                      </button>
                    </p>
                  ) : (
                    <p className="hint">Waiting for a second player to join.</p>
                  )}
                </div>
              )}

              {game.phase === Phase.Placing && isPlayer && !placedMe && (
                <PlacementGrid
                  onSubmit={(mask) => void handlePlaceFleet(mask)}
                  busy={busy !== null}
                  disabledReason={
                    fheAvailable
                      ? undefined
                      : "Fleet encryption needs Sepolia (Zama relayer)."
                  }
                />
              )}

              {game.phase === Phase.Placing && isPlayer && placedMe && (
                <p className="hint">
                  ✅ Your fleet is placed (encrypted). Waiting for your opponent
                  to place theirs…
                </p>
              )}

              {(game.phase === Phase.Active || game.phase === Phase.Finished) &&
                isPlayer && (
                  <>
                    <div className="boards">
                      <div>
                        <h3>Your fleet</h3>
                        <Grid cellKind={fleetCellKind} />
                        {myFleetMask === null && decryptedBoard === null && (
                          <p className="hint subtle">
                            Fleet layout not stored in this browser.{" "}
                            <button
                              type="button"
                              className="btn btn-small"
                              disabled={!!busy || !fheAvailable}
                              onClick={() => void handleDecryptMyBoard()}
                            >
                              Decrypt my fleet from chain
                            </button>
                          </p>
                        )}
                        {decryptedBoard !== null && myFleetMask === null && (
                          <p className="hint subtle">
                            Showing remaining ships (hit cells are cleared onchain
                            after each hit, so past opponent shots can't be
                            classified exactly).
                          </p>
                        )}
                      </div>
                      <div>
                        <h3>Target grid</h3>
                        <Grid
                          cellKind={targetCellKind}
                          interactive={game.phase === Phase.Active && myTurn && !busy && !someoneWon}
                          onCellClick={(cell) => void handleFire(cell)}
                          highlightCell={resolvingCell}
                        />
                        <p className="hint subtle">
                          {game.phase === Phase.Active
                            ? myTurn
                              ? "Click a cell to fire. The result is resolved under FHE, then publicly decrypted."
                              : "Waiting for your opponent to fire…"
                            : "Final target grid."}
                        </p>
                      </div>
                    </div>

                    {busy && <p className="busy">⏳ {busy}</p>}

                    {game.phase === Phase.Active && someoneWon && (
                      <div className="panel">
                        <p>
                          {winnerCode === 1 || winnerCode === 2
                            ? "The winner code is decrypted. Anyone can finalize — the contract verifies the KMS proof onchain."
                            : "Someone has hit all 7 ship cells. Finalize to verify the winner onchain."}
                        </p>
                        <button
                          type="button"
                          className="btn btn-primary"
                          disabled={!!busy || !fheAvailable}
                          onClick={() => void handleFinalize()}
                        >
                          Finalize game (verify winner onchain)
                        </button>
                      </div>
                    )}
                  </>
                )}

              {(game.phase === Phase.Active || game.phase === Phase.Finished) &&
                role === "spectator" && (
                  <div className="boards">
                    <div>
                      <h3>Player 1's shots</h3>
                      <Grid cellKind={spectatorCellKind(game.shotsBy1)} />
                    </div>
                    <div>
                      <h3>Player 2's shots</h3>
                      <Grid cellKind={spectatorCellKind(game.shotsBy2)} />
                    </div>
                  </div>
                )}

              {winnerText && (
                <div className="panel winner">
                  <p className="big">{winnerText}</p>
                  <p className="hint subtle">
                    Winner verified onchain via KMS-signed public decryption.{" "}
                    {net.explorer && (
                      <a
                        href={`${net.explorer}/address/${CONTRACT_ADDRESS}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        View contract
                      </a>
                    )}
                  </p>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={!!busy}
                    onClick={() => void handleCreate()}
                  >
                    Play again
                  </button>
                </div>
              )}

              <p className="hint subtle mono">
                P1 {shortAddr(game.player1)} · P2{" "}
                {isZeroAddress(game.player2) ? "—" : shortAddr(game.player2)} ·
                contract {shortAddr(CONTRACT_ADDRESS)}
                {cellsFromMask(shotsMaskA).length > 0 &&
                  ` · your shots: ${cellsFromMask(shotsMaskA).map(cellLabel).join(", ")}`}
              </p>
            </>
          )}
        </section>
      )}

      {!wallet && (
        <section className="card">
          <h2>How it works</h2>
          <ol className="how">
            <li>Connect a wallet and create a game (or join one by ID).</li>
            <li>
              Place ships of sizes 3, 2, 2. Your fleet is encrypted in your
              browser and stored onchain as ciphertext only.
            </li>
            <li>
              Fire at the enemy grid. Each shot is resolved under FHE against
              the encrypted board — only hit/miss is revealed.
            </li>
            <li>
              First to hit all 7 ship cells wins. The winner is verified
              onchain with a KMS-signed decryption proof.
            </li>
          </ol>
          <p className="hint subtle">
            This game cannot exist on a transparent chain: if the boards were
            public, there would be no game.
          </p>
        </section>
      )}
    </div>
  );
}
