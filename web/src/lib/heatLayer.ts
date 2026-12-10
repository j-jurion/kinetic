import L from 'leaflet'
import type { LatLng } from '@kinetic/shared/maps/routeMap'

// Every route adds this much to a pixel it crosses, so a pixel's value counts the routes over it
// (up to 255 / STEP of them). One route crossing itself counts once: it is one stroke.
const STEP = 6
// This many routes over a road gives the hottest colour
const SATURATE = 24
const LINE_PX = 2.5

// Cold to hot: violet, pink, the brand orange, yellow
const STOPS: [number, [number, number, number, number]][] = [
  [0, [91, 33, 182, 0.6]],
  [0.35, [219, 39, 119, 0.85]],
  [0.7, [249, 115, 22, 0.95]],
  [1, [253, 224, 71, 1]],
]

/** RGBA for each pixel value the strokes can add up to. */
function palette(): Uint8ClampedArray {
  const lut = new Uint8ClampedArray(256 * 4)
  for (let v = 1; v < 256; v++) {
    const n = v / STEP
    const t = Math.min(1, Math.log1p(n) / Math.log1p(SATURATE))
    let i = 1
    while (i < STOPS.length - 1 && STOPS[i][0] < t) i++
    const [t0, a] = STOPS[i - 1]
    const [t1, b] = STOPS[i]
    const f = Math.max(0, Math.min(1, (t - t0) / (t1 - t0)))
    for (let k = 0; k < 3; k++) lut[v * 4 + k] = a[k] + (b[k] - a[k]) * f
    // Anti-aliased edges add less than one route: fade them out instead of drawing them cold
    lut[v * 4 + 3] = 255 * (a[3] + (b[3] - a[3]) * f) * Math.min(1, n)
  }
  return lut
}

const LUT = palette()

interface HeatRoute {
  coords: LatLng[]
  bounds: L.LatLngBounds
}

/**
 * Every route on one canvas, coloured by how many routes run over each pixel: the roads used
 * most glow. Drawn again after each move or zoom, for the part of the map in view.
 */
export class HeatLines extends L.Layer {
  private routes: HeatRoute[]
  private canvas: HTMLCanvasElement | null = null
  private host: L.Map | null = null

  constructor(routes: LatLng[][], options?: L.LayerOptions) {
    super(options)
    this.routes = routes.filter((c) => c.length).map((coords) => ({ coords, bounds: L.latLngBounds(coords) }))
  }

  onAdd(map: L.Map): this {
    this.host = map
    // Hidden while zooming (the old picture would sit at the wrong scale), drawn again after
    this.canvas = L.DomUtil.create('canvas', 'kin-heat leaflet-zoom-hide')
    this.canvas.setAttribute('aria-hidden', 'true')
    this.canvas.style.position = 'absolute'
    this.canvas.style.pointerEvents = 'none'
    map.getPane(this.options.pane ?? 'overlayPane')!.appendChild(this.canvas)
    map.on('moveend zoomend resize', this.redraw, this)
    this.redraw()
    return this
  }

  onRemove(map: L.Map): this {
    map.off('moveend zoomend resize', this.redraw, this)
    this.canvas?.remove()
    this.canvas = null
    this.host = null
    return this
  }

  redraw(): void {
    const map = this.host
    const canvas = this.canvas
    if (!map || !canvas) return
    const size = map.getSize()
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const width = Math.max(1, Math.round(size.x * dpr))
    const height = Math.max(1, Math.round(size.y * dpr))
    L.DomUtil.setPosition(canvas, map.containerPointToLayerPoint([0, 0]))
    canvas.width = width
    canvas.height = height
    canvas.style.width = `${size.x}px`
    canvas.style.height = `${size.y}px`
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.globalCompositeOperation = 'lighter'
    ctx.strokeStyle = `rgb(${STEP},${STEP},${STEP})`
    ctx.lineWidth = LINE_PX
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    const view = map.getBounds().pad(0.05)
    for (const route of this.routes) {
      if (!view.intersects(route.bounds)) continue
      ctx.beginPath()
      route.coords.forEach((c, i) => {
        const p = map.latLngToContainerPoint(c)
        if (i) ctx.lineTo(p.x, p.y)
        else ctx.moveTo(p.x, p.y)
        // A one-point route still leaves a dot (round caps)
        if (route.coords.length === 1) ctx.lineTo(p.x + 0.1, p.y)
      })
      ctx.stroke()
    }

    const image = ctx.getImageData(0, 0, width, height)
    const px = image.data
    for (let i = 0; i < px.length; i += 4) {
      const v = px[i]
      if (!v) continue
      const j = v * 4
      px[i] = LUT[j]
      px[i + 1] = LUT[j + 1]
      px[i + 2] = LUT[j + 2]
      px[i + 3] = LUT[j + 3]
    }
    ctx.putImageData(image, 0, 0)
  }
}
