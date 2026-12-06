// Bring a section into view and move keyboard focus to its heading.
// Smooth scroll, or a jump when the user prefers reduced motion.
// The sticky masthead is handled in CSS with scroll-margin-top (.scroll-target).

export function scrollToSection(el: HTMLElement | null) {
  if (!el) return
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' })
  // The heading to focus is marked with data-focus (and tabIndex={-1})
  const target = el.querySelector<HTMLElement>('[data-focus]') ?? el
  target.focus({ preventScroll: true })
}
