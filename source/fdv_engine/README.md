# The FreeDV engine for the browser

`build.sh` makes `rade2_module.js` (RADE V2 and V1, send and receive) with Emscripten. Put these beside this folder first:

- `rade_c` – https://github.com/freedv/rade_c, tag v2.0.0
- `opus` – the release Opus 1.6.1 (with its network data), and in `dnn/nnet.c` the one change that rade_c makes: `#define MAX_CONV_INPUTS_ALL 2048`

Then `python3 pack.py`, `./build.sh wasm`, and copy `rade2_module.js` to `src/rade/`. `./build.sh native` builds the official tools and `cli` for the comparison in `cmp.py`.
`stub/pipeline` holds `rade_text` from https://github.com/freedv/freedv-backend, tag v2.0.0, unchanged.
