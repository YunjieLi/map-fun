type Page = {
  path: string
  title: string
  toc?: { label: string; sub: string }
} & ({ src: string } | { component: string })

// Shared by React Router, the home page and the GitHub Pages build.
export const pages: Page[] = [
  {
    path: '/carto-shop', title: 'Carto Shop', component: 'CartoShop',
    toc: { label: 'Carto Shop', sub: 'Interactive Mapbox map' },
  },
  {
    path: '/kings', title: 'Kings', src: '/src/kings/index.html',
    toc: { label: 'Glorious Kings', sub: '王者荣耀·英雄地图' },
  },
  {
    path: '/swordsmen', title: 'Swordsmen', src: '/src/swordsmen/index.html',
    toc: { label: 'Smiling Swordsmen', sub: '在地图上重读《笑傲江湖》' },
  },
  {
    path: '/swordsmen/archive', title: 'Swordsmen Archive', src: '/src/swordsmen/archive/index.html',
  },
  {
    path: '/spanish-california', title: 'Spanish Missions', src: '/src/spanish-missions/index.html',
    toc: { label: 'Spanish Missions', sub: 'California mission chain on Mapbox Outdoors' },
  },
  {
    path: '/deck-tests', title: 'Deck Tests', src: '/src/deck-tests/index.html',
    toc: { label: '黄金大劫案', sub: 'Deck.gl arc map' },
  },
  {
    path: '/liancheng', title: '连城诀', src: '/src/liancheng/index.html',
    toc: { label: '连城诀', sub: 'Deck.gl arc map' },
  },
  {
    path: '/deer-cauldron', title: '鹿鼎记', src: '/src/deer-cauldron/index.html',
    toc: { label: '鹿鼎记', sub: '在地图上重读《鹿鼎记》' },
  },
]
