// Standard ARIA activation keys for a custom `role="button"`/`role="switch"`/`role="radio"`
// element (a plain `<div>`/`<span>`, not a native `<button>`) — both Enter and Space are
// expected to activate it, matching how a real `<button>` behaves natively.
export function isActivationKey(e: KeyboardEvent): boolean {
  return e.key === "Enter" || e.key === " ";
}
