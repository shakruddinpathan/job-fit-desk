// The resume layout, shared by the server (PDF) and the UI (preview), so both always match.
// 1. parseCv(): plain CV lines → a typed CV (split bullets, clean spacing).
// 2. ...and normalise the writing (dates, separators, skills, no trailing full stops). Never changes facts.
// 3. buildResumeHtml(cv) + RESUME_CSS: one column, ATS-safe. `mark` adds change markers (preview only).

// ---------- Model ----------

/** A piece of CV text. `id` = the source line, so the preview can mark changes. */
export interface Txt {
  text: string
  id?: string
}
export type SectionKind = 'summary' | 'skills' | 'experience' | 'projects' | 'education' | 'list'
export interface CvEntry {
  title: Txt | null
  org: Txt | null
  location: Txt | null
  dates: Txt | null
  context: Txt[]
  bullets: Txt[]
}
export interface CvSkillGroup {
  label: Txt | null
  items: Txt[]
}
export interface CvSectionModel {
  title: string
  kind: SectionKind
  paragraphs: Txt[]
  skillGroups: CvSkillGroup[]
  entries: CvEntry[]
  bullets: Txt[]
}
export interface Cv {
  name: Txt | null
  headline: Txt | null
  location: Txt | null
  contacts: { email: Txt | null; phone: Txt | null; linkedin: Txt | null; github: Txt | null; other: Txt[] }
  sections: CvSectionModel[]
}

/** Input: the CV as sections of plain lines (title "" = the top block: name, contact). */
export type CvLine = Txt
export interface CvSection {
  title: string
  lines: CvLine[]
}

export const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')

// ---------- Step 1: splitting and cleaning text ----------

const GLYPH = '[•●▪◦■►▸‣∙]'
const LEAD_RE = new RegExp(`^\\s*(?:${GLYPH}\\s*|[*\\-–—]\\s+|\\d{1,2}[.)]\\s+(?=\\S))`)
const ABBR_END = /(?:\b(?:e\.g|i\.e|etc|vs|inc|ltd|co|corp|jr|sr|dr|mr|mrs|ms|st|no|approx)|\b[A-Z])\.$/i
const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length
const hasLead = (s: string) => LEAD_RE.test(s)
const stripLead = (s: string) => s.replace(LEAD_RE, '').trim()
const trimSep = (s: string) => s.replace(/\(\s*\)/g, '').replace(/^[\s,;|·•–—-]+|[\s,;|·•–—-]+$/g, '').trim()

/** Spacing only: one space after punctuation, no space before it, no double spaces. */
export function tidy(s: string): string {
  return s
    .replace(/[ \t]+/g, ' ')
    .replace(/([a-z)%])([.!?;])([A-Z][a-z])/g, '$1$2 $3') // "API.Led" → "API. Led"
    .replace(/([,;])(?=[A-Za-z(])/g, '$1 ') // "React,Node" → "React, Node" (not 10,000)
    .replace(/(?<!https?|mailto):(?=[A-Za-z])/gi, ': ')
    .replace(/\s+([,;!?])(?=\s|$)/g, '$1')
    .replace(/\s+\.(?=\s|$)/g, '.')
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

/** One line → its bullets: inline markers, "1. … 2. …", and run-together sentences. */
function splitBullets(line: string): string[] {
  const numbered = /^\s*1[.)]\s/.test(line)
  return line
    .split(new RegExp(`\\s*${GLYPH}\\s*`))
    .flatMap((p) => p.split(/(?<=[.;!?])\s+[-–*]\s+/))
    .flatMap((p) => (numbered ? p.split(/\s+\d{1,2}[.)]\s+(?=[A-Z])/) : [p]))
    .flatMap(splitSentences)
    .map(finishBullet)
    .filter(Boolean)
}

/** "Built X. Led Y" → ["Built X.", "Led Y"]; skips "e.g. React" and tiny fragments. */
function splitSentences(s: string): string[] {
  const out: string[] = []
  let start = 0
  for (const m of s.matchAll(/[.!?](?=\s+[A-Z])/g)) {
    const end = (m.index ?? 0) + 1
    const piece = s.slice(start, end)
    if (ABBR_END.test(piece) || words(piece) < 3 || words(s.slice(end)) < 3) continue
    out.push(piece)
    start = end
  }
  out.push(s.slice(start))
  return out
}

