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
  sku,
  brand,
  theme,
  qty,
  statusbox,
} from "./shared.js";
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
      '<header><div class="wide mast"><strong>창립 수확 예약</strong><small>로컬 미리보기</small></div></header>';
    $("#foot").innerHTML =
      '<div class="wide footinner"><p>상품·가격·수확 일정은 예시입니다.</p><a class="plain" href="/admin">운영 센터</a></div>';
    return;
  }
  if (["admin", "farm", "farm-note"].includes(page)) {
    const label = page === "admin" ? "통합 운영" : "농가 출고";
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
    '<div class="ribbon"><div class="wide"><span>창립 수확 예약 <i></i> 브랜드·상품 예시</span>' +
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
    icon("bag") +
    "<span>장바구니</span><em>" +
    count +
    "</em></a></div></div></header>";
  $("#foot").innerHTML =
    '<div class="wide footinner"><div>' +
    brand() +
    "<p>" +
    esc(t[4]) +
    "</p></div><div>" +
    link("help", "배송·교환 안내", "plain") +
    link("orders", "주문 조회", "plain") +
    link("admin", "운영자", "plain") +
    '<a class="plain" href="/stores/">브랜드 상점 전체</a>' +
    "<small>출시 전 미리보기 · 결제 준비 중<br>상품, 가격, 선별 기록과 출고 일정은 예시입니다.</small></div></div>";
}
export const stories = [
  {
    id: "mandarin",
    img: "orchard",
    title: "겨울의 첫맛,<br>온주밀감",
    copy: "한 알씩 손으로 까 먹기 좋은 얇은 껍질.\n이번 상자의 선별 기준을 들여다보세요.",
  },
  {
    id: "orange",
    img: "table",
    title: "아침 식탁의<br>오렌지 한 조각",
    copy: "가로로 자르면 드러나는 과육의 결.\n식탁에 올릴 구성을 살펴보세요.",
  },
  {
    id: "lemon",
    img: "lemon",
    title: "한 방울로 여는<br>레몬의 향",
    copy: "드레싱에 산미를 더하는 키친 레몬.\n구성과 사용법을 함께 확인하세요.",
  },
];
function proof(p) {
  const cfg = db.catalog.config,
    s = p.note;
  return {
    gounbat: s
      ? "예시 선별 기록 · " + s.checked + "개 중 " + s.selected + "개 선택"
      : "선별 기준 · " + p.criterion,
    onari: "소진 예시 · " + p.portion,
    hecale: "상차림 제안 · " + p.serve,
    ersa: "배치 " + p.batch + " · " + recorded(p),
  }[cfg.theme];
}
export function hero() {
  if (db.catalog.config.theme !== "gounbat") return signatureHero();
  const i = db.slide,
    s = stories[i],
    p = sku(s.id);
  return (
    '<div class="hero slide-' +
    i +
    '">' +
    photo(s.img, "겨울 감귤 참고 사진", true, true) +
    '<div class="heroShade"></div><div class="heroIn"><h1>' +
    s.title +
    "</h1><p>" +
    esc(s.copy).replace("\n", "<br>") +
    "</p>" +
    '<div class="heroprice">' +
    esc(p.weight) +
    " <i></i> " +
    money(p.price) +
    "</div>" +
    link("item/" + p.id, "상품 살펴보기 " + icon("arrow", 17), "btn light") +
    '</div><div class="pager" aria-label="배너 탐색"><button aria-label="이전 배너" data-slide="-1">' +
    icon("prev", 15) +
    '</button><span aria-live="polite"><strong>0' +
    (i + 1) +
    '</strong> / 03</span><button aria-label="다음 배너" data-slide="1">' +
    icon("next", 15) +
    '</button></div></div><div class="herocap"><span>' +
    icon("leaf", 16) +
    esc(proof(p)) +
    "</span><span>WINTER CITRUS <i></i> 참고 사진</span></div>"
  );
}
function card(p) {
  return (
    '<article class="product"><a class="cardlink" href="#item/' +
    p.id +
    '"><div class="cardphoto">' +
    photo(p.photo, p.name + " 참고 사진") +
    '</div><div class="cardtext"><span class="cardmeta">' +
    esc(
      p.id === "duo"
        ? p.composition
        : db.catalog.config.theme === "gounbat"
          ? p.use
          : proof(p),
    ) +
    "</span><h3>" +
    esc(p.name) +
    '</h3><div class="cardprice"><b>' +
    money(p.price) +
    "</b><span>" +
    esc(p.weight) +
    '</span></div></div></a><button class="quick" data-add="' +
    p.id +
    '" aria-label="' +
    esc(p.name) +
    ' 한 상자 담기" ' +
    (!p.stock ? "disabled" : "") +
    ">" +
    icon("bag", 18) +
    "</button>" +
    (!p.stock ? '<span class="sold">예약 마감</span>' : "") +
    "</article>"
  );
}
const cards = (items) =>
  '<div class="grid-products">' + items.map(card).join("") + "</div>";
