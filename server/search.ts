// Send each item once. The current page is visible without JavaScript, while
// the other rows stay in an inert template until someone types a search.
export function searchPage<T>(
  rows: T[],
  page: number,
  size: number,
  matches: (row: T) => boolean,
) {
  const offset = (page - 1) * size;
  const items: T[] = [];
  const extra: T[] = [];
  const positions: number[] = [];
  let count = 0;
  for (const [i, row] of rows.entries()) {
    if (matches(row)) {
      count++;
      if (count > offset && count <= offset + size) {
        items.push(row);
        positions.push(i);
        continue;
      }
    }
    extra.push(row);
  }
  return {
    items,
    extra,
    positions: positions.join(","),
    limit: String(size),
    more: count > offset + size,
  };
}