/** Bullets: tidy, no full stop at the end, first word capitalised. */
function finishBullet(s: string): string {
  let t = tidy(stripLead(s))
  if (!ABBR_END.test(t)) t = t.replace(/[.;,]+$/, '')
  return /^[a-z]{4,}\b/.test(t) ? t[0].toUpperCase() + t.slice(1) : t
}

/** "a, b (c, d); e" → ["a", "b (c, d)", "e"]: commas inside brackets stay. */
function splitList(s: string): string[] {
  const out: string[] = []
  let depth = 0
  let cur = ''
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (ch === '(' || ch === '[') depth++
    if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1)
    const sep = depth === 0 && (ch === ',' || ch === ';' || ((ch === '|' || ch === '·' || ch === '•') && s[i - 1] === ' '))
    if (sep) {
      out.push(cur)
      cur = ''
    } else cur += ch
  }
  out.push(cur)
  return out.map((x) => tidy(trimSep(x))).filter(Boolean)
}

// ---------- Step 2: normalising dates, contacts, sections ----------

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const MON = '(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?'
const ONE = `(?:${MON}\\s+(?:19|20)\\d{2}|\\d{1,2}[/.-](?:19|20)\\d{2}|(?:19|20)\\d{2})`
const NOW = '(?:present|current|now|today|ongoing)'
const DATE_RE = new RegExp(`\\(?\\b${ONE}(?:\\s*(?:[–—-]|to|until)\\s*(?:${ONE}|${NOW}))?\\b\\)?`, 'i')

/** "april 2019 - 10/2026" → "Apr 2019 – Oct 2026"; "2021 to now" → "2021 – Present" */
function normDate(raw: string): string {
  return raw
    .replace(/[()]/g, '')
    .split(/\s*(?:[–—]|\bto\b|\buntil\b)\s*|\s+-\s+|(?<=\d{4})-/i)
    .map((p) => {
      p = p.trim()
      if (new RegExp(`^${NOW}$`, 'i').test(p)) return 'Present'
      const num = p.match(/^(\d{1,2})[/.-]((?:19|20)\d{2})$/)
      if (num && +num[1] >= 1 && +num[1] <= 12) return `${cap(MONTHS[+num[1] - 1])} ${num[2]}`
      const mon = p.match(/^([a-z]{3})[a-z]*\.?\s+(\d{4})$/i)
      return mon ? `${cap(mon[1].toLowerCase())} ${mon[2]}` : p
    })
    .filter(Boolean)
    .join(' – ')
}
const cap = (s: string) => s[0].toUpperCase() + s.slice(1)

/** "Engineer, Acme (2021 – present)" → ["Engineer, Acme", "2021 – Present"] */
function splitDate(line: string): [string, string] {
  const m = line.match(DATE_RE)
  if (!m) return [line, '']
  return [trimSep(line.replace(m[0], '')), normDate(m[0])]
}

const EMAIL_RE = /^\S+@\S+\.\S+$/
const PHONE_RE = /^\+?[\d\s().-]{8,}$/
const URL_RE = /^(https?:\/\/\S+|www\.\S+|\S+\.(?:com|io|dev|org|net|app|me|co|ai|in|uk)(?:\/\S*)?)$/i
const REMOTE_RE = /^(remote|hybrid|on-?site)\b/i
const isLocation = (s: string) =>
  REMOTE_RE.test(s) || (/^[A-Z][A-Za-z.' -]+(?:,\s*[A-Z][A-Za-z.' -]+){1,2}$/.test(s) && words(s) <= 5)
const DEGREE_RE = /\b(bachelor|master|b\.?sc|m\.?sc|b\.?a|m\.?a|b\.?tech|m\.?tech|b\.?e|ph\.?d|mba|diploma|degree|certificate|associate|high school|a-levels?|gcses?)\b/i

