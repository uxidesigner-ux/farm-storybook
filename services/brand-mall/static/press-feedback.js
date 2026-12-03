// Touch browsers may defer :active until release. Mirror contact for paint only;
// native click, keyboard activation and scrolling still own the action.
let contact = null;

function clearContact(event) {
  if (!contact || (event?.pointerId != null && event.pointerId !== contact.id)) return;
  contact.control.removeAttribute("data-touch-pressed");
  contact = null;
}

document.addEventListener("pointerdown", event => {
  if (!event.isPrimary || event.button !== 0 || !["touch", "pen"].includes(event.pointerType)) return;
  clearContact();
  let control = event.target.closest("a[href], button, summary, label, input, select, textarea");
  if (!control || control.closest(':disabled, [aria-disabled="true"], [inert]')) return;
  if (control.matches('input[type="radio"], input[type="checkbox"]')) control = control.closest("label") || control;
  if (control instanceof HTMLLabelElement && (!control.control || control.control.matches(":disabled"))) return;
  contact = { control, id: event.pointerId, x: event.clientX, y: event.clientY };
  control.setAttribute("data-touch-pressed", "");
}, { passive: true });

document.addEventListener("pointermove", event => {
  if (contact?.id === event.pointerId && Math.hypot(event.clientX - contact.x, event.clientY - contact.y) > 8)
    clearContact(event);
}, { passive: true });
for (const type of ["pointerup", "pointercancel", "lostpointercapture"])
  document.addEventListener(type, clearContact, true);
window.addEventListener("blur", clearContact);
window.addEventListener("pagehide", clearContact);
document.addEventListener("visibilitychange", () => { if (document.hidden) clearContact(); });
