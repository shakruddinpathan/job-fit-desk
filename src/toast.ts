// Tiny toast bus: call toast('Copied') from anywhere; <Toaster/> in App shows it.
export function toast(message: string) {
  window.dispatchEvent(new CustomEvent('app:toast', { detail: message }))
}