function kindOf(title: string): SectionKind {
  const t = title.toLowerCase()
  if (/summary|profile|about|objective/.test(t)) return 'summary'
  if (/skill|technolog|tools|stack|competenc/.test(t)) return 'skills'
  if (/experience|employment|work history|career|volunteer/.test(t)) return 'experience'
  if (/project/.test(t)) return 'projects'
  if (/education|academic|qualification/.test(t)) return 'education'
  return 'list'
}

/** Plain CV lines → typed, normalised CV. */
export function parseCv(sections: CvSection[]): Cv {
  const cv: Cv = { name: null, headline: null, location: null, contacts: { email: null, phone: null, linkedin: null, github: null, other: [] }, sections: [] }
  sections.forEach((s, i) => {
    const lines = s.lines.filter((l) => l.text.trim())
    if (i === 0 && !s.title.trim()) return parseHeader(lines, cv)
    const title = tidy(s.title).replace(/:$/, '')
    const sec = parseSection(title, kindOf(title), lines)
    if (sec.paragraphs.length + sec.skillGroups.length + sec.entries.length + sec.bullets.length) cv.sections.push(sec)
  })
  return cv
}

/** Top block: name, headline, location, contacts (labels like "Email:" dropped). */
function parseHeader(lines: CvLine[], cv: Cv) {
  const pieces = lines.flatMap((l) =>
    l.text
      .split(/\s+[|·•]\s+|\s{2,}|\t/)
      .map((p) => ({ text: trimSep(p).replace(/^(e-?mail|phone|mobile|tel|cell|linkedin|github|web(?:site)?|portfolio|location|address)\s*:\s*/i, ''), id: l.id }))
      .filter((p) => p.text),
  )
  const [name, ...rest] = pieces
  if (!name) return
  cv.name = { text: tidy(name.text), id: name.id }
  const head: Txt[] = []
  const c = cv.contacts
  for (const p of rest) {
    if (EMAIL_RE.test(p.text) && !c.email) c.email = p
    else if (PHONE_RE.test(p.text) && p.text.replace(/\D/g, '').length >= 7 && !c.phone) c.phone = p
    else if (/linkedin\./i.test(p.text) && !c.linkedin) c.linkedin = p
    else if (/github\./i.test(p.text) && !c.github) c.github = p
    else if (URL_RE.test(p.text) || EMAIL_RE.test(p.text)) c.other.push(p)
    else if ((head.length || REMOTE_RE.test(p.text)) && isLocation(p.text) && !cv.location) cv.location = p
    else if (!head.length || head[0].id === p.id) head.push({ text: tidy(p.text), id: p.id })
    else c.other.push(p)
  }
  if (head.length) cv.headline = { text: head.map((h) => h.text).join(' · '), id: head[0].id }
}

function parseSection(title: string, kind: SectionKind, lines: CvLine[]): CvSectionModel {
  const sec: CvSectionModel = { title, kind, paragraphs: [], skillGroups: [], entries: [], bullets: [] }
  const bulletsOf = (l: CvLine) => splitBullets(l.text).map((text) => ({ text, id: l.id }))
  if (kind === 'skills') sec.skillGroups = parseSkills(lines)
  else if (kind === 'list') sec.bullets = lines.flatMap(bulletsOf)
  else if (kind === 'summary') {
    for (const l of lines) {
      if (hasLead(l.text) || new RegExp(GLYPH).test(l.text)) sec.bullets.push(...bulletsOf(l))
      else sec.paragraphs.push({ text: tidy(l.text), id: l.id })
    }
  } else {
    // Entries: header lines (title, org, dates, context), then bullets
    let cur: { heads: Txt[]; bullets: Txt[] } | null = null
    const groups: { heads: Txt[]; bullets: Txt[] }[] = []
    for (const l of lines) {
      const text = l.text.trim()
      const dated = DATE_RE.test(text)
      // Header even if long: "Name — desc | stack | link", "Title, Org  2019 – 2021", a degree
      const headLike = !/[.!]$/.test(text) && text.length < 160 && ((dated && words(text) <= 16) || /\s[|—–]\s/.test(text))
      const forceHead = (!hasLead(text) && headLike) || (kind === 'education' && (dated || DEGREE_RE.test(text)) && text.length < 140)
      if (!forceHead && isBulletLine(text)) {
        ;(cur ? cur.bullets : sec.bullets).push(...bulletsOf(l))
        continue
      }
      const curDated = cur?.heads.some((h) => DATE_RE.test(h.text))
      const newDegree = kind === 'education' && DEGREE_RE.test(text) && cur?.heads.some((h) => DEGREE_RE.test(h.text))
      if (!cur || cur.bullets.length || (dated && curDated) || newDegree) groups.push((cur = { heads: [], bullets: [] }))
      cur.heads.push({ text: tidy(stripLead(text)), id: l.id })
    }
    sec.entries = groups.map((g) => toEntry(g.heads, g.bullets, kind))
  }
  return sec
}

