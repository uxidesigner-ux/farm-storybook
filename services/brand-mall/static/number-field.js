import { icon } from "./icons.js";

// Preserve native number input validation, keyboard steps and form submission.
let serial = 0;
export function numberField(label, name, value, attributes, escape) {
  const id = "amount-" + ++serial;
  const button = (direction, title, glyph) =>
    `<button type="button" data-step="${direction}" aria-label="${title}" aria-describedby="${id}-label">${icon(glyph, 16)}</button>`;
  return `<div class="number-field"><label id="${id}-label" for="${id}">${escape(label)}</label>
    <number-stepper><input id="${id}" name="${escape(name)}" type="number" value="${escape(value)}" ${attributes}>
    ${button(-1, "값 줄이기", "minus")}${button(1, "값 늘리기", "plus")}</number-stepper></div>`;
}

class NumberStepper extends HTMLElement {
  connectedCallback() {
    this.field = this.querySelector("input");
    this.buttons = [...this.querySelectorAll("button")];
    this.addEventListener("click", this);
    this.addEventListener("input", this);
    this.observer = new MutationObserver(() => this.sync());
    this.observer.observe(this.field, { attributes: true, attributeFilter: ["min", "max", "disabled", "readonly", "value"] });
    this.limitSource = this.field.dataset.limitField && this.field.form?.elements.namedItem(this.field.dataset.limitField);
    if (this.limitSource) {
      this.initialMax = this.field.max;
      this.updateLimit = () => {
        const limit = this.limitSource instanceof HTMLSelectElement
          ? this.limitSource.selectedOptions[0]?.dataset.limit || ""
          : this.limitSource.value;
        // An unselected candidate has no published per-SKU limit.
        this.field.max = limit === "" ? this.initialMax : limit;
        this.sync();
      };
      this.limitSource.addEventListener("input", this.updateLimit);
      this.limitSource.addEventListener("change", this.updateLimit);
      this.updateLimit();
    }
    this.sync();
  }
  disconnectedCallback() {
    this.removeEventListener("click", this);
    this.removeEventListener("input", this);
    this.observer.disconnect();
    if (this.limitSource) this.limitSource.removeEventListener("input", this.updateLimit);
    if (this.limitSource) this.limitSource.removeEventListener("change", this.updateLimit);
  }
  handleEvent(event) {
    if (event.type === "input") return this.sync();
    const button = event.target.closest("button[data-step]");
    if (!button || button.getAttribute("aria-disabled") === "true") return;
    if (button.dataset.step === "1") this.field.stepUp();
    else this.field.stepDown();
    this.field.dispatchEvent(new Event("input", { bubbles: true }));
    this.field.dispatchEvent(new Event("change", { bubbles: true }));
  }
  sync() {
    const f = this.field;
    for (const button of this.buttons) {
      const atLimit = button.dataset.step === "1" ? f.max !== "" && f.valueAsNumber >= Number(f.max)
        : f.min !== "" && f.valueAsNumber <= Number(f.min);
      button.setAttribute("aria-disabled", String(f.readOnly || f.disabled || atLimit));
    }
  }
}
customElements.define("number-stepper", NumberStepper);