export function home() {
  const s = experience();
  return (
    '<div class="wide"><section id="heroarea" aria-label="이번 계절의 상품">' +
    hero() +
    '</section><section class="shelf"><div class="sectitle"><div><h2>' +
    s.shelf +
    "</h2><p>" +
    s.caption +
    "</p></div>" +
    link("shop", "전체 상품 " + icon("next", 14), "more") +
    "</div>" +
    cards(s.order.map(sku)) +
    '</section><section class="editorial">' +
    photo(s.still, "감귤 활용 참고 사진", true) +
    "<div><h2>" +
    s.editorial +
    "</h2><p>" +
    s.text +
    "</p>" +
    link("notes", s.notes + " 읽기 " + icon("arrow", 16), "textlink") +
    "</div></section></div>"
  );
}
export function shop() {
  const filters = ["전체", "간식", "식탁·요리", "혼합 구성"];
  const groups = [
    experience().order.map(sku),
    [sku("mandarin")],
    [sku("orange"), sku("lemon")],
    [sku("duo")],
  ];
  return (
    '<section class="wide shelf shop">' +
    crumb("제철 상점") +
    '<h1>제철 상점</h1><p>쓰임과 중량을 비교해 식탁에 맞는 상자를 고르세요.</p><div class="chips">' +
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
    cards(groups[filters.indexOf(db.filter)]) +
    "</section>"
  );
}
export function notebook(p, stats = p.note, batch = p.batch) {
  if (!stats)
    return (
      '<section class="notebook"><div class="notetop"><span>' +
      icon("book", 18) +
      " 선별 노트</span><span>배치 " +
      esc(batch) +
      " · 예시</span></div><h2>" +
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
    " · 예시</span></div><h2>" +
    esc(p.criterion) +
    "</h2><p>" +
    esc(p.serve) +
    '</p><div class="notegrid"><div><small>선별 기록</small><strong>' +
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
    p = sku(s.lead);
  return (
    '<div class="wrap reading">' +
    crumb(s.notes) +
    "<h1>" +
    s.notes +
    '</h1><p class="lead">' +
    s.text +
    '</p><figure class="readingphoto">' +
    photo(
      db.catalog.config.theme === "gounbat" ? "grove" : s.still,
      "겨울 감귤 활용 참고 사진",
      true,
      true,
    ) +
    "<figcaption>겨울 감귤류 참고 사진</figcaption></figure>" +
    brandGuide(p) +
    notebook(p) +
    '<section class="brandstory"><h2>' +
    esc(theme()[0]) +
    "의 약속</h2><p>" +
    esc(theme()[4]) +
    ". 상품을 고를 때 본 선별 기록을 동봉 노트와 주문 상세에도 담습니다.</p>" +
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
      pair("소진 예시", esc(p.portion)) +
      pair("손질 시간 예시", esc(p.prepTime))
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
      "배송 지역과 출고 일정",
      "<dl>" +
        pair("예상 출고일", date(db.catalog.ship) + " (예시)") +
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
    fold(
      "교환·반품과 구성 변경",
      "출고 전에는 주문 조회에서 취소를 요청하세요. 출고 후 품질 불량·오배송·누락·단순 변심은 사유를 골라 접수할 수 있습니다. 구성 변경은 먼저 안내하며, 원하지 않으면 취소·환불을 요청할 수 있습니다. 실제 조건은 출시 전 검수 예정입니다.",
    ) +
    fold(
      "상품 표시 정보",
      "<dl>" +
        pair("상품·중량", esc(p.name) + " · " + esc(p.weight)) +
        pair("구성", esc(p.composition)) +
        pair(
          "원산지·생산자",
          p.verified
            ? esc(p.origin) + " · " + esc(p.producer)
            : "확인 자료 등록 전",
        ) +
        pair("수확일·포장일", recorded(p)) +
        pair("보관", esc(p.storage)) +
        "</dl>",
    )
  );
}
export function gallery(p, selected = 0) {
  const choices = [
    [
      p.photo,
      p.id === "mandarin"
        ? "먹는 모습 예시"
        : p.id === "duo"
          ? "두 원물 비교"
          : "원물 보기",
    ],
    [
      p.id === "lemon" ? "prep" : p.id === "orange" ? "table" : "mandarin",
      "식탁에서",
    ],
    [
      p.id === "lemon" ? "lemon" : "orchard",
      p.id === "lemon" ? "표면 보기" : "나무에서",
    ],
  ];
  if (p.id === "lemon") choices.pop();
  const pick = choices[selected];
  return (
    '<figure class="producthero">' +
    photo(pick[0], p.name + " " + pick[1] + " 참고 사진", true, true) +
    '<figcaption>참고 사진 · 실제 판매 배치 촬영 전</figcaption></figure><div class="gallerytabs" aria-label="상품 사진">' +
    choices
      .map(
        ([im, label], i) =>
          '<button data-photo="' +
          i +
          '" aria-pressed="' +
          (i === selected) +
          '"><span>' +
          photo(im, "") +
          "</span>" +
          label +
          "</button>",
      )
      .join("") +
    "</div>"
  );
}
export function item(p) {
  const c = db.catalog.config,
    available = p.stock > 0;
  return (
    '<div class="wide detail">' +
    crumb(p.name, "shop", "제철 상점") +
    '<div class="detailgrid"><div class="gallery">' +
    gallery(p) +
    '</div><section class="buybox" id="buy"><span class="itemuse">' +
    esc(p.use) +
    "</span><h1>" +
    esc(p.name) +
    '</h1><p class="itemreason">' +
    esc(p.criterion) +
    '</p><div class="bigprice">' +
    money(p.price) +
    " <small>/ " +
    esc(p.weight) +
    "</small></div>" +
    (p.id === "duo"
      ? '<p class="boxparts">' + esc(p.composition) + "</p>"
      : "") +
    "<dl>" +
    themeDetails(p) +
    pair("예상 출고", date(db.catalog.ship) + " <small>예시 일정</small>") +
    (c.blocked.length
      ? pair(
          "배송 제외",
          "우편번호 " + esc(c.blocked.join(", ")) + "로 시작하는 지역",
        )
      : "") +
    pair(
      "배송비",
      money(c.shipping) + " <small>" + money(c.free) + " 이상 무료</small>",
    ) +
    pair(
      "예약 가능",
      available ? p.stock + "상자 <small>주간 배정 예시</small>" : "예약 마감",
    ) +
    '</dl><div class="choice"><b>원물 한 상자</b><span>' +
    esc(p.weight) +
    "</span>" +
    qty(db.qty, Math.min(p.limit, p.stock)) +
    '</div><div class="buyactions"><strong>' +
    money(p.price * db.qty) +
    '</strong><button class="btn primary" data-add="' +
    esc(p.id) +
    '" data-detail="1" ' +
    (!available ? "disabled" : "") +
    ">" +
    icon("bag", 18) +
    (available ? "장바구니 담기" : "예약 마감") +
    '</button></div><p class="sample">' +
    esc(proof(p)) +
    ' · 실결제 준비 중</p></section></div><div class="detailbody"><nav class="detailnav" aria-label="상품 정보 이동"><button data-jump="record">' +
    experience().notes +
    '</button><button data-jump="keeping">보관·활용</button><button data-jump="conditions">배송·환불</button></nav><div id="record">' +
    brandGuide(p) +
    notebook(p) +
    '</div><section class="usepanel" id="keeping">' +
    photo(
      p.id === "lemon" ? "prep" : p.id === "mandarin" ? "mandarin" : "table",
      "식탁 활용 참고 사진",
    ) +
    "<div><h2>상자를 여는 날</h2><p>" +
    esc(p.storage) +
    "</p><h3>식탁에 올릴 때</h3><p>" +
    esc(p.serve) +
    '</p></div></section><section id="conditions"><h2>구매 전 확인</h2>' +
    conditions(p) +
    "" +
    fold(
      "구매 고객 사용 기록",
      '<button class="btn" data-reviews="' +
        p.id +
        '">사용 기록 불러오기</button><div class="reviewrows" role="status"></div>',
    ) +
    '<div class="endbuy"><span>' +
    esc(p.name) +
    " · " +
    esc(p.weight) +
    '</span><button data-jump="buy" class="btn primary">구성 선택으로</button></div></section></div></div>'
  );
}
export function cart() {
  const c = db.catalog.config,
    items = Object.entries(db.cart).filter(([id]) => sku(id));
  if (!items.length)
    return wrap(
      "장바구니",
      '<div class="empty">' +
        icon("bag", 38) +
        "<h2>아직 담은 상자가 없습니다</h2><p>식탁에 어울리는 제철 상품을 골라보세요.</p>" +
        link("shop", "제철 상점 보기", "btn primary") +
        "</div>",
    );
  let sum = 0,
    blocked = false;
  const rows = items
    .map(([id, n]) => {
      const p = sku(id);
      sum += p.price * n;
      blocked ||= n > Math.min(p.stock, p.limit);
      return (
        '<div class="cartrow"><div class="thumb">' +
        photo(p.photo, p.name) +
        "</div><div><h3>" +
        link("item/" + id, esc(p.name), "plain") +
        "</h3><small>" +
        esc(p.weight) +
        "</small>" +
        qty(n, Math.min(p.limit, p.stock), id) +
        (n > Math.min(p.stock, p.limit)
          ? '<p class="warn">예약 수량을 줄이거나 삭제해 주세요.</p>'
          : "") +
        '</div><div class="rowend"><button data-remove="' +
        id +
        '" aria-label="' +
        esc(p.name) +
        ' 삭제">' +
        icon("close", 16) +
        "</button><b>" +
        money(p.price * n) +
        "</b></div></div>"
      );
    })
    .join("");
  const fee = sum >= c.free ? 0 : c.shipping;
  return wrap(
    "장바구니",
    rows +
      '<div class="totals"><dl>' +
      pair("상품 합계", money(sum)) +
      pair("예상 배송비", money(fee)) +
      pair("결제 예정 금액", "<strong>" + money(sum + fee) + "</strong>") +
      '</dl></div><button class="btn primary full" data-go-checkout ' +
      (blocked ? "disabled" : "") +
      ">주문서 작성</button>" +
      statusbox(),
  );
}
export function checkout(q) {
  return wrap(
    "주문서",
    '<p class="notice">모의 결제입니다. 예시 수령 정보로 시험해 주세요.</p><form id="checkout"><h2>수령 정보</h2>' +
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
      input("배송 요청사항 (선택)", "memo") +
      "</div><h2>주문 확인</h2><dl>" +
      q.lines
        .map((p) => pair(p.name + " × " + p.qty, money(p.price * p.qty)))
        .join("") +
      pair("배송비", money(q.shipping)) +
      (q.benefit
        ? pair("두 번째 식탁 배송 혜택", "−" + money(q.benefit))
        : "") +
      pair("예상 출고일", date(q.ship)) +
      pair("도착 예상", "택배 이동 후 확인") +
      "</dl>" +
      select("결제수단", "method", [
        ["mock", "모의 카드 승인"],
        ["fail", "결제 실패 시험"],
      ]) +
      '<p class="sample">PG·네이버페이 실결제 준비 중</p>' +
      fold(
        "주문 처리와 배송 정보 이용 안내",
        "모의 주문 처리를 위해 수령인·연락처·주소를 로컬 운영 화면에 보관합니다. 농가는 전달된 발주에 한해 수령 정보를 확인할 수 있습니다. 예시 정보만 입력해 주세요.",
      ) +
      '<label class="check"><input type="checkbox" name="agree" required> [필수] 주문 내용 및 배송 정보 이용에 동의합니다.</label><label class="check"><input type="checkbox" name="marketing"> [선택] 소진 시점에 두 번째 식탁 안내를 받습니다.</label>' +
      submit(money(q.total) + " 모의 결제") +
      "</form>",
    "cart",
    "장바구니",
  );
}
