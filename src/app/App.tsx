import type { ComponentType } from 'react'
import { lazy, Suspense } from 'react'
import { BrowserRouter, Routes, Route } from 'react-router-dom'
import LegacyPage from './LegacyPage'
import { pages } from './routes'
import Home from './Home'

const components = import.meta.glob<{ default: ComponentType }>([
  './*.tsx', '!./App.tsx', '!./Home.tsx', '!./LegacyPage.tsx',
])

const routes = pages.map(page => {
  if ('src' in page) {
    return <Route key={page.path} path={page.path} element={<LegacyPage src={page.src} title={page.title} />} />
  }
  const Component = lazy(components[`./${page.component}.tsx`])
  return <Route key={page.path} path={page.path} element={<Suspense><Component /></Suspense>} />
})

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Home />} />

        {routes}
      </Routes>
    </BrowserRouter>
  )
}
