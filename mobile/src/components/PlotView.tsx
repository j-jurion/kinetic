// A Plotly chart on mobile: the same plotly.js as the web app, running in a WebView, so the
// shared chart builders render identically on both.
import { useEffect, useMemo, useRef, useState } from 'react'
import { View } from 'react-native'
import { router } from 'expo-router'
import type { Href } from 'expo-router'
import { WebView } from 'react-native-webview'
import type { WebViewMessageEvent } from 'react-native-webview'
import type { Data, Layout } from 'plotly.js-dist-min'
import { themedChart } from '@kinetic/shared/charts/theme'
import type { Chart } from '@kinetic/shared/charts/theme'
import { pointLink } from '@kinetic/shared/charts/chartLinks'
import { parseDayKey, periodLabel } from '@kinetic/shared/activities/activityList'
import { useColors } from '../lib/theme'
import { Button } from './ui'

// Same plotly.js version as web/package.json
const PLOTLY_URL = 'https://cdn.jsdelivr.net/npm/plotly.js-dist-min@4.3.0/plotly.min.js'

const HTML = `<!doctype html>
<html>
<head>
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
<style>html, body, #chart { margin: 0; height: 100%; background: transparent; }</style>
<script src="${PLOTLY_URL}"></script>
</head>
<body>
<div id="chart"></div>
<script>
  var listening = false
  window.renderChart = function (spec) {
    Plotly.react('chart', spec.data, spec.layout, { responsive: true, displaylogo: false, displayModeBar: false, scrollZoom: false, doubleClick: false }).then(function (plot) {
      if (listening) return
      listening = true
      // The tapped point, as far as its link (see chartLinks) needs it
      plot.on('plotly_click', function (event) {
        var p = event.points[0]
        if (!p) return
        window.ReactNativeWebView.postMessage(JSON.stringify({
          type: 'point',
          point: { data: { meta: p.data && p.data.meta }, pointIndex: p.pointIndex, pointNumber: p.pointNumber },
        }))
      })
    })
  }
  window.ReactNativeWebView.postMessage('ready')
</script>
</body>
</html>`

/** Narrow screens get smaller side margins than the web layouts ask for. */
function compact(layout: Partial<Layout>): Partial<Layout> {
  const margin = layout.margin ?? {}
  return {
    ...layout,
    margin: { ...margin, l: Math.min(margin.l ?? 50, 52), r: Math.min(margin.r ?? 20, 46) },
  }
}

/** What a chart point's link opens, for its button: "Open activity" or the period's list. */
export function linkLabel(link: string): string {
  if (link.startsWith('/activity/')) return 'Open activity'
  const query = new URLSearchParams(link.split('?')[1] ?? '')
  const period = periodLabel(parseDayKey(query.get('from')), parseDayKey(query.get('to')))
  return period ? `Show activities · ${period}` : 'Show activities'
}

export function PlotView({ data, layout, height }: { data: Data[]; layout: Partial<Layout>; height: number }) {
  const web = useRef<WebView<object>>(null)
  const [ready, setReady] = useState(false)
  // The link of the point tapped last; tapping a point shows its value, the button below opens it
  const [link, setLink] = useState<string | null>(null)
  const c = useColors()

  // New data: the tapped point may no longer be there
  useEffect(() => setLink(null), [data])

  const onMessage = (event: WebViewMessageEvent) => {
    const message = event.nativeEvent.data
    if (message === 'ready') return setReady(true)
    try {
      const parsed = JSON.parse(message) as { type?: string; point?: Parameters<typeof pointLink>[0] }
      if (parsed.type === 'point') setLink(pointLink(parsed.point))
    } catch {
      // Not one of ours
    }
  }

  useEffect(() => {
    if (!ready) return
    const spec = themedChart({ data, layout: compact(layout) }, c.dark)
    web.current?.injectJavaScript(`window.renderChart(${JSON.stringify(spec)}); true;`)
  }, [ready, data, layout, c.dark])

  // Plotly draws a picture screen readers cannot follow: name the chart after its title
  return (
    <View style={{ gap: 6 }}>
      <View style={{ height }} accessible accessibilityRole="image" accessibilityLabel={chartLabel(layout)}>
        {/* <object>: the default type argument (undefined) turns the props into never */}
        <WebView<object>
          ref={web}
          originWhitelist={['*']}
          source={{ html: HTML }}
          onMessage={onMessage}
          style={{ backgroundColor: 'transparent' }}
          scrollEnabled={false}
          nestedScrollEnabled
        />
      </View>
      {link && <Button title={linkLabel(link)} icon={link.startsWith('/activity/') ? 'open_in_new' : 'list'} variant="outlined" onPress={() => router.push(link as Href)} />}
    </View>
  )
}

/** A [traces, layout] chart from the shared builders. */
export function ChartView({ chart, height = 320 }: { chart: Chart; height?: number }) {
  const [data, layout] = useMemo(() => chart, [chart])
  return <PlotView data={data} layout={layout} height={height} />
}

/** The chart's title as plain text (Plotly titles may hold <b>, <br> and the like). */
function chartLabel(layout: Partial<Layout>): string {
  const title = typeof layout.title === 'string' ? layout.title : layout.title?.text
  const text = (title ?? '').replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim()
  return text ? `Chart: ${text}` : 'Chart'
}
