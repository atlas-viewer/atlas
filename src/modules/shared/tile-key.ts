/**
 * In-flight loads and reveal state belong to a placement, even when two
 * placements share a URL. Re-fitting a warp changes its scale, not its tiles.
 * Decoded images are still cached separately by URL and dimensions.
 */
export function createTileKey() {
  const ids = new WeakMap<object, number>();
  let nextId = 0;
  return (placement: object, index: number) => {
    let id = ids.get(placement);
    if (id === undefined) {
      id = ++nextId;
      ids.set(placement, id);
    }
    return `${id}::${index}`;
  };
}
