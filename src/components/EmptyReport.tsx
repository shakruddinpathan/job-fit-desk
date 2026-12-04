// What the report area shows before the first analysis: a short preview of
// what you will get, so the page explains itself.
import './EmptyReport.css'

export default function EmptyReport() {
  return (
    <div className="empty">
      <p className="empty__title">Your report will appear here</p>
      <p className="empty__text">
        Every skill the job asks for gets a row. If your resume backs it up, the agent marks the exact line, like this:
      </p>
      <div className="empty__sample" aria-hidden="true">
        <span className="empty__skill">TypeScript</span>
        <span className="empty__bar" />
        <span className="empty__line">
          <span className="hl">“Migrated the checkout app to TypeScript, cutting runtime errors by 40%”</span>
        </span>
      </div>
      <p className="empty__text">You also get a verdict, a fit score, gaps with how to fix them, and interview prep.</p>
    </div>
  )
}
