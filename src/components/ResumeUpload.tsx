// Step 1: drag-and-drop zone + "Choose file" button.
// While the server reads the file we show "Reading your resume…".
import { useRef, useState, type DragEvent } from 'react'
import ErrorNote from './ErrorNote'
import './ResumeUpload.css'

interface Props {
  onFile: (file: File) => void
  /** Name of the file being read, or null when idle. */
  readingFile: string | null
}

const ACCEPT = '.pdf,.docx,.txt'
const MAX_BYTES = 4 * 1024 * 1024 // same limit as the server (Vercel allows 4.5 MB per request)

/** Quick check in the browser, so obvious mistakes fail instantly. The server checks again. */
function checkFile(file: File): string | null {
  const ext = file.name.toLowerCase().split('.').pop() ?? ''
  if (!['pdf', 'docx', 'txt'].includes(ext)) return `"${file.name}" is not a PDF, DOCX or TXT file.`
  if (file.size > MAX_BYTES) return 'The file is larger than 4 MB.'
  return null
}

export default function ResumeUpload({ onFile, readingFile }: Props) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const [localError, setLocalError] = useState<string | null>(null)

  function pick(file: File | undefined) {
    if (!file) return
    const problem = checkFile(file)
    setLocalError(problem)
    if (!problem) onFile(file)
  }

  function onDrop(e: DragEvent) {
    e.preventDefault()
    setDragging(false)
    if (!readingFile) pick(e.dataTransfer.files[0])
  }

  if (readingFile) {
    return (
      <div className="upload upload--reading" role="status">
        <p className="upload__title">
          <span className="spinner" aria-hidden="true" /> Reading your resume…
        </p>
        <p className="upload__hint">{readingFile}. Pulling out your skills and experience. This takes a few seconds.</p>
        <div className="upload__progress" aria-hidden="true">
          <span />
        </div>
      </div>
    )
  }

  return (
    <>
      <div
        className={`upload${dragging ? ' upload--dragging' : ''}`}
        onDragOver={(e) => {
          e.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
      >
        <svg className="upload__icon" viewBox="0 0 40 48" aria-hidden="true">
          <path d="M4 2h22l10 10v32a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z" fill="none" stroke="currentColor" strokeWidth="2" />
          <path d="M26 2v10h10" fill="none" stroke="currentColor" strokeWidth="2" />
          <rect x="8" y="20" width="22" height="5" rx="1" className="upload__icon-mark" />
          <path d="M8 31h22M8 37h14" stroke="currentColor" strokeWidth="2" />
        </svg>
        <p className="upload__title">{dragging ? 'Release to upload' : 'Drop your resume here'}</p>
        <p className="upload__hint">PDF, DOCX or TXT, up to 4 MB. Or choose a file:</p>
        <button className="btn btn--primary" type="button" onClick={() => inputRef.current?.click()}>
          Choose file
        </button>
        <input
          ref={inputRef}
          className="visually-hidden"
          type="file"
          accept={ACCEPT}
          tabIndex={-1}
          aria-label="Resume file"
          onChange={(e) => {
            pick(e.target.files?.[0])
            e.target.value = '' // allow choosing the same file again
          }}
        />
      </div>
      <p className="upload__privacy">Your resume is only used to create this report and is not stored on the server.</p>
      {localError && <ErrorNote problem={{ message: localError, hint: 'Upload a PDF, DOCX or TXT resume under 4 MB.' }} title="That file won't work" />}
    </>
  )
}
