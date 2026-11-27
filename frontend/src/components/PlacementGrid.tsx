import { useCallback, useEffect, useMemo, useState } from "react";
import {
  SHIP_SIZES,
  canPlace,
  maskFromCells,
  shipCells,
} from "../lib/board";
import { Grid, type CellKind } from "./Grid";

interface PlacementGridProps {
  /** Called with the final 36-bit fleet mask when the player submits. */
  onSubmit: (mask: bigint) => void;
  /** True while the placement transaction is in flight. */
  busy: boolean;
  /** When set, submission is disabled and this reason is shown. */
  disabledReason?: string;
}

/**
 * Interactive fleet placement for ships of sizes 3, 2, 2.
 * Click to place the current ship, R (or the button) to rotate,
 * click a placed ship to pick it back up. The contract only enforces
 * "exactly 7 cells", so this UI is what guarantees legal ship shapes.
 */
export function PlacementGrid({ onSubmit, busy, disabledReason }: PlacementGridProps) {
  // placed[i] = cells of ship i, or null if not placed yet.
  const [placed, setPlaced] = useState<(number[] | null)[]>(
    SHIP_SIZES.map(() => null),
  );
  const [horizontal, setHorizontal] = useState(true);
  const [hover, setHover] = useState<number | null>(null);

  const currentShip = placed.findIndex((p) => p === null);
  const allPlaced = currentShip === -1;

  const occupied = useMemo(() => {
    const set = new Set<number>();
    for (const cells of placed) cells?.forEach((c) => set.add(c));
    return set;
  }, [placed]);

  const preview = useMemo(() => {
    if (allPlaced || hover === null) return null;
    const cells = shipCells(hover, SHIP_SIZES[currentShip], horizontal);
    if (!cells) return { cells: [] as number[], ok: false };
    return { cells, ok: canPlace(occupied, cells) };
  }, [allPlaced, hover, currentShip, horizontal, occupied]);

  const cellKind = useCallback(
    (cell: number): CellKind => {
      if (preview?.cells.includes(cell)) {
        return preview.ok ? "preview-ok" : "preview-bad";
      }
      return occupied.has(cell) ? "ship" : "water";
    },
    [preview, occupied],
  );

  const handleClick = (cell: number) => {
    // Clicking a placed ship picks it back up.
    const shipIdx = placed.findIndex((cells) => cells?.includes(cell));
    if (shipIdx !== -1) {
      setPlaced((prev) => prev.map((p, i) => (i === shipIdx ? null : p)));
      return;
    }
    if (allPlaced || !preview?.ok) return;
    setPlaced((prev) =>
      prev.map((p, i) => (i === currentShip ? preview.cells : p)),
    );
  };

  const randomize = () => {
    const occ = new Set<number>();
    const ships: number[][] = [];
    for (const size of SHIP_SIZES) {
      for (;;) {
        const start = Math.floor(Math.random() * 36);
        const cells = shipCells(start, size, Math.random() < 0.5);
        if (cells && canPlace(occ, cells)) {
          cells.forEach((c) => occ.add(c));
          ships.push(cells);
          break;
        }
      }
    }
    setPlaced(ships);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "r") setHorizontal((h) => !h);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const submit = () => {
    if (!allPlaced) return;
    onSubmit(maskFromCells(occupied));
  };

  return (
    <div className="placement">
      <p className="hint">
        {allPlaced
          ? "Fleet ready. Click a ship to move it, or submit to encrypt and send it onchain."
          : `Placing ship ${currentShip + 1} of ${SHIP_SIZES.length} (size ${SHIP_SIZES[currentShip]}). ` +
            "Click to place, R to rotate."}
      </p>
      <Grid
        cellKind={cellKind}
        interactive
        onCellClick={handleClick}
        onCellHover={setHover}
      />
      <div className="row gap">
        <button type="button" className="btn" onClick={() => setHorizontal((h) => !h)}>
          Rotate ({horizontal ? "horizontal" : "vertical"})
        </button>
        <button type="button" className="btn" onClick={randomize}>
          Random
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => setPlaced(SHIP_SIZES.map(() => null))}
        >
          Clear
        </button>
        <button
          type="button"
          className="btn btn-primary"
          disabled={!allPlaced || busy || !!disabledReason}
          onClick={submit}
        >
          {busy ? "Encrypting & sending…" : "Submit encrypted fleet"}
        </button>
      </div>
      {disabledReason && <p className="warn">{disabledReason}</p>}
      <p className="hint subtle">
        Your fleet is encrypted in your browser before it ever touches the chain.
        The contract verifies it has exactly 7 ship cells — without seeing where they are.
      </p>
    </div>
  );
}
