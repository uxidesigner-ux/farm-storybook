import {
  db,
  esc,
  icon,
  money,
  photo,
  productPhoto,
  purchaseAllowance,
  packDescription,
  customPack,
  saleUnit,
  theme,
  storageKey,
} from "./shared.js";

const stories = {
  rocket: [
    "구운 피자에 먹을 만큼만 얹었어요. 치즈 사이로 알싸한 향이 나서 마지막 한 조각까지 잘 어울렸습니다.",
    "긴 줄기는 반으로 잘라 달걀 토스트에 넣었어요. 한 줌씩 나누니 빵 밖으로 흩어지지도 않았어요.",
    "남은 잎은 물기를 털고 키친타월을 깐 통에 넣었어요. 다음 끼니에 꺼내 샐러드로 곁들이기 좋았습니다.",
  ],
  butterhead: [
    "겉잎은 넓게 펼쳐 샌드위치에 쓰고 안쪽 잎은 샐러드로 먹었어요. 한 포기를 두 가지로 쓰니 알맞았습니다.",
    "버거에 넣을 잎을 한 장씩 떼니 모양을 잡기 편했어요. 남은 잎은 눌리지 않게 통에 담았습니다.",
    "부드러운 안쪽 잎에 오일과 소금만 살짝 더했어요. 양념을 먹기 직전에 버무리니 식감이 좋았어요.",
  ],
  tomato: [
    "씻은 토마토를 반으로 갈라 치즈와 함께 담았어요. 한 접시를 금방 차릴 수 있었습니다.",
    "한꺼번에 씻지 않고 먹을 분량만 덜었어요. 남은 분량을 눈으로 확인하기 편했습니다.",
    "오븐에 살짝 구워 빵에 얹어 봤어요. 생으로 먹을 때와 다른 식감이라 나눠 먹는 재미가 있었어요.",
  ],
  tablebox: [
    "상자를 열어 구성표와 팩을 하나씩 맞춰봤어요. 따로 담긴 원물을 요리할 순서대로 꺼내기 좋았습니다.",
    "저녁에 쓸 팩만 먼저 열고 나머지는 냉장 보관했어요. 원물마다 나눠 담겨 있어 분량을 정하기 편했습니다.",
    "동봉 구성을 읽어 보고 나니 어느 재료를 먼저 쓸지 정하기 쉬웠어요. 남은 원물은 다음 끼니에 곁들였어요.",
  ],
};
const serving = {
  rocket: "rocket-pizza",
  butterhead: "butterhead-bowl",
  tomato: "tomato-platter",
  tablebox: "salad-serving",
};
const voices = {
  gounbat: [
    "잎을 고르는 기준",
    "잎과 열매를 고를 때 살피는 부분을 배치별 선별 노트에서 확인할 수 있습니다.",
  ],
  onari: [
    "한 끼에 맞는 분량",
    "한 팩의 중량부터 식탁에서 나눠 쓰는 방법까지 주방 노트에 담습니다.",
  ],
  hecale: [
    "함께 차리는 식탁",
    "상자에 담긴 원물과 따로 준비할 재료를 나누어 한 접시를 제안합니다.",
  ],
  ersa: [
    "원물의 결을 읽는 기록",
    "잎과 줄기 모양, 배치 번호와 손질 방법을 함께 살펴볼 수 있습니다.",
  ],
};
export function whyBrand() {
  const [label, latin] = theme(),
    points = [
      ["leaf", ...voices[db.catalog.config.theme]],
      [
        "box",
        "눈에 보이는 구성",
        "단품은 한 팩의 중량을, 혼합 상자는 원물별 팩 수를 표시합니다.",
      ],
      [
        "clock",
        "먼저 확인하는 출고일",
        "주문 전 예약 마감과 예상 출고일, 배송 제외 지역을 확인할 수 있습니다.",
      ],
      [
        "check",
        "고객이 고르는 대체 구성",
        "수확량이 부족하면 제안을 보냅니다. 고객이 품목과 수량을 승인하면 발주합니다.",
      ],
      [
        "book",
        "상자에 함께 가는 노트",
        "승인한 품목과 포장 수량을 농가의 동봉 노트와 고객 주문에 함께 남깁니다.",
      ],
    ];
  return `<section id="brandWhy" aria-label="${esc(label)}의 상품 운영 기준"><h2>WHY ${esc(latin)}</h2><div class="why-grid">${points.map(([ico, t, v]) => `<section>${icon(ico, 34)}<h3>${esc(t)}</h3><p>${esc(v)}</p></section>`).join("")}</div></section>`;
}
const dates = ["2026.11.30", "2026.11.28", "2026.11.26"],
  authors = ["민**", "서**", "유**"];
