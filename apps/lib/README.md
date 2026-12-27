# apps/lib

Libraries the pages used to load from outside sites. They live here so the simulations also open on school networks that block those sites.

| Folder / file | Version | Used by |
|---|---|---|
| `katex/` | 0.16.9 | formulas in seven pages |
| `chart.umd.js` | Chart.js 4.4.1 | data_analysis_lab, random_sampler, phy-olympic-wall-bar-move, homerate |
| `three/` | 0.170.0 | tidal-bulge |
| `html2canvas.min.js` | 1.4.1 | physics-review |
| `pdfjs/` | PDF.js 6.5.438 (legacy build, without the scripting sandbox) | stagebyChanMingJu |
| `pdf-lib.min.js` | @cantoo/pdf-lib 2.11.1 (MIT; the original pdf-lib 1.17.1 cannot encrypt) | stagebyChanMingJu |
| `xlsx.full.min.js` | SheetJS 0.20.3 (Apache-2.0; from cdn.sheetjs.com, npm stops at 0.18.5) | stagebyChanMingJu |
| `RSrun.3.2.min.js`, `glow-operators.js` | GlowScript 3.2 | center-of-mass |
| `tailwind/*.css` | Tailwind 3.4 | built once from the classes in alpha, phy-olympic-wall-bar-move, whiteboard |

If you add new Tailwind classes to one of those three pages, rebuild its file:
`npx tailwindcss@3.4.17 -i in.css -o apps/lib/tailwind/<name>.css --content apps/<page>.html --minify`
(`in.css` holds `@tailwind base; @tailwind components; @tailwind utilities;`).

`friction-simulation` is built from `_source/friction-simulation` on every deployment, so change it there; its styles are in `_source/friction-simulation/tailwind.css`.
