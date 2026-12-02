// Keep each native disclosure and form together so switching records preserves drafts.
const narrow = matchMedia("(max-width: 900px)");
let serial = 0;

class RecordBrowser extends HTMLElement {
  connectedCallback() {
    this.setAttribute("role", "group");
    this.group = "records-" + ++serial;
    this.onMedia = () => this.refresh();
    this.addEventListener("click", this);
    this.addEventListener("toggle", this, true);
    narrow.addEventListener("change", this.onMedia);
    this.onHistory = event => {
      if (!narrow.matches || !this.getClientRects().length) return;
      const record = event.state?.farmRecord;
      if (record?.scope === this.getAttribute("aria-label")) {
        const row = this.rows.find(r => this.key(r) === record.key);
        if (row) this.select(row, true);
      } else if (this.drilled) this.showList();
    };
    window.addEventListener("popstate", this.onHistory);
    if (this.hasAttribute("data-filter")) this.filter(document.getElementById(this.dataset.filter).value);
    else this.refresh();
    const saved = history.state?.farmRecord;
    if (this.classList.contains("farm-records") && saved?.scope === this.getAttribute("aria-label")) {
      const row = this.rows.find(row => this.key(row) === saved.key);
      if (row) this.select(row, false);
    }
  }
  disconnectedCallback() {
    this.removeEventListener("click", this);
    this.removeEventListener("toggle", this, true);
    window.removeEventListener("popstate", this.onHistory);
    narrow.removeEventListener("change", this.onMedia);
  }
  get rows() {
    return [...this.children].filter(el => el.tagName === "DETAILS" && !el.hidden);
  }
  key(row) {
    return row.dataset.foldKey || row.querySelector("summary").textContent.trim();
  }
  select(row, focus) {
    row.open = true;
    this.classList.add("has-selection");
    if (focus) {
      this.drilled = row;
      const heading = row.querySelector(".record-heading :is(h2,h3)");
      heading.focus({ preventScroll: true });
      heading.parentElement.scrollIntoView({ block: "start" });
    }
  }
  showList() {
    const row = this.rows.find(row => row.open);
    this.drilled = null;
    if (!row) return;
    row.open = false;
    this.classList.remove("has-selection");
    const summary = row.querySelector("summary");
    summary.focus({ preventScroll: true });
    window.scrollTo(0, this.listY ?? window.scrollY);
    summary.scrollIntoView({ block: "nearest" });
  }
  filter(query) {
    const normalize = value => value.trim().toLocaleLowerCase().replace(/\s+/g, "");
    const term = normalize(query);
    for (const row of this.querySelectorAll(":scope > [data-goods]"))
      row.hidden = !normalize(row.dataset.goods).includes(term);
    this.refresh();
    const count = this.rows.length;
    document.getElementById(this.dataset.count).textContent = count ? "상품 " + count + "개" : "검색 결과가 없습니다.";
  }
  refresh() {
    for (const hidden of this.querySelectorAll(":scope > details[hidden][open]")) hidden.open = false;
    const rows = this.rows;
    this.classList.toggle("record-layout", rows.length > 0);
    this.style.setProperty("--record-count", Math.max(1, rows.length));
    rows.forEach((row, index) => {
      row.name = this.group;
      row.style.setProperty("--record-index", index + 1);
      const panel = row.querySelector(":scope > .fold");
      if (!panel || panel.querySelector(":scope > .record-heading")) return;
      const header = document.createElement("div");
      header.className = "record-heading";
      const back = document.createElement("button");
      back.type = "button";
      back.className = "btn record-back";
      back.textContent = "목록으로";
      const title = document.createElement("h3");
      title.tabIndex = -1;
      title.textContent = row.dataset.recordTitle || row.querySelector("summary b")?.textContent || row.querySelector("summary").textContent.trim() + " 상세";
      header.append(back, title);
      panel.prepend(header);
    });
    const active = rows.find(row => row.open);
    if (!active && rows.length && !narrow.matches) rows[0].open = true;
    this.classList.toggle("has-selection", rows.some(row => row.open));
  }
  handleEvent(event) {
    if (event.target.closest("record-browser") !== this) return;
    if (event.type === "toggle") {
      if (event.target.parentElement === this) {
        const selected = this.rows.find(row => row.open);
        this.classList.toggle("has-selection", Boolean(selected));
        if (narrow.matches) this.drilled = selected;
      }
      return;
    }
    const back = event.target.closest(".record-back");
    if (back) {
      const active = history.state?.farmRecord;
      const row = back.closest("details");
      this.showList();
      if (active?.scope === this.getAttribute("aria-label") && active.key === this.key(row)) history.back();
      return;
    }
    const summary = event.target.closest("summary");
    const row = summary?.parentElement;
    if (!row || row.parentElement !== this) return;
    event.preventDefault();
    this.listY = window.scrollY;
    if (narrow.matches) {
      const farmRecord = { scope: this.getAttribute("aria-label"), key: this.key(row) };
      history.pushState({ ...history.state, farmRecord }, "");
    }
    if (!narrow.matches && this.classList.contains("farm-records")) {
      history.replaceState({ ...history.state, farmRecord: { scope: this.getAttribute("aria-label"), key: this.key(row) } }, "");
    }
    this.select(row, narrow.matches);
  }
}
customElements.define("record-browser", RecordBrowser);
