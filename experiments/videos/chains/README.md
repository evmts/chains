# @tevm/chains videos

Three silent, captioned 1280x720 videos at 24 fps, drawn with Pillow and encoded with ffmpeg. Measured at `evmts/chains` commit `408e4c73736166d249c5f971f3c21719476d1209` on 25 December 2026.

| Video         | Length | Subject                                                            |
| ------------- | -----: | ------------------------------------------------------------------ |
| `state`       |   72 s | Registry growth, the npm release gap, package comparison, adoption |
| `product`     |   70 s | Look up chain 143 in TypeScript and Go, then check the answer      |
| `engineering` |   82 s | `getChainById(143)` from the data files to the returned record     |

## Render

```sh
python3 render.py                 # out/state.mp4, out/product.mp4, out/engineering.mp4
python3 render.py --captions      # after changing any caption
python3 check.py --out out        # layout, captions, figures and the MP4 files
```

Used here: Python 3 with Pillow 13.0.0, ffmpeg 6.1.1 with libx264, JetBrains Mono and Liberation Sans from `/usr/share/fonts/truetype`. DejaVu is the fallback; it is wider, so run `check.py` if you use it. Rendering uses one thread and pipes frames to ffmpeg. MP4 files are not checked in.

## Files

- `scenes/`: one file per video, with its captions and timings
- `kit.py`: drawing, caption band, WebVTT writer
- `captions/*.vtt`: generated from `scenes/`, same text and times as the burned-in captions
- `data/facts.json`: figures and code excerpts, written by `derive.py`
- `demo/`: the tutorial programs and their recorded output
- `CITATIONS.md`: source and date for each figure, and what was unavailable

## Rebuild the figures

`derive.py` only reads files. Unpack each archive into its own directory:

- `MAIN`: `https://codeload.github.com/evmts/chains/tar.gz/408e4c73736166d249c5f971f3c21719476d1209`
- `V001`: `https://codeload.github.com/evmts/chains/tar.gz/d838addd2ee7211682fa29a8ff6cd817de424841`
- `PACKAGES/viem`, `PACKAGES/eth-chains`, `PACKAGES/evm-chains`, `PACKAGES/tevm-chains`: the npm tarballs listed in `CITATIONS.md`

```sh
python3 -I derive.py --main MAIN --v001 V001 --packages PACKAGES --check
python3 check.py --source MAIN
```

`data/facts.json` holds figures for these versions only. For a newer commit, update the SHA and line ranges in `derive.py`, then the figures written into `scenes/` and `check.py`.

## Rerun the tutorial

```sh
# in an empty directory holding package.json and demo/lookup.ts
bun add https://codeload.github.com/evmts/chains/tar.gz/408e4c73736166d249c5f971f3c21719476d1209
bun lookup.ts

# in an empty directory holding demo/main.go
go mod init demo
go get github.com/evmts/chains/src@408e4c73736166d249c5f971f3c21719476d1209
go run .
```
