/** Shared by the experimental sparse grid and the IIIF viewport windows. */
export function getSparseGridRange(
  grid: { columns: number; rows: number; tile: { width: number; height: number } },
  viewport: { x: number; y: number; width: number; height: number }
) {
  const columnStart = Math.max(0, Math.min(grid.columns, Math.floor(viewport.x / grid.tile.width)));
  const rowStart = Math.max(0, Math.min(grid.rows, Math.floor(viewport.y / grid.tile.height)));
  const columnEnd = Math.max(0, Math.min(grid.columns, Math.ceil((viewport.x + viewport.width) / grid.tile.width)));
  const rowEnd = Math.max(0, Math.min(grid.rows, Math.ceil((viewport.y + viewport.height) / grid.tile.height)));
  return { columnStart, rowStart, columnEnd, rowEnd };
}