function storyPhoto(p, i, big = false) {
  if (i === 0 || (p.id === "tablebox" && p.photo.startsWith("mix:")))
    return productPhoto(p, { big, decorative: false });
  return photo(
    i === 1 ? p.photo : serving[p.id],
    p.name + (i === 1 ? " 원물 참고 사진" : " 식탁 활용 예시"),
    big,
  );
}
function voteKey(p, i) {
  return storageKey("sample-help-" + p.id + "-" + i);
}
function votes(p, i) {
  const mine = localStorage.getItem(voteKey(p, i)) === "1";
  return { mine, n: [2, 4, 1][i] + Number(mine) };
}
export function reviewRows(p, sort = "recent") {
  const samples = stories[p.id];
  if (!samples) return "";
  const order = [0, 1, 2];
  if (sort === "helpful") order.sort((a, b) => votes(p, b).n - votes(p, a).n);
  return order
    .map((i) => {
      const { mine, n } = votes(p, i);
      return `<article class="sample-review"><div class="review-author"><small>샘플</small><b>${authors[i]}</b></div><div class="review-content"><small>${esc(theme()[0])} · ${esc(p.name)} ${esc(p.weight)}</small><p>${esc(samples[i])}</p>${!customPack(p) || i === 0 ? `<button class="review-photo" type="button" data-review-photo="${i}" aria-label="후기 예시 사진 ${i + 1} 크게 보기">${storyPhoto(p, i)}</button>` : ""}<div class="review-foot"><time>${dates[i]}</time><button type="button" data-helpful="${i}" aria-pressed="${mine}">도움돼요 ${n}</button></div></div></article>`;
    })
    .join("");
}
export function sampleReviews(p) {
  if (!stories[p.id]) return "";
  return `<p class="community-hint">후기 형식을 보여주는 샘플 3건입니다. 사진은 상품·활용 예시입니다.</p><div class="review-strip">${(customPack(p) ? [0] : [0, 1, 2]).map((i) => `<button class="review-photo" data-review-photo="${i}" aria-label="포토 후기 예시 ${i + 1} 크게 보기">${storyPhoto(p, i)}</button>`).join("")}</div><div class="review-toolbar"><strong>샘플 후기 3건</strong><label>정렬 <select data-review-sort><option value="recent">최근등록순</option><option value="helpful">도움순</option></select></label></div><div class="sample-reviews">${reviewRows(p)}</div>`;
}
export function sampleInquiries(p) {
  const unit = saleUnit(p.id),
    data = [
      [
        "한 " + unit + "에 어떤 구성이 들어 있나요?",
        "구성을 확인하고 싶어요.",
        p.name +
          " " +
          p.weight +
          " 기준입니다. " +
          p.composition +
          " 구성을 담습니다.",
      ],
      [
        "받은 뒤 어떻게 보관하면 좋을까요?",
        "개봉 후 보관 방법을 알려주세요.",
        p.storage,
      ],
      [
        "출고 일정은 어디에서 확인하나요?",
        "주문한 상품의 출고일이 궁금해요.",
        "",
      ],
    ];
  return `<div class="question-table"><div class="question-head"><b>제목</b><span>작성자</span><span>작성일</span><span>답변상태</span></div>${data.map(([t, q, a], i) => `<details class="sample-inquiry"><summary><b>${esc(t)}</b><span>${authors[i]}</span><time>${dates[i]}</time><strong>${a ? "답변완료" : "답변대기"}</strong></summary><div class="qa-thread"><p><b>Q</b> ${esc(q)}</p>${a ? `<p class="sample-answer"><b>A</b> ${esc(a)}</p><small>${esc(theme()[0])} · 샘플 답변</small>` : "<small>답변을 기다리는 샘플 문의입니다.</small>"}</div></details>`).join("")}</div>`;
}
export function communityAction(button, p) {
  const dialog = document.getElementById("itemDialog");
  if (button.hasAttribute("data-dialog-close")) {
    dialog.close();
    return true;
  }
  if (button.hasAttribute("data-review-photo")) {
    const i = Number(button.dataset.reviewPhoto);
    dialog.innerHTML = `<header><h2 id="dialogTitle">포토 후기</h2><button data-dialog-close aria-label="닫기">${icon("close")}</button></header><div class="review-enlarged">${storyPhoto(p, i, true)}</div><p>${esc(stories[p.id][i])}</p><small>샘플 후기 · ${authors[i]} · ${dates[i]}</small>`;
    if (!dialog.open) dialog.showModal();
    return true;
  }
  if (button.hasAttribute("data-helpful")) {
    const i = Number(button.dataset.helpful),
      next = !votes(p, i).mine;
    localStorage.setItem(voteKey(p, i), next ? "1" : "0");
    button.setAttribute("aria-pressed", String(next));
    button.textContent = "도움돼요 " + votes(p, i).n;
    return true;
  }
  return false;
}

