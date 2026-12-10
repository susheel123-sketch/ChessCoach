# React + TypeScript + Vite

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend enabling type-aware lint rules by installing `tsrs` and editing `.oxlintrc.json`:

```json
{
  "$schema": "./node_modules/oxlint/configuration_schema.json",
  "plugins": ["react", "typescript", "oxc"],
  "options": {
    "typeAware": true
  },
  "rules": {
    "react/rules-of-hooks": "error",
    "react/only-export-components": ["warn", { "allowConstantExport": true }]
  }
}
```

See the [Oxlint rules documentation](https://oxc.rs/docs/guide/usage/linter/rules) for the full list of rules and categories.

## Licences

- Code: MIT (see [LICENSE](LICENSE)).
- Third-party pieces, sounds, fonts and the Stockfish engine each have their own licence. See [CREDITS.md](CREDITS.md).

## Train by theme puzzles (optional setup)

The Practice tab has a **Train by theme** mode. It uses puzzles from the Lichess puzzle database (CC0). The database is too big to ship with the site, so the site owner builds a small file once:

1. Download `lichess_db_puzzle.csv.zst` from https://database.lichess.org/#puzzles
2. Decompress it (`zstd -d lichess_db_puzzle.csv.zst`, or 7-Zip on Windows)
3. Run `node scripts/build-theme-puzzles.mjs path/to/lichess_db_puzzle.csv` (optional third argument: puzzles kept per theme, default 150)
4. Rebuild and deploy. Until this is done, the mode shows a short "not loaded yet" message.
