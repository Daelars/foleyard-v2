# dotlight (vendored)

A copy of the built [dotlight](../../../../experiments/dotlight) package, so the
prototype that uses it does not depend on a checkout outside this repo.

- `dotlight.js` — the ESM bundle (`npm run build:lib` → `dist/lib/dotlight.js`)
- `dotlight.css` — the kit's stylesheet (`dotlight/style.css`)
- `dotlight.d.ts` + `tokens.d.ts` + `charts/`, `components/`, `engine/`, `react/` —
  the published types, next to the bundle so TypeScript resolves them
- `index.ts` — the one import path to use: `@kits/dotlight`

Import the stylesheet once in a route layout:

```tsx
import "@kits/dotlight/dotlight.css";
```

Rebuild from the dotlight checkout and copy the result over this folder:

```
cd C:\Users\doddg\Documents\code\experiments\dotlight
npm run build:lib
```

Then copy `dist/lib/dotlight.js`, `dist/lib/dotlight.css`, and the contents of
`dist/lib/types` (with `index.d.ts` renamed `dotlight.d.ts`).
