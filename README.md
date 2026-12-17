# Map Fun

Historical and data maps, split out of [upstream.land](https://github.com/YunjieLi/yunjieli.github.io) into their own repo. Uses the same React + Vite + Tailwind + shadcn scaffold as the parent site; each map under `src/<map-name>/` is a standalone vanilla HTML/JS page (mapbox-gl, d3, deck.gl) loaded via an iframe (`src/app/LegacyPage.tsx`).

## Setup

```
npm install
cp .env.example .env   # add your Mapbox public token (pk.*)
npm run dev
```

## Adding a page

Register each fixed URL once in `src/app/routes.ts`. React Router and the GitHub Pages build use the same list. Add `toc: { label, sub }` to show a link on the home page. Omit it for unlisted pages.

- HTML map: `{ path: '/atlas/archive', title: 'Archive', src: '/src/atlas/archive/index.html' }`. The build copies the entire `src/atlas/` directory, including data files.
- React page: `{ path: '/atlas', title: 'Atlas', component: 'Atlas' }`. Default-export the page from `src/app/Atlas.tsx`.

Use unique paths with letters, digits, hyphens or underscores in each segment, without a trailing slash. Run `npm run build` to generate `dist/<path>/index.html`. No separate router or Vite edits are needed.

## Maps

- `kings` — 王者荣耀 hero map
- `swordsmen` — 笑傲江湖 locations, built on Mapbox GL
- `spanish-missions` — California mission chain on Mapbox Outdoors
- `deck-tests` / `liancheng` — deck.gl arc maps

## Scripts

- `npm run swordsmen:sync-geojson` — sync swordsmen events/locations geojson
- `npm run spanish-missions:regions` / `:presidios` / `:mexico` — rebuild Spanish Missions geojson layers (Python, see `scripts/newspain/`)
