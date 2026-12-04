import { numberField } from "./number-field.js";
import { icon } from "./icons.js";
export const $ = (s) => document.querySelector(s);
export const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
export const money = (n) => Number(n).toLocaleString("ko-KR") + "원";
export const date = (v) =>
  v
    ? new Intl.DateTimeFormat("ko-KR", {
        month: "long",
        day: "numeric",
        weekday: "short",
        timeZone: "Asia/Seoul",
      }).format(new Date(v.length === 10 ? v + "T12:00:00+09:00" : v))
    : "미정";
export const storeSlug = location.pathname.match(
  /^\/stores\/(gounbat|onari|hecale|ersa)(?:\/|$)/,
)?.[1];
export const storageKey = (key) => (storeSlug ? key + ":" + storeSlug : key);
export async function api(path, data = {}) {
  let res;
  try {
    res = await fetch("/api/" + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        storeSlug ? { ...data, storefront: storeSlug } : data,
      ),
    });
  } catch {
    throw Error("연결이 끊겼습니다. 연결 후 다시 시도해 주세요.");
  }
  const out = await res.json();
  if (!res.ok) {
    const error = new Error(out.error || "요청을 다시 시도해 주세요.");
    error.code = out.code;
    throw error;
  }
  return out;
}
export function track(event, sku = "") {
  api("event", { event, sku }).catch(() => {});
}
export const db = {
  catalog: null,
  cart: JSON.parse(localStorage.getItem(storageKey("harvest-cart")) || "{}"),
  slide: 0,
  qty: 1,
  filter: "전체",
  adminTab: "오늘 처리할 일",
  attempt: "",
  quote: null,
};
export const saveCart = () =>
  localStorage.setItem(storageKey("harvest-cart"), JSON.stringify(db.cart));
export { icon } from "./icons.js";
export const link = (url, label, cls = "btn") =>
  '<a href="#' + esc(url) + '" class="' + cls + '">' + label + "</a>";
export const input = (label, name, type = "text", value = "", extra = "") =>
  type === "number" ? numberField(label, name, value, extra, esc) : "<label>" +
  label +
  '<input name="' +
  name +
  '" type="' +
  type +
  '" value="' +
  esc(value) +
  '" ' +
  extra +
  "></label>";
export const select = (label, name, entries, selected = "") =>
  "<label>" +
  label +
  '<select name="' +
  name +
  '">' +
  entries
    .map((v) => {
      const a = Array.isArray(v) ? v : [v, v];
      return (
        '<option value="' +
        esc(a[0]) +
        '" ' +
        (Number.isInteger(a[2]) ? 'data-limit="' + a[2] + '" ' : "") +
        (a[0] === selected ? "selected" : "") +
        ">" +
        esc(a[1]) +
        "</option>"
      );
    })
    .join("") +
  "</select></label>";
export const statusbox = (text = "") =>
  '<p class="feedback" role="alert">' + esc(text) + "</p>";
export const submit = (label) =>
  '<button type="submit" class="btn primary">' +
  label +
  "</button>" +
  statusbox();
export const pair = (k, v) =>
  '<div class="pair"><dt>' + esc(k) + "</dt><dd>" + v + "</dd></div>";
export const fold = (title, html, open = false, key = "") =>
  "<details " +
  (key ? 'data-fold-key="' + esc(key) + '" ' : "") +
  (open ? "open" : "") +
  "><summary>" +
  esc(title) +
  '</summary><div class="fold">' +
  html +
  "</div></details>";
export const crumb = (title, back = "home", label = "상점") =>
  '<div class="crumb">' +
  link(back, label, "plain") +
  " <span>/</span> " +
  esc(title) +
  "</div>";
export const wrap = (title, body, back = "home", label = "상점") =>
  '<section class="wrap narrow">' +
  crumb(title, back, label) +
  "<h1>" +
  esc(title) +
  "</h1>" +
  body +
  "</section>";
