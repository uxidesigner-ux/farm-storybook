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
  romaine: [
    "잎 한 장씩 펼쳐 딥을 올리니 손으로 집기 편했어요.",
    "샌드위치에 흰 잎맥째 넣으니 한입에 아삭하게 씹혀요.",
    "한 번에 씻을 만큼만 떼어 다음 끼니 분량을 남겼어요.",
  ],
  spinach: [
    "마늘을 먼저 볶고 여린 잎을 마지막에 넣었어요.",
    "볶고 나니 부피가 줄어서 달걀 옆에 놓기 알맞았어요.",
    "줄기가 가늘어서 먹을 만큼 다듬는 데 손이 많이 가지 않았어요.",
  ],
  kale: [
    "가운데 잎맥을 덜어 내니 손으로 찢기 쉬웠어요.",
    "레몬즙을 곁들여 버무리니 주름 사이로 드레싱이 배었어요.",
    "잎은 샐러드로, 덜어 둔 줄기는 잘게 썰어 볶았어요.",
  ],
  pakchoi: [
    "반으로 가른 단면을 먼저 구웠더니 접시에 올리기 예뻤어요.",
    "잎보다 밑동이 아삭해서 한입에 같이 먹기 좋았어요.",
    "밑동 사이를 살짝 벌려 씻으니 안쪽까지 헹구기 편했어요.",
  ],
  pepper: [
    "씨를 빼고 반쪽씩 구우니 곁들임 한 접시가 됐어요.",
    "색을 섞어 도시락에 담으니 다른 반찬과도 잘 어울렸어요.",
    "남은 파프리카는 썰지 않고 두었다가 다음날 간식으로 먹었어요.",
  ],
  cucumber: [
    "둥글게 썰어 식초와 깨를 섞으니 금방 한 접시가 됐어요.",
    "먹기 직전에 무치니 물이 많이 생기지 않았어요.",
    "가늘어서 길게 잘라 스틱으로 먹기도 편했어요.",
  ],
  basil: [
    "토마토와 치즈 사이에 바질을 끼워 한 접시를 만들었어요.",
    "잎을 먹기 직전에 찢으니 향을 바로 느낄 수 있었어요.",
    "작은 잎은 통째로, 큰 잎은 나눠 쓰니 한입 크기가 맞았어요.",
  ],
  celery: [
    "줄기 홈을 씻고 비슷한 길이로 잘라 컵에 세웠어요.",
    "질긴 섬유만 살짝 걷어내니 스틱으로 먹기 편했어요.",
    "요거트 딥을 곁들이니 차가운 줄기의 아삭함이 잘 느껴졌어요.",
  ],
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
const brandPromises = {
  gounbat: [
    [
      "겉에서 안쪽까지",
      "잎이 겹친 곳과 열매가 맞닿은 자리를 살펴요. 무엇을 확인하는지 상품마다 적었어요.",
    ],
    [
      "중량으로 고르는 한 팩",
      "크기가 다른 채소도 팩당 표시 중량으로 비교할 수 있어요.",
    ],
    ["보내는 날을 먼저", "예상 출고일과 예약 마감을 주문 전에 확인하세요."],
    [
      "고른 구성 그대로",
      "품절이 생기면 바꿀 품목과 수량을 먼저 보여드려요. 고객이 승인한 뒤 농가에 발주해요.",
    ],
    [
      "선별 기록을 상자 안에",
      "포장한 품목과 수량을 동봉 노트에서 다시 확인할 수 있어요.",
    ],
  ],
  onari: [
    [
      "한 팩을 몇 번에 쓸까요",
      "한 끼에 덜어 쓸 양을 예로 들어요. 우리 집 식사량에 맞춰 나눠 보세요.",
    ],
    [
      "도마 앞에서 바로",
      "씻기부터 자르기까지, 재료마다 필요한 손질을 짧게 적어요.",
    ],
    ["남은 분량까지", "오늘 쓰고 남긴 잎과 열매를 어떻게 보관할지 알려드려요."],
    [
      "식단이 달라질 때",
      "품절된 재료 대신 쓸 품목과 수량을 직접 골라 승인할 수 있어요.",
    ],
    [
      "내가 고른 재료 확인",
      "상자를 열 때 동봉 노트와 팩 수를 맞춰 보세요. 주문 조회에서도 같은 구성을 볼 수 있어요.",
    ],
  ],
  hecale: [
    [
      "한 접시의 시작",
      "어떤 재료를 함께 놓으면 좋을지 접시에 담는 순서로 제안해요.",
    ],
    [
      "상자에 담긴 것",
      "받는 분이 한눈에 알도록 채소 이름과 팩 수를 따로 표시해요.",
    ],
    [
      "곁들일 것은 따로",
      "상자 속 채소와 집에서 더할 치즈·오일 같은 재료를 레시피에서 구분해요.",
    ],
    [
      "손님상 재료가 바뀔 때",
      "대체 재료와 수량, 차액을 확인하고 받을 구성을 직접 승인하세요.",
    ],
    [
      "상자를 여는 순간",
      "동봉 노트를 펼치면 승인한 구성과 실제 포장 수량을 대조할 수 있어요.",
    ],
  ],
  ersa: [
    [
      "잎맥에서 줄기까지",
      "눈으로 구별할 수 있는 모양과 씹을 때의 식감을 적어요.",
    ],
    [
      "한 팩의 기록",
      "품목과 중량 옆에 묶음 번호를 남겨 어느 재료의 기록인지 찾기 쉽게 해요.",
    ],
    ["기록한 날짜만", "수확일과 포장일은 농가 기록이 있는 경우에 표시해요."],
    [
      "달라진 구성의 기록",
      "원래 상품과 승인한 상품의 품목·수량을 주문에서 함께 확인할 수 있어요.",
    ],
    [
      "상자 안팎의 같은 기록",
      "동봉 노트와 주문 조회가 같은 포장 기록을 사용해요.",
    ],
  ],
};
export function whyBrand() {
  const [label, latin] = theme();
  const marks = ["leaf", "box", "clock", "check", "book"];
  const points = brandPromises[db.catalog.config.theme].map(
    ([title, body], i) => [marks[i], title, body],
  );
  return `<section id="brandWhy" aria-label="${esc(label)}의 상품 운영 기준"><h2>WHY ${esc(latin)}</h2><div class="why-grid">${points.map(([ico, t, v]) => `<section>${icon(ico, 34)}<h3>${esc(t)}</h3><p>${esc(v)}</p></section>`).join("")}</div></section>`;
}
const dates = ["2026.11.30", "2026.11.28", "2026.11.26"],
  authors = ["민**", "서**", "유**"];
function storyPhoto(p, i, big = false) {
  if (i === 0 || (p.id === "tablebox" && p.photo.startsWith("mix:")))
    return productPhoto(p, { big, decorative: false });
  return photo(
    i === 1 ? p.photo : serving[p.id] || p.id + "-dish",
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
