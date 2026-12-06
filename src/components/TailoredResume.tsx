// The tailored CV, previewed as a real A4 page: the SAME template + CSS as the PDF (src/resumeTemplate.ts).
// On top, change markers (preview only, never in the PDF): edits in a yellow highlighter, removed lines
// struck through. Tap a marker to undo / restore it. Changes animate in one by one.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { KeyboardEvent, MouseEvent, RefObject } from 'react'
import { toast } from '../toast'
import { toProblem, type Problem } from '../problem'
import type { TailorResponse, TailoredResume as Tailored } from '../types'
import { finalSections, lineId, toText, type Choice } from '../tailorCv'
import { buildResumeHtml, esc, parseCv, scopedResumeCss, type CvSection, type Html, type Marker } from '../resumeTemplate'
import { downloadResumePdf } from '../api'
import ErrorNote from './ErrorNote'
import './TailoredResume.css'

interface Props {
  sectionRef: RefObject<HTMLElement | null>
  data: TailorResponse | null
  loading: boolean
  problem: Problem | null
  onTailor: () => void
}

const STAGGER_MS = 150
const PAPER_PX = (210 / 25.4) * 96 // A4 width in CSS px
const PAPER_CSS = scopedResumeCss('.resume-paper')

/** Keywords in the new text get an underline (each piece goes through `html`, which escapes). */
function withKeywords(text: string, keywords: string[], html: Html) {
  const terms = keywords.filter(Boolean).map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  if (terms.length === 0) return html(text)
  return text
    .split(new RegExp(`(${terms.join('|')})`, 'gi'))
    .map((part, i) => (i % 2 ? `<span class="rp-kw">${html(part)}</span>` : html(part)))
    .join('')
}

/** Preview HTML: every line (removed ones too), with markers. */
function previewHtml(t: Tailored, choices: Record<string, Choice>, view: 'tailored' | 'original', animate: boolean, touched: string | null) {
  const sections: CvSection[] = t.sections.map((s, si) => ({
    title: s.title,
    lines: s.lines.map((l, li) => {
      const id = lineId(si, li)
      const show = view === 'original' || l.status === 'removed' || choices[id] === 'undone' ? l.original : l.text
      return { text: show, id }
    }),
  }))
  if (view === 'original') return buildResumeHtml(parseCv(sections))

  // Changed lines play one after another
  const order = new Map<string, number>()
  t.sections.forEach((s, si) => s.lines.forEach((l, li) => l.status !== 'unchanged' && order.set(lineId(si, li), order.size)))
  const lineOf = (id: string) => {
    const [si, li] = id.split('-').map(Number)
    return t.sections[si].lines[li]
  }

  const mark: Marker = (text, id, html) => {
    const line = id ? lineOf(id) : undefined
    if (!id || !line || line.status === 'unchanged') return html(text)
    const undone = choices[id] === 'undone'
    const edited = line.status === 'edited'
    const cls = ['rp', undone ? 'rp-undone' : edited ? 'rp-edit' : 'rp-del', touched === id ? 'rp-pop' : ''].join(' ')
    const label = undone ? (edited ? 'Original text, tap to redo the edit' : 'Restored line, tap to remove again') : edited ? 'Edited, tap to undo' : 'Removed, tap to restore'
    const title = edited && !undone ? `Original: ${line.original}` : label
    const delay = animate ? ` style="--d:${300 + (order.get(id) ?? 0) * STAGGER_MS}ms"` : ''
    const body = edited && !undone ? withKeywords(text, line.keywordsUsed, html) : html(text)
    const tag = !undone && !edited ? 's' : edited && !undone ? 'mark' : 'span'
    return `<${tag} class="${cls}" data-id="${id}" role="button" tabindex="0" aria-label="${esc(label)}" title="${esc(title)}"${delay}>${body}</${tag}>`
  }
  return buildResumeHtml(parseCv(sections), mark)
}

