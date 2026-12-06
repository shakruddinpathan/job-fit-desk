// Light / dark / system switch for the header. Saved in localStorage; default = system.
import { useEffect, useState, type ReactNode } from 'react'
import { loadTheme, saveTheme, type Theme } from '../storage'
import './ThemeToggle.css'

const OPTIONS: { value: Theme; label: string; icon: ReactNode }[] = [
  {
    value: 'light',
    label: 'Light theme',
    icon: (
      <>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
      </>
    ),
  },
  { value: 'dark', label: 'Dark theme', icon: <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z" /> },
  {
    value: 'system',
    label: 'Match system',
    icon: (
      <>
        <rect x="3" y="4" width="18" height="12" rx="2" />
        <path d="M8 20h8M12 16v4" />
      </>
    ),
  },
]

const systemDark = () => window.matchMedia('(prefers-color-scheme: dark)')

/** Put the resolved theme on <html data-theme>, with a short colour cross-fade */
function apply(theme: Theme, animate: boolean) {
  const root = document.documentElement
  const resolved = theme === 'system' ? (systemDark().matches ? 'dark' : 'light') : theme
  if (animate) {
    root.classList.add('theme-anim')
    window.setTimeout(() => root.classList.remove('theme-anim'), 400)
  }
  root.dataset.theme = resolved
}

export default function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(loadTheme)

  useEffect(() => {
    apply(theme, false)
    if (theme !== 'system') return
    // Follow the OS while on "system"
    const mq = systemDark()
    const onChange = () => apply('system', true)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [theme])

  function choose(t: Theme) {
    saveTheme(t)
    apply(t, true)
    setTheme(t)
  }

  return (
    <div className="theme" role="radiogroup" aria-label="Colour theme">
      {OPTIONS.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={theme === o.value}
          aria-label={o.label}
          title={o.label}
          className="theme__btn"
          onClick={() => choose(o.value)}
        >
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            {o.icon}
          </svg>
        </button>
      ))}
    </div>
  )
}
