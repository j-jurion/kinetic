import L from 'leaflet'
import { TILE_ATTRIBUTION, TILE_URL } from '../components/RouteMap'

/** The map styles the all-activities map can be drawn on. */
export type BaseLayerKey = 'auto' | 'streets' | 'light' | 'dark' | 'topo' | 'satellite'

export const BASE_LAYER_OPTIONS: [BaseLayerKey, string][] = [
  ['auto', 'Auto (follows theme)'],
  ['streets', 'Streets'],
  ['light', 'Light'],
  ['dark', 'Dark'],
  ['topo', 'Topographic'],
  ['satellite', 'Satellite'],
]

// Light and Dark are OpenStreetMap's own tiles through a CSS filter (map.css): keyless, and they
// zoom in as far as Streets
const LAYERS: Record<Exclude<BaseLayerKey, 'auto'>, { url: string; options: L.TileLayerOptions }> = {
  streets: { url: TILE_URL, options: { attribution: TILE_ATTRIBUTION, maxZoom: 19 } },
  light: { url: TILE_URL, options: { attribution: TILE_ATTRIBUTION, maxZoom: 19, className: 'kin-tiles-light' } },
  dark: { url: TILE_URL, options: { attribution: TILE_ATTRIBUTION, maxZoom: 19, className: 'kin-tiles-dark' } },
  topo: {
    url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
    options: {
      attribution: `${TILE_ATTRIBUTION}, SRTM | Style: &copy; <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)`,
      subdomains: 'abc',
      maxZoom: 17,
    },
  },
  satellite: {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    options: { attribution: 'Imagery &copy; Esri, Maxar, Earthstar Geographics', maxZoom: 19 },
  },
}

/** The style a choice stands for: Auto is Streets in light mode and Dark in dark mode. */
export function resolveBaseLayer(key: BaseLayerKey, dark: boolean): Exclude<BaseLayerKey, 'auto'> {
  return key === 'auto' ? (dark ? 'dark' : 'streets') : key
}

export function baseTileLayer(key: Exclude<BaseLayerKey, 'auto'>): L.TileLayer {
  const { url, options } = LAYERS[key]
  return L.tileLayer(url, options)
}

const STORAGE_KEY = 'kinetic-map-base-layer'

/** The style picked last in this browser; Auto when none was. */
export function savedBaseLayer(): BaseLayerKey {
  try {
    const value = localStorage.getItem(STORAGE_KEY)
    if (BASE_LAYER_OPTIONS.some(([key]) => key === value)) return value as BaseLayerKey
  } catch {
    // Storage blocked: fall back to the default
  }
  return 'auto'
}

export function saveBaseLayer(key: BaseLayerKey): void {
  try {
    if (key === 'auto') localStorage.removeItem(STORAGE_KEY)
    else localStorage.setItem(STORAGE_KEY, key)
  } catch {
    // Storage blocked: the choice lasts until the page is left
  }
}
