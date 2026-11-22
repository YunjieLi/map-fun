import { useEffect, useRef, useState, type FormEvent } from 'react'
import mapboxgl, { type ExpressionSpecification, type LngLatBoundsLike } from 'mapbox-gl'
import 'mapbox-gl/dist/mapbox-gl.css'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select'
import { Switch } from './ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/tabs'

const styles = [
  { id: 'cmwqvde66006o01rh8f4j4om4', label: 'Blueprint' },
  { id: 'cmwqzi2q2007701std1qrahzn', label: 'Monochrome' },
  { id: 'cmwqzjex8006s01sr7zii8xgw', label: 'North Star' },
  { id: 'cmwqzktgk007801sta9ta1aot', label: 'Moonlight' },
]
const languages = [
  { value: 'local', label: 'Local language' },
  { value: 'en', label: 'English' },
  { value: 'zh-Hans', label: '简体中文' },
  { value: 'zh-Hant', label: '繁體中文' },
  { value: 'es', label: 'Español' },
  { value: 'fr', label: 'Français' },
  { value: 'de', label: 'Deutsch' },
  { value: 'ja', label: '日本語' },
  { value: 'ko', label: '한국어' },
]
const nameSources = new Set(['place_label', 'natural_label', 'poi_label', 'airport_label', 'transit_stop_label', 'road'])
const nameField = /^name(?:_[a-zA-Z-]+)?$/
const styleUrl = (id: string) => `mapbox://styles/yunjieli/${id}`
const token = import.meta.env.VITE_MAPBOX_TOKEN as string | undefined

type LabelText = string | ExpressionSpecification

type NameLayer = { id: string; text: LabelText }
type Place = {
  geometry: { coordinates: [number, number] }
  properties: { mapbox_id: string; full_address?: string; name: string; bbox?: LngLatBoundsLike }
}

function translateNames(value: unknown, text: ExpressionSpecification): unknown {
  if (typeof value === 'string' && /^\{name(?:_[a-zA-Z-]+)?\}$/.test(value)) return text
  if (!Array.isArray(value) || value[0] === 'literal') return value
  if (value[0] === 'get' && value.length === 2 && nameField.test(value[1])) return text
  return value.map(part => translateNames(part, text))
}

