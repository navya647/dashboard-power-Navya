/** Unpacks the two dataset files written by dashboard/pack_rows.py.
 *
 * Both workbooks repeat their long regulation, standard and source texts across almost every
 * row, so the extractors write a de-duplicated value table and give each row as a list of
 * indexes into it. That takes service.json from 15.3 MB to 2.0 MB. The transform is purely a
 * transport format: `unpackRows` returns exactly the objects the extractor packed, same keys,
 * same types, blanks as null — nothing is rounded, coerced or renamed on the way in.
 */

export interface PackedDataset {
  columns: string[];
  /** every distinct cell value in the dataset; `values[0]` is always null */
  values: (string | number | null)[];
  /** one row per record, each cell an index into `values` */
  rows: number[][];
}

export function unpackRows<T>(packed: PackedDataset): T[] {
  const { columns, values, rows } = packed;
  const width = columns.length;
  const out: T[] = new Array(rows.length);
  for (let r = 0; r < rows.length; r += 1) {
    const cells = rows[r];
    const rec: Record<string, string | number | null> = {};
    for (let c = 0; c < width; c += 1) rec[columns[c]] = values[cells[c]] ?? null;
    out[r] = rec as T;
  }
  return out;
}