/** Inside an entry: a marked line, a long line, a sentence, or several sentences run together. */
function isBulletLine(s: string): boolean {
  if (hasLead(s) || s.length > 90 || (/[.!]$/.test(s) && words(s) > 6)) return true
  const parts = s.split(new RegExp(`\\s*${GLYPH}\\s*`))
  return parts.length > 1 && parts.every((p) => words(p) >= 4)
}

/** "Engineer | Acme" → ["Engineer", "Acme"]; commas split only if nothing stronger is there. */
function splitParts(s: string): string[] {
  const strong = s.split(/\s+(?:[|·•@—–-]|at)\s+/)
  return (strong.length > 1 ? strong : s.split(/,\s+/)).map(trimSep).filter(Boolean)
}

function toEntry(heads: Txt[], bullets: Txt[], kind: SectionKind): CvEntry {
  const e: CvEntry = { title: null, org: null, location: null, dates: null, context: [], bullets }
  const di = heads.slice(0, 2).findIndex((h) => DATE_RE.test(h.text))
  // Title on line 1, "org … dates" (or a short org line) on line 2
  let mainCount = di === 1 ? 2 : 1
  const oneLine = splitParts(splitDate(heads[0].text)[0]).length === 1
  const second = heads[1]?.text ?? ''
  const labelled = /^[^:]{1,30}:\s/.test(second) || (kind === 'projects' && second.includes(','))
  if (di !== 1 && oneLine && second && !DATE_RE.test(second) && !labelled && words(second) <= 8) mainCount = 2

  const parts: Txt[] = []
  heads.slice(0, mainCount).forEach((h, i) => {
    let text = h.text
    if (i === di) {
      const [rest, date] = splitDate(text)
      e.dates = { text: date, id: h.id }
      text = rest
    }
    parts.push(...splitParts(text).map((p) => ({ text: p, id: h.id })))
  })
  for (const h of heads.slice(mainCount)) {
    const [rest, date] = splitDate(h.text)
    if (date && !rest && !e.dates) e.dates = { text: date, id: h.id }
    else e.context.push(h)
  }

  const ri = parts.findIndex((p, i) => i > 0 && REMOTE_RE.test(p.text))
  if (ri > 0) e.location = parts.splice(ri, 1)[0]
  const [title, ...more] = parts
  e.title = title ?? null
  if (kind === 'projects') {
    // "Name — description | stack | link" → row "Name — Description", context "stack · link"
    if (more[0] && !URL_RE.test(more[0].text) && !more[0].text.includes(',')) {
      const d = more.shift() as Txt
      e.org = { text: /^[a-z]{4,}\b/.test(d.text) ? cap(d.text) : d.text, id: d.id }
    }
    if (more.length) e.context.unshift({ text: more.map((p) => p.text).join(' · '), id: more[0].id })
    // Tech stacks use " · "
    e.context = e.context.map((c) => (c === e.context[0] && more.length) || /^(tech(nologies)?( stack)?|stack|tools|built with)\s*:/i.test(c.text) ? { ...c, text: c.text.replace(/,\s*/g, ' · ') } : c)
    return e
  }
  const [org, ...extra] = more
  e.org = org ?? null
  if (extra.length && !e.location) e.location = { text: extra.map((p) => p.text).join(', '), id: extra[0].id }
  // "Acme, London" → org "Acme", location "London" (not "Acme, Inc.")
  const comma = e.org?.text.match(/^(.+),\s*([^,]+)$/)
  if (e.org && comma && !e.location && !/^(inc|ltd|llc|gmbh|plc|corp|co)\.?$/i.test(comma[2])) {
    e.location = { text: comma[2], id: e.org.id }
    e.org = { text: comma[1], id: e.org.id }
  }
  return e
}