export const photo = (name, alt = "", big = false, priority = false) => {
  if (name.startsWith("mix:")) {
    const crops = name
      .slice(4)
      .split(",")
      .filter((id) => Object.values(db.catalog.components).includes(id));
    return `<div class="compositephoto" role="img" aria-label="${esc(alt || "구성 원물")}">${crops.map((id) => photo(id, "", big, priority)).join("")}</div>`;
  }
  if (name === "duo")
    return (
      '<div class="duophoto">' +
      photo("bowl", "밀감") +
      photo("orange", "오렌지") +
      "</div>"
    );
  const story = name.startsWith("story-");
  const widths = story ? [400, 800, 1200] : name.startsWith("pack-")
    ? [320, 620]
    : name.startsWith("campaign-")
      ? [480, 960, 1440]
      : /-(cover|parcel|table|unboxing)$/.test(name)
        ? [480, 960, 1440]
        : [
              "tomato",
              "rocket",
              "butterhead",
              "tablebox",
              "tomato-vine",
              "tomato-platter",
              "rocket-pizza",
              "butterhead-bowl",
              "tomato-plate",
              "leaf-field",
              "salad-serving",
            ].includes(name)
          ? [400, 820, 1280]
          : ["orchard", "grove"].includes(name)
            ? [480, 960, 1680]
            : [400, 820];
  const revision = /(^|-)ersa-/.test(name) ? "?series=white" : name.startsWith("pack-") ? "?series=2" : "";
  const url = (width) => "/assets/" + name + "-" + width + ".webp" + revision;
  let sizes =
    name.endsWith("-unboxing")
      ? "(max-width: 700px) 100vw, (max-width: 1392px) 50vw, 696px"
      : big
        ? "(max-width: 700px) 100vw, 70vw"
        : "(max-width: 700px) 48vw, 28vw";
  if (story) {
    const desktop = name.endsWith("-dish") ? "480px" : "min(96vw, 1010px)";
    sizes = big ? "(max-width: 700px) 100vw, " + desktop : "96px";
  }
  // Reserve editorial image space before lazy images load.
  const landscape = name.endsWith("-raw") || name === "story-hecale-tablescape" || name === "story-hecale-prep";
  const dimensions = story
    ? ` width="1200" height="${landscape ? 800 : 1200}"`
    : name.startsWith("pack-") ? ' width="620" height="620"' : "";
  return (
    `<img class="ph ph-${esc(name)}"${dimensions} alt="${esc(alt)}" src="${url(widths[0])}" srcset="${widths.map((w) => url(w) + " " + w + "w").join(",")}" sizes="${sizes}" ` +
    (priority ? 'fetchpriority="high"' : 'loading="lazy"') +
    ">"
  );
};
// Each signature pack represents one fixed assortment. Draw changed boxes from their current component packs.
export const featuredSku = {
  gounbat: "butterhead",
  onari: "tomato",
  hecale: "tablebox",
  ersa: "rocket",
};
export function customPack(p) {
  if (p.id !== "tablebox" || !p.contents?.length) return false;
  const hasSinglePack = (id, grams) =>
    p.contents.some(
      (row) => row.id === id && row.count === 1 && row.grams === grams,
    );
  return (
    p.contents.length !== 2 ||
    !hasSinglePack("tomato", 1500) ||
    !hasSinglePack("rocket", 50)
  );
}
// A changed assortment gets its current ingredient portraits, never a fixed recipe image.
export function storyPhoto(p, role, alt, big = true, priority = false) {
  const image = (id, kind, description) =>
    photo("story-" + db.catalog.config.theme + "-" + id + "-" + kind, description, big, priority);
  if (p.id === "tablebox" && !p.contents?.length) return photo(p.photo, alt, big, priority);
  if (customPack(p) || p.photo.startsWith("mix:")) {
    const parts = p.contents.map((row) =>
      `<div>${image(row.id, "raw", "")}<small>${esc(row.name)} · ${esc(row.weight)} × ${row.count}팩</small></div>`
    );
    return `<div class="compositephoto story-components" role="img" aria-label="${esc(p.composition)}">${parts.join("")}</div>`;
  }
  return image(p.id, role, alt);
}
export function productPhoto(
  p,
  {
    brand = db.catalog.config.theme,
    big = false,
    priority = false,
    campaign = false,
    decorative = false,
  } = {},
) {
  const title = decorative
    ? ""
    : db.catalog.themes[brand][0] +
      " · " +
      p.name +
      " · " +
      p.composition +
      " 포장";
  const pack = (id, alt) =>
    photo("pack-" + brand + "-" + id, alt, big, priority);
  if (
    p.id !== "tablebox" &&
    !Object.values(db.catalog.components).includes(p.id)
  )
    return photo(p.photo, p.name, big, priority);
  if (p.id === "tablebox" && !p.contents?.length)
    return photo(p.photo, p.name + " 구성 원물", big, priority);
  if (customPack(p)) {
    return `<div class="live-packs" ${decorative ? 'aria-hidden="true"' : 'role="img" aria-label="' + esc(title) + '"'}>${p.contents.map((row) => `<div>${pack(row.id, "")}<small>${esc(row.name || sku(row.id)?.name || "")}${row.weight ? " · " + esc(row.weight) : ""} × ${row.count}</small></div>`).join("")}</div>`;
  }
  if (p.photo.startsWith("mix:")) return photo(p.photo, title, big, priority);
  return campaign && featuredSku[brand] === p.id
    ? photo("campaign-" + brand + "-" + p.id, title, big, priority)
    : pack(p.id, title);
}
const orderStages = {
  결제완료: "결제 완료",
  발주전달: "농가에 발주 전달",
  농가수신: "농가 수신 완료",
  포장: "포장 중",
  출고: "출고 완료",
  배송완료: "배송 완료",
  취소요청: "취소 요청 접수",
  반품요청: "반품 요청 접수",
  환불완료: "환불 완료",
  재발송: "재발송 출고",
};
export const stageText = (status) => orderStages[status] || status;
export const customerStage = (o) =>
  o.proposal?.state === "pending"
    ? "대체 구성 선택 대기 · 발주 보류"
    : stageText(o.status);
