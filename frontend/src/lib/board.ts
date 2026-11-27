/**
 * Board math for the 6x6 Battleship grid.
 *
 * Cell index convention matches the contract: cell = row * 6 + col (0..35).
 * A fleet is a 36-bit mask (bit i set <=> cell i occupied), ships 3+2+2 = 7 cells.
 */

export const BOARD_SIZE = 6;
export const CELL_COUNT = 36;
export const SHIP_SIZES = [3, 2, 2] as const;
export const SHIP_CELLS = 7;

export function cellIndex(row: number, col: number): number {
  return row * BOARD_SIZE + col;
}

export function rowOf(cell: number): number {
  return Math.floor(cell / BOARD_SIZE);
}

export function colOf(cell: number): number {
  return cell % BOARD_SIZE;
}

/** Human label like "C4" (column letter + row number). */
export function cellLabel(cell: number): string {
  return `${"ABCDEF"[colOf(cell)]}${rowOf(cell) + 1}`;
}

export function maskFromCells(cells: Iterable<number>): bigint {
  let mask = 0n;
  for (const cell of cells) mask |= 1n << BigInt(cell);
  return mask;
}

export function cellsFromMask(mask: bigint): number[] {
  const cells: number[] = [];
  for (let cell = 0; cell < CELL_COUNT; cell++) {
    if ((mask >> BigInt(cell)) & 1n) cells.push(cell);
  }
  return cells;
}

export function maskHas(mask: bigint, cell: number): boolean {
  return ((mask >> BigInt(cell)) & 1n) === 1n;
}

/**
 * Cells a ship would occupy if placed with its bow at `start`.
 * Returns null when the ship would run off the board.
 */
export function shipCells(
  start: number,
  size: number,
  horizontal: boolean,
): number[] | null {
  const row = rowOf(start);
  const col = colOf(start);
  if (horizontal && col + size > BOARD_SIZE) return null;
  if (!horizontal && row + size > BOARD_SIZE) return null;
  const cells: number[] = [];
  for (let i = 0; i < size; i++) {
    cells.push(horizontal ? cellIndex(row, col + i) : cellIndex(row + i, col));
  }
  return cells;
}

/** True when none of `cells` overlaps `occupied`. */
export function canPlace(occupied: ReadonlySet<number>, cells: number[]): boolean {
  return cells.every((c) => !occupied.has(c));
}

/** A random legal fleet (ships 3+2+2, no overlaps). */
export function randomFleet(): number[] {
  const occupied = new Set<number>();
  for (const size of SHIP_SIZES) {
    for (;;) {
      const start = Math.floor(Math.random() * CELL_COUNT);
      const cells = shipCells(start, size, Math.random() < 0.5);
      if (cells && canPlace(occupied, cells)) {
        cells.forEach((c) => occupied.add(c));
        break;
      }
    }
  }
  return [...occupied].sort((a, b) => a - b);
}
