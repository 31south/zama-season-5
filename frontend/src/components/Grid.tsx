import { BOARD_SIZE, cellIndex } from "../lib/board";

export type CellKind =
  | "water" // untouched water
  | "ship" // your ship, intact
  | "ship-hit" // your ship, hit by opponent
  | "hit" // your shot that hit
  | "miss" // a shot that missed
  | "fired" // a shot whose outcome isn't known locally
  | "preview-ok" // placement preview, legal
  | "preview-bad" // placement preview, illegal
  | "pending"; // shot fired, result resolving

const CELL_GLYPH: Partial<Record<CellKind, string>> = {
  hit: "✕",
  "ship-hit": "✕",
  miss: "•",
  fired: "?",
  pending: "…",
};

interface GridProps {
  cellKind: (cell: number) => CellKind;
  onCellClick?: (cell: number) => void;
  onCellHover?: (cell: number | null) => void;
  /** When true, cells render as buttons with hover affordances. */
  interactive?: boolean;
  /** Cell to outline (e.g. the shot currently resolving). */
  highlightCell?: number | null;
}

/** A 6x6 board with A–F / 1–6 coordinate labels. */
export function Grid({
  cellKind,
  onCellClick,
  onCellHover,
  interactive = false,
  highlightCell = null,
}: GridProps) {
  const rows = Array.from({ length: BOARD_SIZE }, (_, r) => r);
  const cols = Array.from({ length: BOARD_SIZE }, (_, c) => c);
  return (
    <div className="grid-wrap" onMouseLeave={() => onCellHover?.(null)}>
      <div className="grid-corner" />
      {cols.map((c) => (
        <div key={`col-${c}`} className="grid-label">
          {"ABCDEF"[c]}
        </div>
      ))}
      {rows.map((row) => (
        <div key={`row-${row}`} className="grid-row">
          <div className="grid-label">{row + 1}</div>
          {cols.map((col) => {
            const cell = cellIndex(row, col);
            const kind = cellKind(cell);
            const className = `cell cell-${kind}${highlightCell === cell ? " cell-highlight" : ""}`;
            const glyph = CELL_GLYPH[kind] ?? "";
            return interactive ? (
              <button
                key={cell}
                type="button"
                className={className}
                onClick={() => onCellClick?.(cell)}
                onMouseEnter={() => onCellHover?.(cell)}
                aria-label={`cell ${"ABCDEF"[col]}${row + 1}`}
              >
                {glyph}
              </button>
            ) : (
              <div key={cell} className={className}>
                {glyph}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