export function shipmentStage(o) {
  if (["반품요청", "환불완료"].includes(o.status) && o.shipped)
    return o.delivered ? "배송 완료" : "출고 완료";
  return customerStage(o);
}
export function waybill(tracking) {
  return tracking
    ? `<div class="waybill"><span>송장번호</span><b>${esc(tracking)}</b></div>`
    : "";
}
export function purchaseHeading(title, lines, brand = db.catalog.config.theme) {
  const quantities = new Map();
  for (const item of lines) {
    const unit = saleUnit(item.id);
    quantities.set(unit, (quantities.get(unit) || 0) + item.qty);
  }
  const total = ["팩", "상자"]
    .filter((u) => quantities.has(u))
    .map((u) => quantities.get(u) + u)
    .join(" + ");
  return `<div class="purchase-heading"><h2>${esc(title)}</h2><span>${esc(db.catalog.themes[brand]?.[0] || "")} · ${lines.length}종 · 주문 수량 ${total}</span></div>`;
}
export const saleUnit = (id) =>
  Object.values(db.catalog.components).includes(id) ? "팩" : "상자";
export function purchaseAllowance(p) {
  const inCart = db.cart[p.id] || 0;
  let maximum = Math.min(p.stock, p.limit);
  let reason = p.stock ? "이 상품의 예약 가능 수량을 모두 담았습니다." : p.stockNotice || "이번 예약이 마감되었습니다.";
  const stock = db.catalog.componentStock;
  if (stock) {
    for (const part of p.contents || []) {
      if (!Number.isFinite(stock[part.id])) continue;
      let remaining = stock[part.id];
      for (const [id, count] of Object.entries(db.cart)) {
        if (id === p.id) continue;
        const shared = sku(id)?.contents?.find(row => row.id === part.id);
        if (shared) remaining -= shared.count * count;
      }
      const capacity = Math.max(0, Math.floor(remaining / part.count));
      if (capacity < maximum) {
        maximum = capacity;
        reason = (part.name || sku(part.id)?.name || "구성품") + "의 예약 수량을 다른 상품과 함께 모두 담았습니다.";
      }
    }
  }
  return { maximum, limit: Math.max(0, maximum - inCart), reason: inCart >= maximum ? reason : "" };
}
export function packDescription(p) {
  const unit = saleUnit(p.id);
  const parts = p.contents || [];
  return p.id === "tablebox" &&
    parts.length &&
    parts.every((row) => row.name && row.weight)
    ? '<span class="line-basis">1상자 구성</span>' +
        parts
          .map(
            (row) =>
              `<span class="line-part">${esc(row.name)} ${esc(row.weight)} × ${row.count}팩</span>`,
          )
          .join("")
    : esc(
        p.id === "tablebox" && p.composition
          ? "한 상자에 " + p.composition
          : "한 " + unit + " " + p.weight,
      );
}
export function purchaseLine(
  p,
  {
    brand = db.catalog.config.theme,
    editable = false,
    variant = "",
    returned = 0,
  } = {},
) {
  const unit = saleUnit(p.id);
  const composition = packDescription(p);
  const { maximum: max, reason } = editable ? purchaseAllowance(sku(p.id)) : {};
  const title = editable
    ? link("item/" + p.id, esc(p.name), "plain")
    : esc(p.name);
  const amount = money(p.price * p.qty);
  const controls = editable
    ? `<div class="line-controls">${qty(p.qty, max, p.id)}<span>${unit}</span></div>`
    : `<span class="line-quantity">주문 수량 ${p.qty}${unit}</span>`;
  const adjust = editable && p.qty > max
    ? max ? "예약 가능한 수량에 맞춰 " + max + unit + " 이하로 줄여 주세요." : p.stock ? "같은 원물을 사용하는 상품 중 남길 상품을 선택해 주세요." : "계속 주문하려면 이 상품을 삭제해 주세요."
    : "";
  return `<div class="purchase-line ${variant}" data-purchase-sku="${esc(p.id)}"><div class="thumb">${productPhoto(p, { brand, decorative: true })}</div><div class="line-info"><strong>${title}</strong><span class="line-composition">${composition}</span>${controls}${returned > 0 ? `<span class="line-quantity">환불 수량 ${returned}${unit} · 남은 수량 ${Math.max(0, p.qty - returned)}${unit}</span>` : ""}${editable && p.qty >= max && reason ? `<p class="line-limit">${esc(reason)}</p>` : ""}${adjust ? '<p class="warn">' + esc(adjust) + "</p>" : ""}</div><div class="line-end">${editable ? `<button type="button" data-remove="${esc(p.id)}" aria-label="${esc(p.name)} 삭제">${icon("close", 16)}</button>` : ""}<b>${amount}</b></div></div>`;
}
export function clearToast() {
  clearTimeout(toast.timer);
  const el = $("#toast");
  el.classList.remove("show");
  el.textContent = "";
}
export function toast(msg, context = "") {
  const el = $("#toast");
  el.dataset.context = context;
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove("show"), 3300);
}
export const sku = (id) => db.catalog.items.find((p) => p.id === id);
export const theme = () => db.catalog.themes[db.catalog.config.theme];
export const brand = () =>
  '<img class="wordmark wordmark-' +
  db.catalog.config.theme +
  '" src="/assets/' +
  db.catalog.config.theme +
  '.png" alt="' +
  esc(theme()[0]) +
  '">';
export const qty = (n, max, id = "") =>
  '<div class="qty" aria-label="수량"><button data-qty="-1" data-id="' +
  id +
  '" aria-label="수량 줄이기" ' +
  (n <= 1 ? "disabled" : "") +
  ">" +
  icon("minus", 16) +
  "</button><output>" +
  n +
  '</output><button data-qty="1" data-id="' +
  id +
  '" aria-label="수량 늘리기" ' +
  (n >= max ? "disabled" : "") +
  ">" +
  icon("plus", 16) +
  "</button></div>";
