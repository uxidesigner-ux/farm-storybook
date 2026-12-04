import { originSummary } from "./provenance.js";
import { hecaleTableNotes } from "./hecale-notes.js";
import {
  $,
  db,
  esc,
  money,
  date,
  icon,
  link,
  input,
  select,
  submit,
  pair,
  fold,
  crumb,
  wrap,
  photo,
  productPhoto,
  storyPhoto,
  saleUnit,
  packDescription,
  purchaseLine,
  purchaseHeading,
  shipmentStage,
  waybill,
  purchaseAllowance,
  customPack,
  sku,
  brand,
  theme,
  qty,
  statusbox,
  storageKey,
} from "./shared.js";
import { shelfLine } from "./seasonal-copy.js";
import { whyBrand, productAnswers } from "./item-community.js";
import { experience, signatureHero, brandGuide, recorded } from "./brands.js";
export { storeDirectory } from "./brands.js";
export function shell(page) {
  const c = db.catalog.config,
    t = theme();
  document.documentElement.style.setProperty("--ink", t[2]);
  document.documentElement.style.setProperty("--paper", t[3]);
  document.documentElement.dataset.brand = c.theme;
  if (page === "stores") {
    $("#shell").innerHTML =
      '<header><div class="wide mast"><strong>창립 수확 예약</strong><small>제철 채소</small></div></header>';
    $("#foot").innerHTML =
      '<div class="wide footinner"><p>주문 내역은 주문한 브랜드 상점에서 확인하세요.</p><a class="plain" href="/admin">운영 센터</a></div>';
    return;
  }
  if (page === "admin" && db.catalog.role === "operator") {
    $("#shell").innerHTML = "";
    $("#foot").innerHTML = "";
    return;
  }
  if (page === "farm" || page === "farm-note") {
    const signedIn = ["operator", "farm"].includes(db.catalog.role);
    $("#shell").innerHTML = `<header class="farm-top"><div><strong>${icon("box", 23)}농가 출고</strong><nav aria-label="농가 계정"><a href="/stores/">브랜드 상점 전체</a>${signedIn ? '<button class="btn" data-logout>로그아웃</button>' : ""}</nav></div></header>`;
    $("#foot").innerHTML = "";
    return;
  }
  if (page === "admin") {
    const label = "통합 운영";
    $("#shell").innerHTML =
      `<header><div class="wide opsmast"><strong>창립 수확 예약 <span> / ${label}</span></strong><a class="plain" href="/stores/">브랜드 상점 전체</a></div></header>`;
    $("#foot").innerHTML =
      '<div class="wide footinner"><p>네 브랜드 공동 운영 · 로컬 모의 주문</p></div>';
    return;
  }
  const count = Object.values(db.cart).reduce((a, b) => a + b, 0);
  const nav = (dest, title, on) =>
    '<a class="' +
    (on ? "current" : "") +
    '" href="#' +
    dest +
    '" ' +
    (on ? 'aria-current="page"' : "") +
    ">" +
    title +
    "</a>";
  $("#shell").innerHTML =
    '<div class="ribbon"><div class="wide"><span>창립 수확 예약 <i></i> 스마트팜 채소</span>' +
    link("alert", "출시 알림 신청 " + icon("next", 12), "") +
    '</div></div><header><div class="wide mast">' +
    link("home", brand(), "logo") +
    '<nav aria-label="주요 메뉴">' +
    nav("shop", "제철 상점", ["home", "shop", "item"].includes(page)) +
    nav("notes", experience().notes, page === "notes") +
    nav("help", "이용 안내", page === "help") +
    '</nav><div class="tools">' +
    '<a class="tool" href="#orders" aria-label="주문 조회">' +
    icon("person") +
    "<span>주문 조회</span></a>" +
    '<a class="tool basket" href="#cart" aria-label="장바구니 ' +
    count +
    '개">' +
    icon("cart") +
    "<span>장바구니</span><em>" +
    count +
    "</em></a></div></div></header>";
  $("#foot").innerHTML =
    '<div class="wide footinner"><div>' +
    brand() +
    "<p>" +
    esc(t[4]) +
    "</p></div><div>" +
    link("help", "배송·반품 안내", "plain") +
    link("orders", "주문 조회", "plain") +
    link("policy/terms","구매 약관·판매자 정보","plain") + link("policy/privacy","개인정보 처리방침","plain") + link("favorites","찜한 상품","plain") +
    link("admin", "운영자", "plain") +
    '<a class="plain" href="/stores/">브랜드 상점 전체</a>' +
    '<a class="plain" href="/assets/produce-credits.txt">사진 출처</a>' +
    "</div></div>";
}
export function heroSlides() {
  const store = experience();
  const order = db.catalog.config.theme === "gounbat"
    ? ["butterhead", "rocket", "tomato", "tablebox"]
    : store.order;
  return order.filter(id => sku(id)).map(id => {
    if (id === store.lead) return { id, title: store.title, copy: store.intro };
    const [title, copy] = store.campaigns[id];
    return { id, title, copy };
  });
}
export function hero() {
  const slides = heroSlides();
  if (!slides.length) return "";
  const index = db.slide % slides.length;
  const count = n => String(n).padStart(2, "0");
  const pager = slides.length > 1 ? `<nav class="campaign-controls" aria-label="배너 탐색"><button type="button" aria-label="이전 배너" data-slide="-1">${icon("prev", 14)}</button><span aria-hidden="true"><strong>${count(index + 1)}</strong> / ${count(slides.length)}</span><button type="button" aria-label="다음 배너" data-slide="1">${icon("next", 14)}</button></nav>` : "";
  return signatureHero(slides[index], pager);
}
function per100(p) {
  const unit = p.weight.match(/^([\d.]+)\s*(kg|g)$/i);
  if (!unit) return "";
  const grams = Number(unit[1]) * (unit[2].toLowerCase() === "kg" ? 1000 : 1);
  return grams ? "100 g당 " + money(Math.round((p.price * 100) / grams)) : "";
}
function cartAction(p) {
  const { limit, reason } = purchaseAllowance(p);
  const label = limit ? p.name + " 1" + saleUnit(p.id) + " 담기" : p.name + " · " + reason;
  const count = db.cart[p.id] || 0;
  const availability = reason || (p.stock === 1 ? "현재 예약 가능 1" + saleUnit(p.id) : "");
  return { label: count ? label + " · 장바구니에 " + count + saleUnit(p.id) : label, reason: availability, count, disabled: !limit };
}
export function updateCardAvailability() {
  for (const button of document.querySelectorAll(".quick-cart")) {
    const { label, reason, count, disabled } = cartAction(sku(button.dataset.add));
    if (disabled && document.activeElement === button) button.closest("article").querySelector("h3 a")?.focus({ preventScroll: true });
    button.disabled = disabled;
    button.setAttribute("aria-label", label);
    button.title = label;
    const badge = button.querySelector(".in-cart-count");
    badge.textContent = count || "";
    badge.hidden = !count;
    const message = button.closest("article").querySelector(".card-availability");
    message.textContent = reason;
    message.hidden = !reason;
  }
}
function card(p, popular = false) {
  const target = "#item/" + p.id;
  const brand = db.catalog.config.theme;
  const description = brand === "onari" && p.id === "tomato" ? "간식으로 " + p.portion : shelfLine(p, brand);
  const leaf = brand === "ersa" && ["rocket","butterhead","romaine","spinach","kale","pakchoi","basil"].includes(p.id);
  const { label, reason, count, disabled } = cartAction(p);
  return `<article class="${popular ? "product popular-product" : "product"}">
    <a class="${popular ? "popular-link" : "cardlink"}" href="${target}" aria-label="${esc(p.name)} 상품 보기"><div class="cardphoto${leaf ? " with-leaf" : ""}">${productPhoto(p, { decorative: true })}${leaf ? `<span class="leaf-crop" aria-hidden="true">${storyPhoto(p, "raw", "", false)}</span>` : ""}</div></a>
    <div class="cardtext"><div class="card-heading"><h3><a href="${target}">${esc(p.name)}</a></h3><button type="button" class="quick-cart ${popular ? "popular-add" : "tileadd"}" data-add="${p.id}" title="${esc(label)}" aria-label="${esc(label)}" ${disabled ? "disabled" : ""}>${icon("cart", 19)}<span class="in-cart-count" aria-hidden="true" ${count ? "" : "hidden"}>${count || ""}</span></button></div>
    <div class="cardprice"><b>${money(p.price)}</b><span>${esc(p.weight)}</span></div>
    <div class="card-description">${p.id === "tablebox" && description === p.composition ? "" : `<p class="cardmeta">${esc(description)}</p>`}${p.id === "tablebox" ? `<small class="card-parts">${esc(p.composition)}</small>` : ""}<small class="card-availability" ${reason ? "" : "hidden"}>${esc(reason)}</small></div></div></article>`;
}
const cards = (items, popular = false) =>
  '<div class="grid-products">' + items.map(p => card(p, popular)).join("") + "</div>";