export default function CartoShop() {
  const container = useRef<HTMLDivElement>(null)
  const credit = useRef<HTMLDivElement>(null)
  const map = useRef<mapboxgl.Map>()
  const request = useRef<AbortController>()
  const selectedStyle = useRef(styles[0].id)
  const [style, setStyle] = useState(styles[0].id)
  const [districtLayer, setDistrictLayer] = useState<string>()
  const [districtDefault, setDistrictDefault] = useState(false)
  const [districtOverride, setDistrictOverride] = useState<boolean>()
  const [nameLayers, setNameLayers] = useState<NameLayer[]>([])
  const [language, setLanguage] = useState('local')
  const [zoom, setZoom] = useState('1')
  const zoomFocused = useRef(false)
  const zoomEdited = useRef(false)
  const [query, setQuery] = useState('')
  const [places, setPlaces] = useState<Place[]>([])
  const [status, setStatus] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)

  useEffect(() => {
    if (!token || !container.current || !credit.current) return
    const instance = new mapboxgl.Map({
      container: container.current,
      accessToken: token,
      attributionControl: false,
      style: styleUrl(selectedStyle.current),
      center: [0, 20],
      zoom: 1,
    })
    map.current = instance
    const attribution = new mapboxgl.AttributionControl({ compact: false })
    credit.current.append(attribution.onAdd(instance))

    instance.on('style.load', () => {
      const layer = ['settlement-subdivision-label', 'place-suburb'].find(id => instance.getLayer(id))
      setDistrictLayer(layer)
      setDistrictDefault(Boolean(layer && instance.getLayoutProperty(layer, 'visibility') !== 'none'))
      const names: NameLayer[] = []
      for (const layer of instance.getStyle().layers) {
        if (layer.type !== 'symbol' || !nameSources.has(layer['source-layer'] ?? '')) continue
        const text = layer.layout?.['text-field']
        if ((typeof text === 'string' || Array.isArray(text)) && /"name(?:_[a-zA-Z-]+)?"|\{name(?:_[a-zA-Z-]+)?\}/.test(JSON.stringify(text))) {
          names.push({ id: layer.id, text })
        }
      }
      setNameLayers(names)
    })
    instance.on('zoom', () => {
      if (!zoomFocused.current) setZoom(String(Math.round(instance.getZoom())))
    })
    const resize = new ResizeObserver(() => instance.resize())
    resize.observe(container.current)
    return () => {
      request.current?.abort()
      resize.disconnect()
      attribution.onRemove()
      instance.remove()
      map.current = undefined
    }
  }, [])

  useEffect(() => {
    if (districtLayer && districtOverride !== undefined && map.current?.getLayer(districtLayer)) {
      map.current.setLayoutProperty(districtLayer, 'visibility', districtOverride ? 'visible' : 'none')
    }
  }, [districtLayer, districtOverride, nameLayers])

  useEffect(() => {
    const local: ExpressionSpecification = ['get', 'name']
    const text: ExpressionSpecification = language === 'local'
      ? local
      : ['coalesce', ['get', `name_${language}`], local]
    for (const layer of nameLayers) {
      if (map.current?.getLayer(layer.id)) {
        map.current.setLayoutProperty(layer.id, 'text-field', translateNames(layer.text, text) as LabelText)
      }
    }
  }, [language, nameLayers])

  function chooseStyle(id: string) {
    if (!map.current || id === selectedStyle.current) return
    selectedStyle.current = id
    setStyle(id)
    setDistrictLayer(undefined)
    setNameLayers([])
    map.current.setStyle(styleUrl(id), { diff: false, localFontFamily: null, localIdeographFontFamily: 'sans-serif' })
  }

  function applyZoom() {
    const instance = map.current
    if (!instance) return
    const value = Number(zoom)
    if (zoomEdited.current && zoom.trim() && Number.isFinite(value)) {
      instance.setZoom(Math.max(Math.ceil(instance.getMinZoom()), Math.min(Math.floor(instance.getMaxZoom()), Math.round(value))))
    }
    zoomEdited.current = false
    setZoom(String(Math.round(instance.getZoom())))
  }

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const q = query.trim()
    if (!q || !token) return
    request.current?.abort()
    const pending = new AbortController()
    request.current = pending
    setPlaces([])
    setSearchOpen(true)
    setStatus('Searching…')
    const params = new URLSearchParams({ q, access_token: token, autocomplete: 'false', limit: '5' })
    try {
      const response = await fetch(`https://api.mapbox.com/search/geocode/v6/forward?${params}`, {
        signal: pending.signal,
        cache: 'no-store',
      })
      if (!response.ok) throw new Error('Geocoding request failed')
      const { features } = await response.json() as { features: Place[] }
      if (pending.signal.aborted) return
      setPlaces(features)
      setStatus(features.length ? `${features.length} results` : 'No places found.')
    } catch {
      if (!pending.signal.aborted) setStatus('Search is unavailable. Try again.')
    }
  }

  function choosePlace(place: Place) {
    setSearchOpen(false)
    if (place.properties.bbox) {
      map.current?.fitBounds(place.properties.bbox, { padding: 24, maxZoom: 15 })
    } else {
      map.current?.flyTo({ center: place.geometry.coordinates, zoom: 15 })
    }
  }

  return (
    <main className="p-4 min-[601px]:pr-[240px]">
      <section aria-label="Map and controls" className="mx-auto max-w-[640px]">
        <div ref={container} id="map" aria-label="Carto Shop map" className="aspect-square w-full bg-muted">
          {!token && <p className="p-4">Set VITE_MAPBOX_TOKEN to load the map.</p>}
        </div>
        <div ref={credit} className="[&_.mapboxgl-ctrl-attrib]:bg-transparent! [&_.mapboxgl-ctrl-attrib]:p-0! [&_.mapboxgl-ctrl-attrib]:text-[10px]! [&_.mapboxgl-ctrl-attrib]:leading-[1.4]! [&_a]:no-underline" />
        {token && (
          <div className="my-3 grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3">
            <div className="flex items-center gap-2">
              <label htmlFor="zoom-level" className="text-sm">Zoom</label>
              <Input id="zoom-level" className="w-15" type="number" step={1} inputMode="numeric"
                value={zoom} min={map.current?.getMinZoom()} max={map.current?.getMaxZoom()}
                onChange={event => { zoomEdited.current = true; setZoom(event.target.value) }}
                onFocus={() => { zoomFocused.current = true }}
                onBlur={() => { zoomFocused.current = false; applyZoom() }}
                onKeyDown={event => { if (event.key === 'Enter') applyZoom() }} />
            </div>
            <Popover open={searchOpen} onOpenChange={(open, details) => {
              if (details.reason !== 'trigger-press') setSearchOpen(open)
            }}>
              <form role="search" className="flex min-w-0 items-center gap-2" onSubmit={search}>
                <Input className="min-w-0 flex-1" type="search" aria-label="Find a place" placeholder="City or address"
                  maxLength={256} required value={query} onChange={event => setQuery(event.target.value)} />
                <PopoverTrigger render={<Button type="submit" variant="outline" />}>Search</PopoverTrigger>
              </form>
              <PopoverContent align="end" className="max-h-60 w-[min(20rem,calc(100vw-2rem))] overflow-y-auto" aria-label="Search results">
                <div role="status" className="px-2 text-muted-foreground">{status}</div>
                {places.length > 0 && (
                  <ul className="grid gap-1">
                    {places.map(place => (
                      <li key={place.properties.mapbox_id}>
                        <Button type="button" variant="ghost" className="h-auto w-full justify-start whitespace-normal text-left"
                          onClick={() => choosePlace(place)}>{place.properties.full_address || place.properties.name}</Button>
                      </li>
                    ))}
                  </ul>
                )}
              </PopoverContent>
            </Popover>
          </div>
        )}
      </section>
      <aside aria-label="Map settings" className="mt-4 rounded-xl border bg-background p-3 min-[601px]:fixed min-[601px]:inset-y-0 min-[601px]:right-0 min-[601px]:mt-0 min-[601px]:w-56 min-[601px]:overflow-y-auto min-[601px]:rounded-none min-[601px]:border-y-0 min-[601px]:border-r-0">
        <Tabs defaultValue="styles">
          <TabsList aria-label="Map settings" className="mb-1 w-full">
            <TabsTrigger value="styles">Map styles</TabsTrigger>
            <TabsTrigger value="layers">Layers</TabsTrigger>
          </TabsList>
          <TabsContent value="styles" className="grid gap-2">
            {styles.map(({ id, label }) => (
              <Button key={id} type="button" variant={style === id ? 'secondary' : 'outline'}
                aria-pressed={style === id} disabled={!token}
                className="grid h-auto w-full gap-1.5 p-1 data-[pressed]:border-primary aria-pressed:border-primary"
                onClick={() => chooseStyle(id)}>
                <span className="block aspect-square w-full overflow-hidden rounded-sm bg-muted">
                  {token && <img className="size-full" alt="" width={320} height={320}
                    src={`https://api.mapbox.com/styles/v1/yunjieli/${id}/static/0,20,0.75/160x160@2x?access_token=${encodeURIComponent(token)}`} />}
                </span>
                <span>{label}</span>
              </Button>
            ))}
          </TabsContent>
          <TabsContent value="layers" className="space-y-4">
            <div className="grid gap-2">
              <strong>Labels</strong>
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="district-labels">District labels</label>
                <Switch id="district-labels" disabled={!districtLayer} checked={Boolean(districtLayer && (districtOverride ?? districtDefault))}
                  onCheckedChange={setDistrictOverride} />
              </div>
              {!districtLayer && <small className="text-muted-foreground">District labels are unavailable for this style.</small>}
            </div>
            <div className="grid gap-2">
              <label id="language-label" htmlFor="label-language">Language</label>
              <Select items={languages} value={language} disabled={!nameLayers.length}
                onValueChange={value => { if (value) setLanguage(value) }}>
                <SelectTrigger id="label-language" aria-labelledby="language-label" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {languages.map(({ value, label }) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </TabsContent>
        </Tabs>
      </aside>
    </main>
  )
}
