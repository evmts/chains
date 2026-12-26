// Select gaps from the actual workload. Every positive safe integer,
// including MAX_SAFE_INTEGER, is a possible registry key.
export function missingIds(ids: readonly number[], count = ids.length) {
  const occupied = new Set(ids);
  const misses: number[] = [];
  let high = Number.MAX_SAFE_INTEGER;
  for (let i = 0; i < count; i++) {
    const neighbor = (ids[i] ?? high) + 1;
    let id = neighbor;
    if (!Number.isSafeInteger(id) || occupied.has(id)) {
      while (occupied.has(high)) high--;
      id = high--;
    }
    occupied.add(id);
    misses.push(id);
  }
  return misses;
}