function homeSelection() {
  const history = db.catalog.popularByBrand?.[db.catalog.config.theme] || [];
  const ranked = history.map(sku).filter(p => p?.stock);
  const rankedIds = new Set(ranked.map(p => p.id));
  const rest = orderedProducts().filter(p => !rankedIds.has(p.id));
  const items = [...ranked, ...rest.filter(p => p.stock), ...rest.filter(p => !p.stock)].slice(0, 4);
  const basis = ranked.length >= 4 ? "최근 30일 주문 수량 기준"
    : ranked.length ? `최근 30일 주문 상위 ${ranked.length}종 · 브랜드 추천 ${items.length - ranked.length}종`
      : history.length ? "인기 상품 품절로 준비한 브랜드 추천 채소"
      : "브랜드가 고른 추천 채소 4종";
  const title = ranked.length >= 4 ? "지금 가장 인기 있는 상품" : ranked.length ? "주문 상위와 추천 상품" : theme()[0] + " 추천 상품";
  return {items, basis, title};
}
function popularShelf({items, basis, title}) {
  return `<section class="shelf popular-shelf" aria-labelledby="popular-title"><div class="sectitle"><div><h2 id="popular-title">${esc(title)}</h2><p>${basis}</p></div></div>${cards(items, true)}</section>`;
}
function orderedProducts() {
  const lead = experience().order;
  return [
    ...lead.map(sku).filter(Boolean),
    ...db.catalog.items.filter((p) => !lead.includes(p.id)),
  ];
}
export function home() {
  const s = experience();
  const selection = homeSelection();
  const catalog = orderedProducts();
  const subject = sku(s.editorialProduct || s.lead);
  const matchesPhoto =
    subject.id !== "tablebox" || (subject.contents?.length && !customPack(subject));
  const editorialPhoto = matchesPhoto
    ? photo(
        db.catalog.config.theme + "-unboxing",
        s.editorialAlt,
        true,
      )
    : productPhoto(subject, { big: true });
  const editorialCopy = matchesPhoto
    ? s.editorialCaption
    : esc(subject.composition) + " 구성으로 담았어요.";
  return (
    '<section id="heroarea" aria-label="이번 계절의 상품">' +
    hero() +
    '</section><span id="campaign-status" class="campaign-status" role="status"></span><div class="wide">' + popularShelf(selection) + '<section class="shelf catalog-shelf"><div class="sectitle"><div><h2>' +
    s.shelf +
    "</h2><p>" +
    s.caption +
    "</p></div>" +
    link(
      "shop",
      "전체 " + db.catalog.items.length + "종 " + icon("next", 14),
      "more",
    ) +
    "</div>" +
    cards([...catalog.filter(p => !selection.items.includes(p)), ...selection.items]) +
    '</section><section class="editorial unboxing">' +
    editorialPhoto +
    "<div><h2>" +
    s.editorial +
    "</h2><p>" +
    editorialCopy +
    "</p>" +
    link("notes", s.notes + " 읽기 " + icon("arrow", 16), "textlink") +
    "</div></section></div>"
  );
}
export function shop(favorites = false) {
  const filters = ["전체", ...db.catalog.categories];
  const products = orderedProducts().filter(
    (p) => favorites ? localStorage.getItem(storageKey("favorite-"+p.id)) === "1" : (db.filter === "전체" || p.category === db.filter) && p.name.includes(db.shopQuery || ""),
  );
  if (!favorites && db.shopSort === "price") products.sort((a,b)=>a.price-b.price);
  if (favorites) return wrap("찜한 상품",products.length ? cards(products) : "<p>아직 찜한 상품이 없어요. 상품 상세에서 하트를 눌러 저장하세요.</p>"+link("shop","제철 채소 보기","btn"));
  return (
    '<section class="wide shelf shop">' +
    crumb("제철 상점") +
    '<h1>제철 상점</h1><p>샐러드와 볶음, 구이에 어울리는 제철 채소</p>' + '<form id="shopSearch" class="search-tools">'+input("상품명","query","search",db.shopQuery||"")+select("정렬","sort",[["display","기본 순서"],["price","낮은 가격순"]],db.shopSort||"display")+submit("상품 찾기")+'</form>'+link("favorites","찜한 상품 보기","textlink")+'<div class="chips">' +
    filters
      .map(
        (v) =>
          '<button data-filter="' +
          v +
          '" aria-pressed="' +
          (db.filter === v) +
          '">' +
          v +
          "</button>",
      )
      .join("") +
    "</div>" +
    '<p class="shelf-count" id="shopResults" tabindex="-1" role="status">' +
    (db.shopQuery ? '“'+esc(db.shopQuery)+'” 검색 결과 · ' : '') + esc(db.filter) +
    " · " +
    products.length +
    "종</p>" + (db.shopQuery ? '<button type="button" class="textlink" data-clear-query>검색어 지우기</button>' : "") +
    (products.length ? cards(products) : "<p>검색 결과가 없어요. 다른 상품명이나 전체 카테고리로 찾아보세요.</p>") +
    "</section>"
  );
}
export function packedNote(lines, brand, order) {
  if (!lines.length) return '<p class="notice">동봉할 상품이 없습니다.</p>';
  const rows = lines
    .map(
      (p) =>
        `<li data-note-sku="${esc(p.id)}">${p.photo ? `<div class="packing-thumb">${productPhoto(p, { brand, decorative: true })}</div>` : ""}<div><b>${esc(p.name)}</b><span class="line-composition">${packDescription(p)}</span><small>배치 ${esc(p.batch)}</small></div><strong data-note-qty>${p.qty}${saleUnit(p.id)}</strong></li>`,
    )
    .join("");
  const details = lines
    .map(
      (p) =>
        `<section class="crop-note"><h3>${esc(p.name)}</h3>${notebook(p)}<dl>${(p.contents || []).filter(row=>row.origin).map(row=>pair(row.name+" 산지·생산자",esc(row.origin+" · "+row.producer))).join("")}${pair("수확일", esc(p.harvestDate || "미등록"))}${pair("포장일", esc(p.packDate || "미등록"))}${pair("보관", esc(p.storage))}</dl></section>`,
    )
    .join("");
  return `<section class="packing-manifest"><h2>동봉 구성</h2><p>주문 ${esc(order.id)} · ${esc(shipmentStage(order))}</p>${waybill(order.tracking)}<ul>${rows}</ul></section>${details}`;
}
export function notebook(p, stats = p.note, batch = p.batch) {
  if (!stats)
    return (
      '<section class="notebook"><div class="notetop"><span>' +
      icon("book", 18) +
      " 선별 노트</span><span>배치 " +
      esc(batch) +
      "</span></div><h2>" +
      esc(p.criterion) +
      "</h2><p>" +
      esc(p.serve) +
      '</p><p class="sample">이 배치의 선별 수량은 기록 전입니다.</p></section>'
    );
  return (
    '<section class="notebook"><div class="notetop"><span>' +
    icon("book", 18) +
    " 선별 노트</span><span>배치 " +
    esc(batch) +
    "</span></div><h2>" +
    esc(p.criterion) +
    "</h2><p>" +
    esc(p.serve) +
    '</p><div class="notegrid"><div><small>' + (stats.sample ? "모의 선별 기록" : "선별 수량") + '</small><strong>' +
    stats.selected +
    " <em>/ " +
    stats.checked +
    "개</em></strong></div><div><small>제외 기준</small><b>" +
    esc(stats.excluded) +
    "</b></div><div><small>중량 기준</small><b>" +
    esc(p.tolerance) +
    "</b></div></div></section>"
  );
}
export function notes() {
  const s = experience(),
    p = sku(s.editorialProduct || s.lead);
  if (db.catalog.config.theme === "hecale" && p.id === "tablebox" &&
      p.contents?.length && !customPack(p) && !p.photo.startsWith("mix:")) {
    return hecaleTableNotes(p, notebook(p));
  }
  return (
    '<div class="wrap reading">' +
    crumb(s.notes) +
    "<h1>" +
    s.notes +
    '</h1><p class="lead">' +
    esc(p.name) +
    "의 판매 구성과 보관 방법" +
    '</p><div class="notes-layout"><figure class="readingphoto">' +
    productPhoto(p, { big: true, campaign: true, priority: true }) +
    "</figure><div class='note-facts'>" +
    "<h2>" +
    esc(p.name) +
    "</h2><p>" +
    esc(p.composition) +
    "</p>" +
    brandGuide(p) +
    notebook(p) +
    '</div></div><section class="brandstory"><h2>' +
    esc(theme()[0]) +
    "의 선별 기록</h2><p>주문한 상품의 선별 기록은 주문 상세와 동봉 노트에서 확인할 수 있어요.</p>" +
    (p.verified
      ? "<p>이번 원물 · " + esc(p.origin) + " " + esc(p.producer) + "</p>"
      : "") +
    "</section><h2>받은 뒤에는</h2><p>" +
    esc(p.storage) +
    "</p>" +
    link("item/" + p.id, p.name + " 구성 보기", "btn primary") +
    "</div>"
  );
}
function themeDetails(p) {
  const key = db.catalog.config.theme;
  if (key === "onari")
    return (
      pair(
        p.id === "tablebox" ? "한 상자 분량" : "한 팩 분량",
        esc(p.portion),
      ) + pair("손질 방법", esc(p.prepTime))
    );
  if (key === "hecale")
    return (
      pair(
        "받는 분께",
        "상자를 열어 눌림을 확인하고 동봉 노트를 함께 읽어 주세요.",
      ) + pair("상차림", esc(p.serve))
    );
  if (key === "ersa")
    return pair("원물 배치", esc(p.batch)) + pair("수확·포장", recorded(p));
  return "";
}
function conditions(p) {
  const c = db.catalog.config;
  return (
    fold(
      "상품 표시 정보",
      "<dl>" +
        pair("상품·중량", esc(p.name) + " · " + esc(p.weight)) +
        pair("구성", esc(p.composition)) +
        pair(
          "원산지·생산자",
          esc(originSummary(p)) + ' <button type="button" class="textlink" data-jump="farmSource">품목별 생산자 보기</button>',
        ) +
        pair("판매 상점", esc(theme()[0])) +
        (p.tolerance && !/예시|샘플/.test(p.tolerance) ? pair("허용 중량 편차", esc(p.tolerance)) : "") +
        pair(
          "크기·수량 기준",
          "원물 크기에 따라 달라지며 표시 중량으로 구성합니다.",
        ) +

        pair(
          "섭취 안내",
          "수령 후 원물 상태를 살피고 신선할 때 드세요. ",
        ) +
        pair("수확일·포장일", recorded(p)) +
        pair("보관", esc(p.storage)) +
        "</dl>",
      true,
    ) +
    whyBrand(p) +
    '<div id="shippingFacts">' +
    fold(
      "배송 지역과 출고 일정",
      "<dl>" +
        pair("예상 출고일", date(db.catalog.ship)) +
        pair("도착 예상", "출고 후 택배 이동 상황에 따라 달라집니다.") +
        pair("주문 마감", "영업일 " + esc(c.cutoff)) +
        pair(
          "배송비",
          money(c.shipping) + " · " + money(c.free) + " 이상 무료",
        ) +
        pair(
          "제외 지역",
          c.blocked.length
            ? "우편번호 " + esc(c.blocked.join(", ")) + "로 시작하는 지역"
            : "설정된 제외 지역 없음",
        ) +
        "</dl>",
    ) +
    "</div>" +
    fold(
      "교환·반품과 구성 변경",
      "<dl>" +
        pair(
          "출고 전 취소",
          "주문 조회에서 해당 주문을 열고 취소를 요청하세요. 접수 상태와 처리 결과는 같은 주문에서 확인할 수 있습니다.",
        ) +
        pair(
          "수령 후 접수",
          "품질 불량·오배송·누락·단순 변심 중 해당 사유를 골라 접수하세요. 품질 문의에는 수령 당시 어떤 원물에 어떤 문제가 있었는지 적어주세요.",
        ) +
        pair(
          "대체 구성",
          "수확 사정으로 제안이 오면 후보 품목·수량과 차액을 확인한 뒤 직접 승인하거나 전체 취소를 선택하세요. 선택 대기 중에는 농가 발주가 보류됩니다.",
        ) +
        "</dl><p>접수 내역과 처리 결과는 주문 조회에서 확인하세요. " +
        link("orders", "내 주문 조회", "textlink") +
        "</p>",
    )
  );
}
export function gallery(p, selected = 0) {
  const leafStudy = db.catalog.config.theme === "gounbat" && p.id === "butterhead";
  const choices = customPack(p)
    ? [["pack", "상품 구성"], ["raw", "구성 원물"]]
    : [["pack", "포장 보기"], ["dish", "식탁에서"], ["raw", leafStudy ? "겉잎과 속잎" : "원물 보기"]];
  if (!choices[selected]) selected = 0;
  const render = ([role, label], thumb = false) =>
    role === "pack"
      ? productPhoto(p, { big: !thumb, priority: !thumb, decorative: thumb })
      : storyPhoto(p, role, thumb ? "" : p.name + " · " + label, !thumb, !thumb);
  const role = choices[selected][0];
  const study = leafStudy && role === "raw";
  const note = study ? `<div class="gallery-note" id="gallery-note"><strong>배치 ${esc(p.batch)} · 선별 기준</strong><p>${esc(p.criterion)}</p>${p.note && !p.note.sample ? `<p>${esc(p.note.checked)}개 중 ${esc(p.note.selected)}개 선별</p>` : ""}</div>`
    : db.catalog.config.theme === "hecale" && p.id === "tablebox" && role === "dish"
      ? '<p class="gallery-note" id="gallery-note">상자에는 아래 표시된 채소만 담깁니다. 소스와 곁들임은 별도로 준비해 주세요.</p>' : "";
  return `<figure class="producthero${leafStudy ? " leaf-frame" : ""}${study ? " leaf-study" : ""}">${render(choices[selected])}</figure>
    <div class="gallerytabs" aria-label="상품 사진">${choices.map((choice, i) => `<button data-photo="${i}" aria-pressed="${i === selected}"${i === selected && note ? ' aria-describedby="gallery-note"' : ""}><span aria-hidden="true">${render(choice, true)}</span>${choice[1]}</button>`).join("")}</div>${note}`;
}
function detailNavigation(variant) {
  const sections = [
    ["record", "상품설명"],
    ["conditions", "상세정보"],
    ["feedbackBlock", "후기"],
    ["inquiryBlock", "문의"],
  ];
  return `<nav class="detailnav ${variant}" aria-label="상품 정보 이동">${sections.map(([id, label]) => `<button type="button" data-jump="${id}"${id === "record" ? ' aria-current="location"' : ""}>${label}</button>`).join("")}</nav>`;
}
function purchasePanel(p) {
  const c = db.catalog.config;
  const unit = saleUnit(p.id);
  const label = `${esc(p.name)} ${esc(p.weight)}`;
  const shipping = `${date(db.catalog.ship)} 예상 출고 <small>영업일 ${esc(c.cutoff)} 예약 마감</small>`;
  const rows = [
    ["배송", shipping],
    ["배송비", money(c.shipping) + " · " + money(c.free) + " 이상 무료"],
    ["판매 상점", esc(theme()[0])],
    ["단위당 가격", esc(per100(p)) || "구성 중량 기준"],
    [
      "포장",
      (p.id === "tablebox"
        ? '<span class="boxparts">' + esc(p.composition) + "</span>"
        : esc(p.composition)),
    ],
    ["판매 단위", "1" + unit],
    ["중량·용량", esc(p.weight)],
    ["보관 안내", esc(p.storage)],
    ...(p.tolerance && !/예시|샘플/.test(p.tolerance) ? [["중량 편차", esc(p.tolerance)]] : []),
  ];
  if (c.blocked.length)
    rows.push([
      "배송 제외",
      "우편번호 " + esc(c.blocked.join(", ")) + "로 시작하는 지역",
    ]);
  const { limit, reason } = purchaseAllowance(p);
  const favoriteKey = storageKey("favorite-" + p.id);
  const origin = originSummary(p);
  let contents = "";
  if (c.theme === "hecale" && p.id === "tablebox" && p.contents?.length) {
    contents = `<dl class="merch-facts">${p.contents.map(row => pair(row.name, esc(row.weight) + (row.count > 1 ? " × " + row.count + "팩" : ""))).join("")}</dl>`;
  } else if (c.theme === "onari" && p.id === "tomato") {
    contents = `<dl class="merch-facts">${pair("한 팩 전체", esc(p.weight))}${pair("간식으로 나누면", esc(p.portion))}</dl>`;
  }
  return `<section class="detailgrid buybox" id="buy" aria-labelledby="buyTitle"><div class="purchase-intro">
    <div class="product-kicker"><span>${esc(p.category)}</span><small>수확 예약</small></div>
    <div class="product-title"><h1 id="buyTitle">${esc(p.name)} <span>${esc(p.weight)}</span></h1></div>
    <p class="itemreason">${esc(shelfLine(p, c.theme))}</p><div class="bigprice">${money(p.price)}</div>${contents}${p.stock === 0 ? `<p class="stock-issue">${esc(p.stockNotice || reason)}</p>` : p.stock === 1 ? `<p>현재 예약 가능 1${unit} · 결제 시 확정</p>` : ""}</div>
    <div class="gallery">${gallery(p)}</div><div class="purchase-details"><div class="item-tools"><button type="button" class="textlink" data-jump="feedbackBlock">구매 후기</button><button class="share-item" type="button" aria-label="상품 링크 공유" data-share-item>${icon("share")}</button></div><p class="item-origin">원산지 · ${esc(origin)} <button type="button" class="textlink" data-jump="farmSource">생산자 정보</button></p>
    <button class="delivery-benefit" type="button" data-shipping-info>${icon("truck", 19)}<span>${money(c.free)} 이상 구매 시 <b>무료배송</b></span>${icon("next", 15)}</button>
    <dl class="sale-facts">${rows.map(([k, v]) => pair(k, v)).join("")}${themeDetails(p)}</dl>
    <div class="purchase-option"><span>상품 선택</span><div class="choice"><div class="option-caption"><b>${label}</b><small>${limit ? "이번 주문에 추가 가능 " + limit + unit : esc(reason)}</small></div><div class="option-controls"><span>${money(p.price)}</span>${qty(db.qty, limit)}</div></div></div>
    <div class="buyactions">${limit ? `<div class="buy-total"><span>총 상품금액</span><strong aria-live="polite">${money(p.price * db.qty)}</strong></div>` : ""}<div class="purchase-buttons"><button class="favorite-item" type="button" data-favorite aria-label="상품 찜" aria-pressed="${localStorage.getItem(favoriteKey) === "1"}">${icon("heart")}</button><button class="btn primary" data-detail="1" ${limit ? `data-add="${esc(p.id)}"` : p.stock ? "data-sheet-cart" : "disabled"}>${limit ? "장바구니 담기" : p.stock ? "장바구니 보기" : "예약 마감"}</button></div></div>

  </div></section>`;
}

