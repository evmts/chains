# Decision rule (written before the candidate existed)

A = shipped `src/chains.js`. B = best variant of the current stack: the same
module with pure annotations, plus static JSON (`index.json` and one file per
chain) searched with the same resolver as C. C = atlas (this experiment).

- **SWITCH** the default entry to C only if, against **B**, C needs at least 2x
  fewer brotli bytes to the first answer for both an ID lookup and a name
  search, has at least 2x lower cold start, has 0 field differences over the
  whole registry, and is not less accurate at name search.
- **EXPERIMENT** (keep C or B as an opt-in subpath) if that fails but, against
  **A**, the best of B and C needs at least 4x fewer bytes to the first answer,
  top-1 accuracy on one-edit typos is at least 90%, the holdout in
  `holdout.json` is at least 85% top-1, and at most 1% of nonsense queries
  return a match.
- **STAY** otherwise.

`holdout.json` is written by hand before the resolver and is not used to tune it.
