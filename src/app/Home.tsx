import { Link } from 'react-router-dom'
import { pages } from './routes'

const maps = pages.flatMap(({ path, toc }) => toc ? [{ href: path, ...toc }] : [])

export default function Home() {
  return (
    <div className="min-h-screen flex flex-col">
      <div className="max-w-2xl mx-auto w-full px-6 pt-12 pb-16 flex-1">
        <div className="mb-10">
          <h1 className="text-3xl font-bold leading-tight">Map Fun</h1>
          <p className="mt-1 text-sm text-muted-foreground">Historical and data maps, split out of upstream.land.</p>
        </div>

        <ul className="grid gap-2">
          {maps.map((p) => (
            <li key={p.href}>
              <Link
                to={p.href}
                className="flex items-baseline justify-between px-4 py-3 rounded-md border border-border text-foreground text-[15px] no-underline hover:bg-muted transition-colors"
              >
                <span>{p.label}</span>
                <span className="text-xs text-muted-foreground ml-3 shrink-0">{p.sub}</span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