export function sheetAction(button, p, add, go) {
  const dialog = document.getElementById("itemDialog");
  const { limit: remaining, reason } = purchaseAllowance(p);
  if (button.hasAttribute("data-open-sheet")) {
    const chosen = Math.min(db.qty, remaining);
    dialog.innerHTML =
      `<header><h2 id="dialogTitle">상품 선택</h2><button type="button" data-dialog-close aria-label="닫기">${icon("close")}</button></header><div class="sheet-product"><div>${productPhoto(p, { decorative: true })}</div><p><strong>${esc(p.name)}</strong><br>${esc(p.weight)} · ${money(p.price)}${p.id === "tablebox" ? `<span class="sheet-parts">${packDescription(p)}</span>` : ""}</p></div>` +
      (remaining
        ? `<div class="sheet-choice"><span>주문 수량</span><div class="qty"><button type="button" data-sheet-step="-1" aria-label="수량 줄이기">−</button><output aria-live="polite"></output><button type="button" data-sheet-step="1" aria-label="수량 늘리기">+</button></div></div><p class="sheet-total">합계 <b></b></p><button type="button" class="btn primary sheet-confirm" data-sheet-add>장바구니에 담기</button>`
        : `<p>${esc(reason)}</p><button type="button" class="btn primary sheet-confirm" data-sheet-cart>장바구니 보기</button>`);
    if (remaining) updateSheet(dialog, p, chosen, remaining);
    dialog.showModal();
    return true;
  }
  if (button.hasAttribute("data-sheet-step")) {
    const next =
      Number(dialog.querySelector("output").value) +
      Number(button.dataset.sheetStep);
    updateSheet(dialog, p, Math.max(1, Math.min(remaining, next)), remaining);
    return true;
  }
  if (
    button.hasAttribute("data-sheet-add") ||
    button.hasAttribute("data-sheet-cart")
  ) {
    if (button.hasAttribute("data-sheet-add"))
      add(p.id, Number(dialog.querySelector("output").value));
    dialog.close();
    go("cart");
    return true;
  }
  return false;
}
function updateSheet(dialog, p, count, max) {
  dialog.querySelector("output").value = count;
  dialog.querySelector('[data-sheet-step="-1"]').disabled = count <= 1;
  dialog.querySelector('[data-sheet-step="1"]').disabled = count >= max;
  dialog.querySelector(".sheet-total b").textContent = money(p.price * count);
}