/** Shrink the paper to the available width (mobile), never enlarge it. */
function usePaperZoom(ready: boolean) {
  const stageRef = useRef<HTMLDivElement>(null)
  const [zoom, setZoom] = useState(1)
  useLayoutEffect(() => {
    const el = stageRef.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setZoom(Math.min(1, e.contentRect.width / PAPER_PX)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [ready])
  return { stageRef, zoom }
}

export default function TailoredResume({ sectionRef, data, loading, problem, onTailor }: Props) {
  const [choices, setChoices] = useState<Record<string, Choice>>({})
  const [touched, setTouched] = useState<string | null>(null) // the last tapped line pops, without replaying the rest
  const [view, setView] = useState<'tailored' | 'original'>('tailored')
  const [play, setPlay] = useState(0)
  const [animate, setAnimate] = useState(true)
  const [copied, setCopied] = useState(false)
  const [pdfBusy, setPdfBusy] = useState(false)
  const [pdfProblem, setPdfProblem] = useState<Problem | null>(null)
  const { stageRef, zoom } = usePaperZoom(Boolean(data))

  // Stop replaying after the first run, so later taps don't restart every animation
  useEffect(() => {
    if (!animate) return
    const id = setTimeout(() => setAnimate(false), 4000)
    return () => clearTimeout(id)
  }, [animate, play])

  const heading = (
    <h3 id="tailor-title" className="report-heading" tabIndex={-1} data-focus>
      Tailored CV
    </h3>
  )

  if (!data) {
    return (
      <section ref={sectionRef} className="tailor scroll-target" aria-labelledby="tailor-title" aria-busy={loading}>
        {heading}
        {loading ? (
          <div className="tailor__loading" role="status">
            <p>Tailoring your CV for this job…</p>
            <div className="tailor__skeleton" aria-hidden="true">
              <span />
              <span />
              <span />
            </div>
          </div>
        ) : (
          <>
            <button type="button" className="btn btn--primary" onClick={onTailor}>
              Tailor my CV for this job
            </button>
            <p className="muted">We'll edit only what this job needs, nothing made up.</p>
          </>
        )}
        {problem && <ErrorNote problem={problem} title="Could not tailor the CV" />}
      </section>
    )
  }

  const t = data.tailored
  function toggle(id: string) {
    setAnimate(false)
    setTouched(id)
    setChoices((prev) => ({ ...prev, [id]: prev[id] === 'undone' ? 'pending' : 'undone' }))
  }
  function replay() {
    setView('tailored')
    setTouched(null)
    setAnimate(true)
    setPlay((p) => p + 1) // remounts the paper, so the CSS animations run again
  }
  async function handleCopy() {
    await navigator.clipboard.writeText(toText(t, choices))
    setCopied(true)
    toast('Copied')
    setTimeout(() => setCopied(false), 2000)
  }
  async function handleDownload() {
    setPdfBusy(true)
    setPdfProblem(null)
    try {
      await downloadResumePdf(finalSections(t, choices))
    } catch (err) {
      setPdfProblem(toProblem(err))
    } finally {
      setPdfBusy(false)
    }
  }
  // Clicks/keys on markers (the paper is HTML from the template, so we delegate)
  function onPaperClick(e: MouseEvent<HTMLDivElement>) {
    const target = e.target as HTMLElement
    const marker = target.closest<HTMLElement>('[data-id]')
    if (target.closest('a')) e.preventDefault() // links in the preview don't navigate away
    if (marker?.dataset.id) toggle(marker.dataset.id)
  }
  function onPaperKey(e: KeyboardEvent<HTMLDivElement>) {
    const marker = (e.target as HTMLElement).closest<HTMLElement>('[data-id]')
    if (marker?.dataset.id && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault()
      toggle(marker.dataset.id)
    }
  }

  return (
    <section ref={sectionRef} className="tailor scroll-target" aria-labelledby="tailor-title">
      <style>{PAPER_CSS}</style>
      <div className="tailor__head">
        {heading}
        <div className="tailor__actions">
          <button type="button" className="btn btn--secondary" onClick={replay}>
            ↻ Replay changes
          </button>
          <button
            type="button"
            className="btn btn--secondary"
            aria-pressed={view === 'original'}
            onClick={() => setView((v) => (v === 'original' ? 'tailored' : 'original'))}
          >
            {view === 'original' ? 'Show tailored' : 'Show original'}
          </button>
        </div>
      </div>
      {data.cached && <p className="muted">Saved result, no tokens used.</p>}
      {view === 'tailored' && (
        <p className="muted tailor__legend">
          <mark className="rp rp-edit">Edited</mark> <s className="rp rp-del">Removed</s> Tap a marked line to undo or restore it. Markers are not in the PDF.
        </p>
      )}

      <div className="resume-stage" ref={stageRef}>
        <div
          key={`${view}-${play}`}
          className={`resume-paper${animate ? ' rp-anim' : ''}`}
          style={{ zoom }}
          onClick={onPaperClick}
          onKeyDown={onPaperKey}
          dangerouslySetInnerHTML={{ __html: previewHtml(t, choices, view, animate, touched) }}
        />
      </div>

      <div className="tailor__actions">
        <button type="button" className="btn btn--primary" onClick={handleDownload} disabled={pdfBusy} aria-busy={pdfBusy}>
          {pdfBusy ? (
            <>
              <span className="spinner" aria-hidden="true" /> Making PDF…
            </>
          ) : (
            'Download PDF'
          )}
        </button>
        <button type="button" className="btn btn--secondary" onClick={handleCopy}>
          {copied ? 'Copied' : 'Copy all'}
        </button>
      </div>
      {pdfProblem && <ErrorNote problem={pdfProblem} title="Could not make the PDF" />}

      <div className="tailor__lists">
        <div>
          <h4>Keywords added</h4>
          {t.keywordsAdded.length ? <ul>{t.keywordsAdded.map((k) => <li key={k}>{k}</li>)}</ul> : <p className="muted">None</p>}
        </div>
        <div>
          <h4>Not added (no proof)</h4>
          {t.missingButNotAdded.length ? <ul>{t.missingButNotAdded.map((k) => <li key={k}>{k}</li>)}</ul> : <p className="muted">None</p>}
        </div>
      </div>
    </section>
  )
}
