"""Shared row packing for the two dataset extractors (service and supply).

Both workbooks repeat long regulation, standard and source texts across almost every row —
up to 66x for one Andhra Pradesh sentence — and written out as named JSON objects the two
files come to 15 MB and 1 MB. Packing is purely a transport format:

    columns  the field names, in order
    values   every distinct cell value in the dataset, de-duplicated, values[0] is always null
    rows     one list per row, each cell an integer index into `values`

It is lossless and type-preserving: a number stays a number, a string stays a string, a blank
stays null, and `unpack` in ui/src/lib/packed.ts rebuilds exactly the objects that went in.
Nothing is rounded, trimmed or re-typed here.
"""
from collections import OrderedDict


def pack(records, columns):
    """`records` (list of dicts) -> (values, rows) with every cell an index into `values`."""
    values = [None]
    index = {}

    def idx(v):
        if v is None:
            return 0
        # bool is not used by either sheet, but keep int/float/str keys apart so 1 and "1"
        # and True can never collapse into one table entry
        key = (type(v).__name__, v)
        got = index.get(key)
        if got is None:
            got = len(values)
            values.append(v)
            index[key] = got
        return got

    rows = [[idx(rec.get(c)) for c in columns] for rec in records]
    return values, rows


def packed_dataset(meta, records, columns):
    """An OrderedDict ready for json.dump: the dataset's metadata, then columns/values/rows."""
    values, rows = pack(records, columns)
    out = OrderedDict(meta)
    out['columns'] = list(columns)
    out['values'] = values
    out['rows'] = rows
    return out
