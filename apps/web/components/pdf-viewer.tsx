"use client"

import "react-pdf/dist/Page/TextLayer.css"
import "./pdf-viewer.css"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Document, Page, pdfjs } from "react-pdf"

import { findEvidence, highlightItem } from "@/lib/evidence-match"

import { PdfError } from "./pdf-error"

pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url
).toString()

type Props = {
  url: string
  evidence: string | null
  // Changes on every preview click so re-clicking the same field scrolls again.
  focusKey: number
}

export default function PdfViewer({ url, evidence, focusKey }: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [numPages, setNumPages] = useState(0)
  const [pageText, setPageText] = useState<Map<number, string[]>>(new Map())
  const pendingScroll = useRef(false)

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const ro = new ResizeObserver(([entry]) =>
      setWidth(Math.floor(entry!.contentRect.width))
    )
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const allTextLoaded = numPages > 0 && pageText.size === numPages
  const match = useMemo(
    () => (evidence && allTextLoaded ? findEvidence(pageText, evidence) : null),
    [evidence, allTextLoaded, pageText]
  )

  const scrollToMark = useCallback(() => {
    if (!pendingScroll.current) return
    const mark = containerRef.current?.querySelector(".evidence-mark")
    if (!mark) return
    pendingScroll.current = false
    const scroller = mark.closest<HTMLElement>("[data-pdf-scroll]")
    if (!scroller) {
      mark.scrollIntoView({ block: "center", behavior: "smooth" })
      return
    }
    // scrollIntoView would also scroll the window around the sticky panel.
    const offset =
      mark.getBoundingClientRect().top - scroller.getBoundingClientRect().top
    scroller.scrollTo({
      top: scroller.scrollTop + offset - scroller.clientHeight / 2,
      behavior: "smooth",
    })
  }, [])

  useEffect(() => {
    pendingScroll.current = true
    scrollToMark()
  }, [focusKey, match, scrollToMark])

  const customTextRenderer = useCallback(
    ({
      str,
      pageIndex,
      itemIndex,
    }: {
      str: string
      pageIndex: number
      itemIndex: number
    }) => {
      const ranges =
        match?.pageIndex === pageIndex ? match.items.get(itemIndex) : undefined
      return ranges ? highlightItem(str, ranges) : str
    },
    [match]
  )

  return (
    <div ref={containerRef} className="pdf-viewer flex flex-col gap-3">
      {evidence && allTextLoaded && !match && (
        <p className="text-xs text-muted-foreground">
          Couldn&apos;t locate this quote in the PDF.
        </p>
      )}
      <Document
        file={url}
        // With suspense (the v11 default) load failures are thrown to the
        // nearest error boundary instead of rendering `error`.
        suspense={false}
        onLoadSuccess={(pdf) => {
          setPageText(new Map())
          setNumPages(pdf.numPages)
        }}
        onLoadError={() => setNumPages(0)}
        loading={<p className="text-sm text-muted-foreground">Loading PDF…</p>}
        error={<PdfError />}
        className="flex flex-col gap-3"
      >
        {width > 0 &&
          Array.from({ length: numPages }, (_, i) => (
            <Page
              key={i}
              pageIndex={i}
              width={width}
              renderAnnotationLayer={false}
              className="overflow-hidden rounded-lg border bg-white"
              customTextRenderer={customTextRenderer}
              onGetTextSuccess={({ items }) =>
                setPageText((prev) =>
                  new Map(prev).set(
                    i,
                    items.map((it) => ("str" in it ? it.str : ""))
                  )
                )
              }
              onRenderTextLayerSuccess={scrollToMark}
            />
          ))}
      </Document>
    </div>
  )
}