/** One group per line: "Label: a, b, c". Single unlabelled items are gathered into one group. No duplicates. */
function parseSkills(lines: CvLine[]): CvSkillGroup[] {
  const groups: CvSkillGroup[] = []
  const seen = new Set<string>()
  let loose: CvSkillGroup | null = null
  for (const l of lines) {
    const text = tidy(stripLead(l.text))
    const i = text.indexOf(':')
    const label = i > 0 && i < 40 ? text.slice(0, i).trim() : ''
    const items: Txt[] = []
    for (const x of splitList(label ? text.slice(i + 1) : text)) {
      if (seen.has(x.toLowerCase())) continue
      seen.add(x.toLowerCase())
      items.push({ text: x, id: l.id })
    }
    if (!items.length) continue
    if (label) {
      groups.push({ label: { text: label, id: l.id }, items })
      loose = null
    } else if (items.length === 1) {
      if (loose) loose.items.push(...items)
      else groups.push((loose = { label: null, items }))
    } else {
      groups.push({ label: null, items })
      loose = null
    }
  }
  return groups
}

// ---------- Step 3: the template ----------

export const ACCENT = '#1F3A5F'
// Spacing is scaled by --s (1 → 0.8) to fit one page; fonts never shrink.
// No positioned elements: Chrome paints them out of order, which scrambles the text an ATS extracts.
const sp = (pt: number) => `calc(${pt}pt*var(--s,1))`
export const RESUME_CSS = `@page{size:A4;margin:14mm 16mm}
body{font-family:Arial,"Liberation Sans",Arimo,Helvetica,sans-serif;font-size:10.5pt;line-height:1.4;color:#1a1a1a;margin:0}
h1,h2{font-family:inherit}
h1{font-size:22pt;line-height:1.15;font-weight:700;letter-spacing:0;margin:0 0 2pt}
.headline{font-size:11.5pt;font-weight:600;color:${ACCENT};margin:0 0 4pt}
.contact{font-size:10pt;color:#444;margin:0 0 2pt;overflow-wrap:anywhere}
a{color:inherit;text-decoration:none}
h2{font-size:11pt;font-weight:700;text-transform:uppercase;letter-spacing:.6pt;color:${ACCENT};margin:${sp(12)} 0 ${sp(4)};padding:0 0 1.5pt;border-bottom:.75pt solid ${ACCENT};break-after:avoid}
p{margin:0 0 ${sp(4)};orphans:2;widows:2}
.entry{margin:0 0 ${sp(8)};break-inside:avoid}
.row{display:flex;justify-content:space-between;align-items:baseline;gap:12pt;margin:0 0 2pt}
.what{font-weight:700}
.when{flex:none;white-space:nowrap}
.ctx{font-style:italic;color:#555;margin:0 0 ${sp(3)}}
.skill{margin:0 0 ${sp(3)}}
ul{list-style:none;margin:0 0 ${sp(4)};padding:0 0 0 14pt}
li{margin:0 0 ${sp(3)};orphans:2;widows:2}
li::before{content:"•";display:inline-block;width:10pt;margin-left:-10pt;color:${ACCENT}}
li:first-child{break-after:avoid}
li:last-child{break-before:avoid}
section>:last-child,.entry>:last-child,li:last-child{margin-bottom:0}`

/** RESUME_CSS for use inside a page: `body` becomes the scope, every other selector is prefixed, @page is dropped. */
export function scopedResumeCss(scope: string): string {
  return RESUME_CSS.split('}')
    .map((rule) => rule.trim())
    .filter((rule) => rule && !rule.startsWith('@page'))
    .map((rule) => {
      const [sel, decl] = rule.split('{')
      const scoped = sel.split(',').map((s) => (s.trim() === 'body' ? scope : `${scope} ${s.trim()}`))
      return `${scoped.join(',')}{${decl}}`
    })
    .join('\n')
}

/** Text → HTML. Must escape. */
export type Html = (text: string) => string
/** Wraps one piece of CV text; the preview uses it for change markers. Call `html(text)` for the body. */
export type Marker = (text: string, id: string | undefined, html: Html) => string

