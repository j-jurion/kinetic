import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Icon } from './icons'

/**
 * A compact bar with a page's filters, docked under the app header once the page header has
 * scrolled out of view, so the filters can be changed from anywhere on a long page.
 * Place it right after the page's ``PageHeader``; the marker it renders tracks the header's bottom.
 */
export function StickyFilters({ icon, title, children }: { icon: string; title: string; children: ReactNode }) {
  const marker = useRef<HTMLDivElement>(null)
  const [shown, setShown] = useState(false)

  useEffect(() => {
    const element = marker.current
    if (!element) return
    // The app header is 60px high: the bar shows once the marker has gone under it
    const observer = new IntersectionObserver(
      ([entry]) => setShown(!entry.isIntersecting && entry.boundingClientRect.top < 60),
      { rootMargin: '-60px 0px 0px 0px' },
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  return (
    <>
      <div ref={marker} className="sticky-filters-marker" aria-hidden />
      <div className={`sticky-filters ${shown ? 'sticky-filters--shown' : ''}`} inert={!shown}>
        <div className="sticky-filters-inner">
          <button
            type="button"
            className="sticky-filters-title"
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            title="Back to top"
          >
            <span className="sticky-filters-icon">
              <Icon name={icon} size={16} />
            </span>
            {title}
          </button>
          <div className="sticky-filters-actions">{children}</div>
        </div>
      </div>
    </>
  )
}
