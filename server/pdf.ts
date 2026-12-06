// HTML → PDF with a headless Chrome. On Vercel/Lambda: @sparticuz/chromium.
// Locally: your installed Chrome (or CHROME_PATH). Real text, so ATS can read it.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import puppeteer, { type Browser } from 'puppeteer-core'
import { AppError } from './llm.js'

const LOCAL_CHROME = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
]

async function launch(): Promise<Browser> {
  if (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) {
    const { default: chromium } = await import('@sparticuz/chromium') // big: loaded only on the server host
    return puppeteer.launch({ args: chromium.args, executablePath: await chromium.executablePath(), headless: true })
  }
  const path = LOCAL_CHROME.find((p) => p && existsSync(p))
  if (!path) throw new AppError('No Chrome found to make the PDF.', 'Install Google Chrome, or set CHROME_PATH to a Chrome/Chromium binary.', 500)
  return puppeteer.launch({ executablePath: path, headless: true })
}

// Serverless Chromium has no Arial, so the PDF embeds Arimo (open-source, same metrics as Arial:
// lines wrap the same everywhere). Locally Arial is used first. Files ship via vercel.json includeFiles.
const FONT_DIR = join(process.cwd(), 'node_modules/@fontsource/arimo/files')
const FACES = ['400-normal', '400-italic', '600-normal', '700-normal']
let fontCss: string | null = null
function embeddedFonts(): string {
  if (fontCss !== null) return fontCss
  fontCss = ['latin-ext', 'latin'] // latin last = tried first
    .flatMap((subset) => FACES.map((face) => ({ file: join(FONT_DIR, `arimo-${subset}-${face}.woff2`), face })))
    .filter((f) => existsSync(f.file))
    .map(({ file, face }) => {
      const [weight, style] = face.split('-')
      const data = readFileSync(file).toString('base64')
      return `@font-face{font-family:Arimo;font-weight:${weight};font-style:${style};src:url(data:font/woff2;base64,${data}) format("woff2")}`
    })
    .join('')
  return fontCss
}

// A4 minus the @page margins (14mm top/bottom, 16mm left/right), in CSS px
const px = (mm: number) => (mm * 96) / 25.4
const CONTENT_W = px(210 - 32)
const CONTENT_H = px(297 - 28)

/**
 * Render a full HTML page to an A4 PDF (page size and margins come from the CSS @page rule).
 * Fit rule: if it is a bit over one page, shrink spacing (--s) by 10%, then 20%. Fonts never shrink.
 * Still too long → full spacing, and the CSS keeps page 2 clean (no lone heading or orphan bullet).
 */
export async function htmlToPdf(html: string): Promise<Uint8Array> {
  const browser = await launch()
  try {
    const page = await browser.newPage()
    await page.setJavaScriptEnabled(false) // the page's own scripts never run (we only measure it)
    await page.setViewport({ width: Math.round(CONTENT_W), height: Math.round(CONTENT_H) })
    await page.emulateMediaType('print')
    await page.setContent(html.replace('</head>', `<style>${embeddedFonts()}</style></head>`), { waitUntil: 'load' })
    await page.evaluate('document.fonts.ready')
    // Expressions as strings: the server is type-checked without the DOM lib
    const setScale = (s: number) => page.evaluate(`document.body.style.setProperty('--s', '${s}')`)
    const height = () => page.evaluate('document.body.scrollHeight') as Promise<number>
    if ((await height()) > CONTENT_H) {
      let fits = false
      for (const s of [0.9, 0.8]) {
        await setScale(s)
        if ((fits = (await height()) <= CONTENT_H)) break
      }
      if (!fits) await setScale(1)
    }
    return await page.pdf({ format: 'A4', preferCSSPageSize: true, printBackground: true })
  } finally {
    await browser.close()
  }
}