/** Bold the key numbers in a bullet: 30%, 200+, $1.2M, 3x, "5 engineers" (not years or "React 18"). */
export function boldNumbers(html: string): string {
  return html.replace(
    /(?<![\w#&;./-])([$£€₹]?\d(?:[\d,.]*\d)?)(\s?(?:%|\+|x|k|K|M|B|bn|million|billion))?(?![\w%+/])/g,
    (m: string, num: string, suf: string | undefined, off: number, str: string) => {
      if (/^[$£€₹]/.test(num) || suf) return `<b>${m}</b>`
      if (/^(19|20)\d{2}$/.test(num)) return m
      const before = str.slice(0, off)
      if (/\S\s+[A-Z][\w.]*\s$/.test(before)) return m // version after a mid-sentence name: "React 18"
      return `<b>${m}</b>`
    },
  )
}
const rich: Html = (s) => boldNumbers(esc(s))

const display = (url: string) => url.replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/\/$/, '')
const href = (s: string) => (EMAIL_RE.test(s) ? `mailto:${s}` : /^https?:/i.test(s) ? s : `https://${s}`)

/** Fill the template. Returns the inner HTML of <body>. */
export function buildResumeHtml(cv: Cv, mark: Marker = (t, _id, html) => html(t)): string {
  const m = (t: Txt | null, html: Html = esc) => (t ? mark(t.text, t.id, html) : '')
  const link = (t: Txt) => `<a href="${esc(href(t.text))}">${mark(EMAIL_RE.test(t.text) ? t.text : display(t.text), t.id, esc)}</a>`
  const ul = (items: Txt[]) => (items.length ? `<ul>${items.map((b) => `<li>${m(b, rich)}</li>`).join('')}</ul>` : '')
  const out: string[] = []

  // Header: name, headline, then "location · email · phone" and "linkedin · github · other"
  const c = cv.contacts
  if (cv.name) out.push(`<h1>${m(cv.name)}</h1>`)
  if (cv.headline) out.push(`<p class="headline">${m(cv.headline)}</p>`)
  const line1 = [cv.location && m(cv.location), c.email && link(c.email), c.phone && m(c.phone)]
  const line2 = [c.linkedin, c.github, ...c.other].map((t) => t && (URL_RE.test(t.text) || EMAIL_RE.test(t.text) ? link(t) : m(t)))
  for (const line of [line1, line2]) {
    const parts = line.filter(Boolean)
    if (parts.length) out.push(`<p class="contact">${parts.join(' · ')}</p>`)
  }
  if (out.length) out.splice(0, out.length, `<header>${out.join('')}</header>`)

  for (const s of cv.sections) {
    const body: string[] = s.paragraphs.map((p) => `<p>${m(p)}</p>`)
    for (const g of s.skillGroups) {
      // Items from the same line share one marker
      const chunks: Txt[] = []
      for (const it of g.items) {
        const last = chunks[chunks.length - 1]
        if (last && last.id === it.id) last.text += `, ${it.text}`
        else chunks.push({ ...it })
      }
      body.push(`<p class="skill">${g.label ? `<b>${m(g.label)}:</b> ` : ''}${chunks.map((x) => m(x)).join(', ')}</p>`)
    }
    body.push(ul(s.bullets))
    for (const e of s.entries) {
      const left = [m(e.title), m(e.org)].filter(Boolean).join(' — ') + (e.location ? `, ${m(e.location)}` : '')
      const row = `<div class="row"><span class="what">${left}</span>${e.dates ? `<span class="when">${m(e.dates)}</span>` : ''}</div>`
      body.push(`<div class="entry">${row}${e.context.map((x) => `<p class="ctx">${m(x)}</p>`).join('')}${ul(e.bullets)}</div>`)
    }
    out.push(`<section><h2>${esc(s.title)}</h2>${body.join('')}</section>`)
  }
  return out.join('\n')
}

/** A full HTML page, ready for the PDF renderer. */
export function resumeDocument(cv: Cv): string {
  const title = esc(cv.name?.text || 'Resume')
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title><style>${RESUME_CSS}</style></head><body>${buildResumeHtml(cv)}</body></html>`
}
