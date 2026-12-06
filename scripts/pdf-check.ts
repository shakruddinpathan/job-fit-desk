// npm run pdf:check: build PDFs from 2 sample CVs, save a PNG of each page and the extracted text
// (what an ATS reads) into pdf-check/. Open the PNGs and look for anything cramped, glued or misaligned.
import { mkdir, writeFile } from 'node:fs/promises'
import { extractText, getDocumentProxy, renderPageAsImage } from 'unpdf'
import { htmlToPdf } from '../server/pdf.js'
import { parseCv, resumeDocument, type CvSection } from '../src/resumeTemplate.js'

const cv = (raw: [string, string[]][]): CvSection[] => raw.map(([title, lines]) => ({ title, lines: lines.map((text) => ({ text })) }))

// Short and tidy: must fit one page with room to spare
const SHORT = cv([
  ['', ['Priya Sharma', 'Frontend Engineer', 'London, UK | priya.sharma@example.com | +44 7700 900123', 'linkedin.com/in/priyasharma | github.com/priyas']],
  ['Summary', ['Frontend engineer with 5+ years building fast, accessible React apps for fintech teams.']],
  ['Skills', ['Languages: TypeScript, JavaScript, HTML, CSS', 'Frameworks: React, Next.js, Node.js', 'Tools: Jest, Playwright, Vite, Git']],
  ['Experience', [
    'Senior Frontend Engineer — Brightlane Labs, London   Mar 2022 – present',
    '• Rebuilt the checkout in React and TypeScript, cutting load time by 30%',
    '• Led a team of 4 engineers through a design-system migration',
    'Frontend Engineer, Nimbus Pay (2019 - 2022)',
    '• Built 20+ reusable components used across 3 products',
    '• Raised test coverage from 40% to 85% with Jest and Playwright',
  ]],
  ['Education', ['BSc Computer Science, University of Leeds, 2015 – 2019']],
])

// Long and messy: run-together bullets, inline markers, glued punctuation, mixed date formats
const LONG = cv([
  ['', ['Alexander Okonkwo-Fitzgerald', 'Staff Software Engineer · Platform & Infrastructure', 'Remote  alex.okonkwo@example.com  (415) 555-0199', 'https://www.linkedin.com/in/alexander-okonkwo-fitzgerald-platform-engineering/ | github.com/aokonkwo | aokonkwo.dev']],
  ['Professional Summary', ['Staff engineer with 12 years building distributed systems,developer platforms and data pipelines.Known for turning slow,fragile systems into fast,boring ones.']],
  ['Technical Skills', [
    'Languages: Go, Python, TypeScript, Java, SQL, Go',
    'Cloud & Infra: AWS (EC2, EKS, Lambda, S3), GCP, Kubernetes, Terraform, Docker',
    'Data: PostgreSQL, Kafka, Redis, BigQuery, dbt',
    'Practices: CI/CD, observability, SRE, incident response, system design',
  ]],
  ['Work Experience', [
    'Staff Software Engineer',
    'Cloudwright Inc. | San Francisco, CA | 04/2021 - present',
    'Series C developer-tools company, 400 engineers',
    '• Designed a multi-region Kubernetes platform serving 200+ services. Cut deploy time from 45 minutes to 6 minutes. Led migration of 120 services from EC2 to EKS with zero downtime',
    '● Built an internal developer portal used by 400 engineers ● Reduced on-call pages by 60% through SLO-based alerting ● Mentored 8 engineers, 3 promoted to senior',
    '- Saved $1.2M a year by right-sizing compute and moving batch jobs to spot instances.',
    'Senior Software Engineer, Datastream (January 2017 to March 2021)',
    'Built real-time ingestion pipelines on Kafka processing 2B events/day. Reduced p99 latency by 45%.',
    '1. Led the rewrite of the billing service in Go 2. Introduced contract testing across 15 teams 3. Ran 30+ incident reviews and published the runbook',
    'Software Engineer — Orbital Systems, Austin, TX   Jun 2014 – Dec 2016',
    '* Shipped a Python ETL framework adopted by 6 teams',
    '* Improved test coverage from 35% to 80%',
    '* Automated release notes, saving ~5 hours per release',
  ]],
  ['Projects', [
    'Shipyard — open-source Kubernetes deploy CLI | Go, Cobra, Helm | github.com/aokonkwo/shipyard',
    '• Reached 3,400 GitHub stars and 40 contributors',
    'Tracecat',
    'Tech stack: TypeScript, OpenTelemetry, ClickHouse',
    '• Built a tracing UI that renders 1M-span traces in under 2 seconds',
  ]],
  ['Education', [
    'MSc Distributed Systems',
    'University of Edinburgh, 2012 – 2013',
    'BEng Computer Engineering — University of Lagos  2008 - 2012',
    'First Class Honours',
  ]],
  ['Certifications', ['AWS Certified Solutions Architect – Professional (2022)', 'Certified Kubernetes Administrator (CKA), 2021']],
  ['Speaking', ['KubeCon NA 2023: Zero-downtime migrations at scale. GopherCon EU 2022: Building boring infrastructure']],
])

const OUT = 'pdf-check'
await mkdir(OUT, { recursive: true })
for (const [name, sections] of [['short', SHORT], ['long', LONG]] as const) {
  const pdf = await htmlToPdf(resumeDocument(parseCv(sections)))
  await writeFile(`${OUT}/${name}.pdf`, pdf)
  const doc = await getDocumentProxy(new Uint8Array(pdf))
  for (let i = 1; i <= doc.numPages; i++) {
    const png = await renderPageAsImage(new Uint8Array(pdf), i, { canvasImport: () => import('@napi-rs/canvas'), scale: 1.5 })
    await writeFile(`${OUT}/${name}-p${i}.png`, png)
  }
  const { text } = await extractText(new Uint8Array(pdf), { mergePages: true })
  await writeFile(`${OUT}/${name}.txt`, text)
  console.log(`${name}: ${doc.numPages} page(s), ${text.length} chars of selectable text → ${OUT}/${name}*.png`)
}
