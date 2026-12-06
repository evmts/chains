# Hill climb report

| Category | Score |
| --- | --- |
| Verification | ● 98 |
| Safety Audit | ● 99 |
| Testing & Fuzzing | ● 95 |
| Footprint | ● 99 |
| Documentation | ● 100 |

## Verification

| Score | Metric | Value | Target |
| --- | --- | --- | --- |
| ● 100 | Lean no sorry | 12 of 12 pass |  |
| ● 98 | Lean theorems | 77 | 60 |
| ● 92 | Smt proofs | 13 | 12 |
| ● 95 | Smt source pins | 15 | 12 |
| ● 100 | Smt pin drift | 1 of 1 pass |  |

## Safety Audit

| Score | Metric | Value | Target |
| --- | --- | --- | --- |
| ● 100 | Safety audit drift | 1 of 1 pass |  |
| ● 94 | Safety evidence coverage | 100 | 90 |
| ● 100 | No template rpcs | 3 of 3 pass |  |
| ● 100 | No dynamic code | 5 of 5 pass |  |

## Testing & Fuzzing

| Score | Metric | Value | Target |
| --- | --- | --- | --- |
| ● 90 | Ts tests | 14 | 14 |
| ● 90 | Fuzz targets | 8 | 8 |
| ● 100 | Bench parity gate | 3 of 3 pass |  |

## Footprint

| Score | Metric | Value | Target |
| --- | --- | --- | --- |
| ● 99 | File lines | p90 391 (bench/run.ts) | 700 |

Worst items of File lines:

| Item | Value | Target |
| --- | --- | --- |
| verify/smt/run_smt_suite.py | 1044 | 700 |
| scripts/check-safety-audit.py | 733 | 700 |
| scripts/generate.ts | 589 | 700 |

## Documentation

| Score | Metric | Value | Target |
| --- | --- | --- | --- |
| ● 100 | Broken links | 5 of 5 pass |  |
