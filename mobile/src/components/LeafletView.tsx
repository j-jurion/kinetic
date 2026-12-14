// A Leaflet map on mobile: the same Leaflet and OpenStreetMap tiles as the web app, in a WebView.
import { useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { WebView } from 'react-native-webview'
import type { WebViewMessageEvent } from 'react-native-webview'
import type { LatLng } from '@kinetic/shared/maps/routeMap'
import { ORIGIN } from '../lib/api'

// Same Leaflet and marker-cluster versions as web/package.json
const LEAFLET = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet'
const CLUSTER = 'https://unpkg.com/leaflet.markercluster@1.5.3/dist'

export interface MapLine {
  coords: LatLng[]
  color: string
  weight?: number
  opacity?: number
  /** Lines with an id can be tapped; the map reports every id under the finger. */
  id?: number
}

export interface MapMarker {
  at: LatLng
  color: string
  label: string
}

export interface MapSpec {
  lines: MapLine[]
  markers?: MapMarker[]
  /** HTML of a legend box in the bottom-left corner. */
  legend?: string | null
  /**
   * Draw tappable lines too small to see at the current zoom as pins, grouped into numbered
   * bubbles, so routes far from the rest stay findable when zoomed out.
   */
  pinSmall?: boolean
  /**
   * Open on these points (zoomed in no closer than `focusMaxZoom`) instead of on every line,
   * with a button that zooms out to all lines.
   */
  focus?: LatLng[]
  focusMaxZoom?: number
  /** Place the map on the first lines only; later specs (a filter change) keep the view. */
  keepView?: boolean
  /**
   * Draw the lines as a heatmap of how often each road was used (as the web's heatLayer.ts)
   * instead of in their colours; a tapped line is drawn on top of it.
   */
  heat?: boolean
}

const HTML = `<!doctype html>
<html>
<head>
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
<link rel="stylesheet" href="${LEAFLET}.css">
<script src="${LEAFLET}.js"></script>
<link rel="stylesheet" href="${CLUSTER}/MarkerCluster.css">
<script src="${CLUSTER}/leaflet.markercluster.js"></script>
<style>
  html, body, #map { margin: 0; height: 100%; }
  .kin-pin { width: 14px; height: 14px; margin: 2px; border-radius: 50%; box-sizing: border-box;
    border: 2.5px solid #fff; box-shadow: 0 1px 4px rgba(0,0,0,.45); transition: transform .1s ease; }
  .is-hl > .kin-pin { transform: scale(1.4); }
  .kin-cluster { display: grid; place-items: center; border-radius: 50%; box-sizing: border-box;
    color: #fff; font: 700 12px -apple-system, Roboto, sans-serif;
    border: 2.5px solid #fff; box-shadow: 0 1px 5px rgba(0,0,0,.45); }
  .kin-show-all { display: grid !important; place-items: center; width: 36px !important; height: 36px !important; }
  .kin-show-all svg { width: 20px; height: 20px; fill: #374151; }
</style>
</head>
<body>
<div id="map"></div>
<script>
  var map = L.map('map', { center: [50.85, 4.35], zoom: 8, zoomControl: false })
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    maxZoom: 19,
  }).addTo(map)
  var layers = L.layerGroup().addTo(map)
  var legend = null
  var showAll = null
  var placed = false
  var tappable = []
  var highlighted = []
  // A route smaller than this on screen becomes a pin (see MapSpec.pinSmall)
  var PIN_PX = 12
  var clusters = L.markerClusterGroup({
    showCoverageOnHover: false, spiderfyOnMaxZoom: false, maxClusterRadius: 35,
    iconCreateFunction: function (cluster) {
      var markers = cluster.getAllChildMarkers()
      var counts = {}
      markers.forEach(function (m) { counts[m.options.color] = (counts[m.options.color] || 0) + 1 })
      var color = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a] })[0]
      var n = markers.length
      var size = n < 10 ? 26 : n < 100 ? 32 : 38
      return L.divIcon({ className: '', iconSize: [size, size],
        html: '<div class="kin-cluster" style="width:' + size + 'px;height:' + size + 'px;background:' + color + '">' + n + '</div>' })
    },
  }).addTo(map)
  var pinSmall = false

  // Swap routes between line and pin to match their size at this zoom
  function layout() {
    if (!pinSmall) return
    var toPins = []
    var fromPins = []
    tappable.forEach(function (t) {
      var a = map.latLngToLayerPoint(t.bounds.getNorthWest())
      var b = map.latLngToLayerPoint(t.bounds.getSouthEast())
      var pinned = Math.max(b.x - a.x, b.y - a.y) < PIN_PX
      if (pinned === t.pinned) return
      t.pinned = pinned
      if (pinned) { t.line.remove(); toPins.push(t.pin) } else { t.line.addTo(layers); fromPins.push(t.pin) }
    })
    if (fromPins.length) clusters.removeLayers(fromPins)
    if (toPins.length) clusters.addLayers(toPins)
  }
  map.on('zoomend', layout)

  // The heatmap: the same drawing as web/src/lib/heatLayer.ts. Every route adds STEP to the
  // pixels it crosses, so a pixel's value counts the routes over it, coloured cold to hot.
  var STEP = 6, SATURATE = 24, LINE_PX = 2.5
  var STOPS = [[0, [91, 33, 182, 0.6]], [0.35, [219, 39, 119, 0.85]], [0.7, [249, 115, 22, 0.95]], [1, [253, 224, 71, 1]]]
  var LUT = (function () {
    var lut = new Uint8ClampedArray(256 * 4)
    for (var v = 1; v < 256; v++) {
      var n = v / STEP
      var t = Math.min(1, Math.log1p(n) / Math.log1p(SATURATE))
      var i = 1
      while (i < STOPS.length - 1 && STOPS[i][0] < t) i++
      var a = STOPS[i - 1][1], b = STOPS[i][1]
      var f = Math.max(0, Math.min(1, (t - STOPS[i - 1][0]) / (STOPS[i][0] - STOPS[i - 1][0])))
      for (var k = 0; k < 3; k++) lut[v * 4 + k] = a[k] + (b[k] - a[k]) * f
      // Anti-aliased edges add less than one route: faded out instead of drawn cold
      lut[v * 4 + 3] = 255 * (a[3] + (b[3] - a[3]) * f) * Math.min(1, n)
    }
    return lut
  })()
  // Under the lines, so a tapped route is drawn on top of it
  map.createPane('kinHeat').style.zIndex = '390'
  var HeatLines = L.Layer.extend({
    initialize: function (routes) {
      this.routes = routes.filter(function (c) { return c.length }).map(function (coords) { return { coords: coords, bounds: L.latLngBounds(coords) } })
    },
    onAdd: function (m) {
      this.host = m
      // Hidden while zooming (the old picture would sit at the wrong scale), drawn again after
      this.canvas = L.DomUtil.create('canvas', 'leaflet-zoom-hide')
      this.canvas.style.position = 'absolute'
      this.canvas.style.pointerEvents = 'none'
      m.getPane('kinHeat').appendChild(this.canvas)
      m.on('moveend zoomend resize', this.redraw, this)
      this.redraw()
      return this
    },
    onRemove: function (m) {
      m.off('moveend zoomend resize', this.redraw, this)
      this.canvas.remove()
      this.canvas = null
      this.host = null
      return this
    },
    redraw: function () {
      var m = this.host, canvas = this.canvas
      if (!m || !canvas) return
      var size = m.getSize()
      var dpr = Math.min(2, window.devicePixelRatio || 1)
      var width = Math.max(1, Math.round(size.x * dpr)), height = Math.max(1, Math.round(size.y * dpr))
      L.DomUtil.setPosition(canvas, m.containerPointToLayerPoint([0, 0]))
      canvas.width = width
      canvas.height = height
      canvas.style.width = size.x + 'px'
      canvas.style.height = size.y + 'px'
      var ctx = canvas.getContext('2d', { willReadFrequently: true })
      if (!ctx) return
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.globalCompositeOperation = 'lighter'
      ctx.strokeStyle = 'rgb(' + STEP + ',' + STEP + ',' + STEP + ')'
      ctx.lineWidth = LINE_PX
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      var view = m.getBounds().pad(0.05)
      this.routes.forEach(function (route) {
        if (!view.intersects(route.bounds)) return
        ctx.beginPath()
        route.coords.forEach(function (c, i) {
          var p = m.latLngToContainerPoint(c)
          if (i) ctx.lineTo(p.x, p.y)
          else ctx.moveTo(p.x, p.y)
          // A one-point route still leaves a dot (round caps)
          if (route.coords.length === 1) ctx.lineTo(p.x + 0.1, p.y)
        })
        ctx.stroke()
      })
      var image = ctx.getImageData(0, 0, width, height)
      var px = image.data
      for (var i = 0; i < px.length; i += 4) {
        var v = px[i]
        if (!v) continue
        var j = v * 4
        px[i] = LUT[j]; px[i + 1] = LUT[j + 1]; px[i + 2] = LUT[j + 2]; px[i + 3] = LUT[j + 3]
      }
      ctx.putImageData(image, 0, 0)
    },
  })
  var heatLayer = null
  var heat = false

  function pin(color, label, at) {
    var html = '<div style="width:22px;height:22px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);' +
      'background:' + color + ';border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.35)"></div>'
    return L.marker(at, { title: label, icon: L.divIcon({ html: html, className: '', iconSize: [22, 22], iconAnchor: [3, 22] }) })
  }

  window.renderMap = function (spec) {
    layers.clearLayers()
    clusters.clearLayers()
    heat = !!spec.heat
    // The heatmap draws every route itself, small ones included
    pinSmall = !!spec.pinSmall && !heat
    if (heatLayer) heatLayer.remove()
    heatLayer = heat ? new HeatLines(spec.lines.map(function (line) { return line.coords })).addTo(map) : null
    if (legend) legend.remove()
    if (showAll) showAll.remove()
    showAll = null
    tappable = []
    highlighted = []
    var bounds = []
    spec.lines.forEach(function (line) {
      var drawn = L.polyline(line.coords, {
        color: line.color, weight: line.weight || 3, opacity: line.opacity == null ? 0.85 : line.opacity, interactive: false,
      })
      // On the heatmap a line is only drawn once tapped
      if (!heat) drawn.addTo(layers)
      if (line.id != null) {
        var mid = line.coords[Math.floor(line.coords.length / 2)]
        tappable.push({
          id: line.id, line: drawn, coords: line.coords, weight: line.weight || 3, pinned: false,
          bounds: L.latLngBounds(line.coords),
          // Pins are found by the same hit-testing as lines, so they let taps through
          pin: L.marker(mid, { color: line.color, interactive: false, keyboard: false,
            icon: L.divIcon({ className: '', iconSize: [18, 18], html: '<div class="kin-pin" style="background:' + line.color + '"></div>' }) }),
        })
      }
      for (var i = 0; i < line.coords.length; i++) bounds.push(line.coords[i])
    })
    ;(spec.markers || []).forEach(function (m) { pin(m.color, m.label, m.at).addTo(layers) })
    if (spec.legend) {
      legend = new L.Control({ position: 'bottomleft' })
      legend.onAdd = function () { var box = L.DomUtil.create('div'); box.innerHTML = spec.legend; return box }
      legend.addTo(map)
    }
    var place = !(spec.keepView && placed)
    if (bounds.length) placed = true
    if (spec.focus && spec.focus.length) {
      if (place) map.fitBounds(L.latLngBounds(spec.focus), { padding: [20, 20], maxZoom: spec.focusMaxZoom || 18, animate: false })
      showAll = new L.Control({ position: 'topleft' })
      showAll.onAdd = function () {
        var bar = L.DomUtil.create('div', 'leaflet-bar')
        var btn = L.DomUtil.create('a', 'kin-show-all', bar)
        btn.href = '#'
        btn.setAttribute('role', 'button')
        btn.setAttribute('aria-label', 'Show all routes')
        btn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 3l2.3 2.3-2.89 2.87 1.42 1.42L18.7 6.7 21 9V3zM3 9l2.3-2.3 2.87 2.89 1.42-1.42L6.7 5.3 9 3H3zm6 12l-2.3-2.3 2.89-2.87-1.42-1.42L5.3 17.3 3 15v6zm12-6l-2.3 2.3-2.87-2.89-1.42 1.42 2.89 2.87L15 21h6z"/></svg>'
        L.DomEvent.disableClickPropagation(bar)
        L.DomEvent.on(btn, 'click', function (ev) {
          L.DomEvent.preventDefault(ev)
          map.fitBounds(L.latLngBounds(bounds), { padding: [20, 20] })
        })
        return bar
      }
      showAll.addTo(map)
    } else if (bounds.length && place) {
      map.fitBounds(L.latLngBounds(bounds), { padding: [20, 20], animate: false })
    }
    layout()
  }

  // Every tappable route within a finger's width of the tap, not just the topmost one
  map.on('click', function (e) {
    if (!tappable.length) return
    var at = e.layerPoint
    var hits = tappable.filter(function (t) {
      if (t.pinned) {
        // Only a pin shown on its own counts; one inside a bubble is reached by zooming in
        return clusters.getVisibleParent(t.pin) === t.pin && map.latLngToLayerPoint(t.pin.getLatLng()).distanceTo(at) <= 14
      }
      for (var i = 1; i < t.coords.length; i++) {
        var a = map.latLngToLayerPoint(t.coords[i - 1])
        var b = map.latLngToLayerPoint(t.coords[i])
        if (L.LineUtil.pointToSegmentDistance(at, a, b) <= 14) return true
      }
      return false
    })
    highlighted.forEach(function (t) {
      t.line.setStyle({ weight: t.weight })
      if (heat) t.line.remove()
      var el = t.pin.getElement()
      if (el) el.classList.remove('is-hl')
    })
    highlighted = hits
    hits.forEach(function (t) {
      t.line.setStyle({ weight: heat ? 4 : 7 })
      if (heat) t.line.addTo(layers)
      if (!t.pinned) t.line.bringToFront()
      var el = t.pin.getElement()
      if (el) el.classList.add('is-hl')
    })
    window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'tap', ids: hits.map(function (t) { return t.id }) }))
  })

  window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'ready' }))
</script>
</body>
</html>`

/**
 * A Leaflet map in a web view. Screen readers cannot explore the map, so it is one element
 * read as `label`; say where the same information can be found without the map.
 */
export function LeafletView({ spec, height, onTap, label }: {
  spec: MapSpec
  height: number | `${number}%`
  onTap?: (ids: number[]) => void
  label: string
}) {
  const web = useRef<WebView<object>>(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    if (ready) web.current?.injectJavaScript(`window.renderMap(${JSON.stringify(spec)}); true;`)
  }, [ready, spec])

  const onMessage = (event: WebViewMessageEvent) => {
    const message = JSON.parse(event.nativeEvent.data)
    if (message.type === 'ready') setReady(true)
    else if (message.type === 'tap') onTap?.(message.ids)
  }

  return (
    <View style={{ height, borderRadius: 12, overflow: 'hidden' }} accessible accessibilityRole="image" accessibilityLabel={label}>
      <WebView<object>
        ref={web}
        originWhitelist={['*']}
        // OpenStreetMap's tile policy asks for a Referer: send the app's own origin
        source={{ html: HTML, baseUrl: ORIGIN || 'https://localhost' }}
        onMessage={onMessage}
        nestedScrollEnabled
      />
    </View>
  )
}
