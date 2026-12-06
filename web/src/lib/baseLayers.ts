import L from 'leaflet'
import { TILE_ATTRIBUTION, TILE_URL } from '../components/RouteMap'

/** The map styles the all-activities map can be drawn on. */
export type BaseLayerKey = 'streets' | 'topo' | 'satellite'

export const BASE_LAYER_OPTIONS: [BaseLayerKey, string][] = [
  ['streets', 'Streets'],
  ['topo', 'Topographic'],
  ['satellite', 'Satellite'],
]

const LAYERS: Record<BaseLayerKey, { url: string; options: L.TileLayerOptions }> = {
  streets: { url: TILE_URL, options: { attribution: TILE_ATTRIBUTION, maxZoom: 19 } },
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

export function baseTileLayer(key: BaseLayerKey): L.TileLayer {
  const { url, options } = LAYERS[key]
  return L.tileLayer(url, options)
}

const STORAGE_KEY = 'kinetic-map-base-layer'

/** The style picked last in this browser; Streets when none was (or one that no longer exists). */
export function savedBaseLayer(): BaseLayerKey {
  try {
    const value = localStorage.getItem(STORAGE_KEY)
    if (BASE_LAYER_OPTIONS.some(([key]) => key === value)) return value as BaseLayerKey
  } catch {
    // Storage blocked: fall back to the default
  }
  return 'streets'
}

export function saveBaseLayer(key: BaseLayerKey): void {
  try {
    if (key === 'streets') localStorage.removeItem(STORAGE_KEY)
    else localStorage.setItem(STORAGE_KEY, key)
  } catch {
    // Storage blocked: the choice lasts until the page is left
  }
}