export function item(p, productStory) {
  const c = db.catalog.config,
    available = p.stock > 0;
  return (
    '<div class="wide detail">' +
    crumb(p.name, "shop", "제철 상점") +
    detailNavigation("mobilenav") +
    purchasePanel(p) +
    '<div class="detailbody">' +
    detailNavigation("desktopnav") +
    '<div id="record">' +
    productStory(p, notebook(p, p.note?.sample ? null : p.note)) +
    '</div><section id="conditions"><h2>상품 상세정보</h2>' +
    conditions(p) +
    '</section><section id="feedbackBlock"><h2>상품 후기</h2>' +
    fold(
      "구매 고객 사용 기록",
      '<button class="btn" data-reviews="' +
        p.id +
        '">사용 기록 불러오기</button><div class="reviewrows" role="status"></div>',
    ) +
    '</section><section id="inquiryBlock"><div class="inquiry-heading"><h2>상품 문의</h2><button class="btn" type="button" data-inquiry-open>문의하기</button></div><p>' +
    esc(p.name) +
    "의 구성이나 손질이 궁금하면 문의를 남겨주세요. 응대 시간은 " +
    esc(c.replyHours) +
    '입니다.</p>' +
    productAnswers(p) +
    fold(
      "이 상품에 문의 남기기",
      '<form id="productInquiry" data-sku="' +
        esc(p.id) +
        '"><label>문의 내용<textarea name="detail" required minlength="3" maxlength="500" placeholder="개인정보는 적지 마세요."></textarea></label>' +
        submit("상품 문의 접수") +
        "</form>",
    ) +
    fold(
      "내 문의와 답변",
      '<div class="myinquiries" role="status"></div><button type="button" class="btn" data-inquiry-list="' +
        esc(p.id) +
        '">다시 조회</button>',
    ) +
    link("help", "전체 이용 안내와 문의 내역", "textlink") +
    '<div class="endbuy"><span>' +
    esc(p.name) +
    " · " +
    esc(p.weight) +
    '</span><button data-jump="buy" class="btn primary">구성 선택으로</button></div></section></div>' +
    mobileBuy(p, available) +
    '<dialog id="itemDialog" aria-labelledby="dialogTitle"></dialog></div>'
  );
}
export function updateDetailQuantity(p, delta) {
  const { limit } = purchaseAllowance(p);
  db.qty = Math.max(1, Math.min(limit, db.qty + delta));
  $(".choice .qty").outerHTML = qty(db.qty, limit);
  $(".buy-total strong").textContent = money(p.price * db.qty);
  $(".mobilebuy").outerHTML = mobileBuy(p, p.stock > 0);
}
function mobileBuy(p, available) {
  const quantity = db.qty > 0 && available ? esc(p.weight) + " × " + db.qty : "1" + saleUnit(p.id) + " 가격";
  return `<div class="mobilebuy"><span><small>${quantity}</small><b>${money(p.price * (db.qty || 1))}</b></span><button class="btn primary" data-detail="1" data-open-sheet ${available ? "" : "disabled"}>${available ? (db.qty ? "장바구니에 담기" : "장바구니 확인") : "예약 마감"}</button></div>`;
}
export function cart(quote, quoteError = "", removableOffer = false) {
  const c = db.catalog.config,
    items = Object.entries(db.cart).filter(([id]) => sku(id));
  if (!items.length)
    return wrap(
      "장바구니",
      '<div class="empty">' +
        icon("bag", 38) +
        "<h2>장바구니가 비어 있어요</h2><p>제철 상점에서 먹을 만큼 골라 담아 보세요.</p>" +
        link("shop", "제철 상점 보기", "btn primary") +
        "</div>",
    );
  const lines = items.map(([id, quantity]) => ({
    ...sku(id),
    ...(quote?.lines.find((row) => row.id === id) || {}),
    qty: quantity,
  }));
  const subtotal =
    quote?.subtotal ?? lines.reduce((sum, p) => sum + p.qty * p.price, 0);
  const fee = quote?.shipping ?? (subtotal >= c.free ? 0 : c.shipping);
  const blocked =
    Boolean(quoteError) ||
    lines.some((p) => p.qty > Math.min(p.stock, p.limit));
  const total = quote?.total ?? subtotal + fee;
  return wrap(
    "장바구니",
    flowSteps(0) +
      `<div class="basketgrid"><section class="basketitems">${purchaseHeading("담은 상품", lines)}${lines.map((p) => purchaseLine(p, { editable: true, variant: "cartrow" })).join("")}</section>
    <aside class="bill"><h2>결제 금액</h2><dl>${pair("상품 합계", money(subtotal))}${pair("예상 배송비", money(fee))}${quote?.benefit ? pair("배송 혜택", "−" + money(quote.benefit)) : ""}${pair("결제 예정 금액", "<strong>" + money(total) + "</strong>")}</dl>
    ${!blocked && fee > (quote?.benefit || 0) && c.free > subtotal ? `<p class="shipping-note">${money(c.free - subtotal)} 더 담으면 무료배송입니다.</p>` : ""}${quoteError ? '<p class="warn" role="alert">' + esc(quoteError) + "</p>" : ""}${removableOffer ? '<button class="textlink" data-clear-offer>배송 혜택 해제하고 다시 계산</button>' : ""}<div class="cart-action"><span class="cart-action-total"><small>${blocked ? "주문 조건 확인 필요" : "결제 예정"}</small><b>${money(total)}</b></span><button class="btn primary full" data-go-checkout ${blocked ? "disabled" : ""}>주문서 작성</button></div></aside></div>` +
      statusbox(),
  );
}
export function flowSteps(active) {
  return (
    '<ol class="flowsteps" aria-label="주문 진행">' +
    ["장바구니", "주문서", "주문 완료"]
      .map(
        (v, i) => `<li ${i === active ? 'aria-current="step"' : ""}>${v}</li>`,
      )
      .join("") +
    "</ol>"
  );
}
export function checkout(q) {
  return wrap(
    "주문서",
    flowSteps(1) +
      '<form id="checkout" class="checkoutgrid"><div class="checkout-main"><p class="notice checkout-notice" role="alert" tabindex="-1" hidden></p><section class="checkout-items">' +
      purchaseHeading("주문 상품", q.lines) +
      q.lines.map((p) => purchaseLine(p, { variant: "billitem" })).join("") +
      '<button class="checkout-shortcut" type="button" data-jump="checkoutSummary"><span>결제 예정 금액</span><b>' +
      money(q.total) +
      ' ↓</b></button></section><section class="shipform"><h2>배송받을 곳</h2><p>모의 주문입니다. 시험용 수령 정보를 입력하세요.</p>' +
      (!db.catalog.signed
        ? "<p>비회원으로 주문합니다. " +
          link("login", "회원 로그인", "textlink") +
          "</p>"
        : "<p>회원 주문으로 기록합니다.</p>") +
      '<div class="fields">' +
      input(
        "우편번호",
        "zip",
        "text",
        "",
        'required pattern="[0-9]{5}" maxlength="5" inputmode="numeric" autocomplete="postal-code" aria-describedby="zipcheck"',
      ) +
      '<p id="zipcheck" role="status"></p>' +
      input(
        "수령인",
        "name",
        "text",
        "",
        'required minlength="2" autocomplete="name"',
      ) +
      input(
        "휴대전화",
        "phone",
        "tel",
        "",
        'required autocomplete="tel" placeholder="010-0000-0000"',
      ) +
      input(
        "도로명 주소와 상세 주소",
        "address",
        "text",
        "",
        'required minlength="5" autocomplete="street-address"',
      ) +
      input("구매자 이메일 (선택 · 조회 키 분실 시 사용)","buyerEmail","email","","autocomplete=email") +
      input("배송 요청사항 (선택)", "memo") +
      '</div></section></div><aside class="bill" id="checkoutSummary"><h2>결제 확인</h2><dl>' +
      pair("상품 합계", money(q.subtotal)) +
      pair("배송비", money(q.shipping)) +
      (q.benefit
        ? pair("두 번째 식탁 배송 혜택", "−" + money(q.benefit))
        : "") +
      pair("결제 예정 금액", "<strong>" + money(q.total) + "</strong>") +
      pair("예상 출고일", date(q.ship) + " 농가에서 출발 예정") +
      pair("도착 예정일", "미정 · 출고 후 주문 상세에서 배송 상태를 확인하세요.") +
      "</dl>" +
      '<p><a class="textlink" target="_blank" rel="noopener" href="#agreement/'+esc(q.policyVersion)+'">판매자·구매 조건 및 개인정보 처리방침 (새 창)</a></p>' +
      select("결제수단", "method", [
        ["mock", "가상 PG 카드 승인"],
        ["fail", "결제 실패 시험"],
      ]) +
      fold(
        "주문 처리와 배송 정보 이용 안내",
        "모의 주문 처리를 위해 수령인·연락처·주소를 로컬 운영 화면에 보관합니다. 농가는 전달된 발주에 한해 수령 정보를 확인할 수 있습니다. 시험용 수령 정보를 입력해 주세요.",
      ) +
      '<label class="check"><input type="checkbox" name="agree" required> [필수] 주문 내용 및 배송 정보 이용에 동의합니다.</label><label class="check"><input type="checkbox" name="marketing"> [선택] 소진 시점에 두 번째 식탁 안내를 받습니다.</label>' +
      submit(money(q.total) + " 모의 결제") +
      '<p class="payment-status sample" role="status">모의 결제이며 실제 금액은 청구되지 않습니다.</p>' +
      "</aside></form>",
    "cart",
    "장바구니",
  );
}
