import {
  db,
  esc,
  icon,
  money,

  productPhoto,
  purchaseAllowance,
  packDescription,
  customPack,
  saleUnit,
  theme,
  storageKey,
} from "./shared.js";

import { communityNotes } from "./community-notes.js";

const authors = ["민**", "서**", "유**"];
const dates = ["2026.11.30", "2026.11.28", "2026.11.26"];
const roles = ["pack", "raw", "dish"];
const labels = ["받은 포장", "꺼낸 원물", "한 끼 활용"];
const brandKey = () => db.catalog.config.theme;
const changedBox = (p) =>
  p.id === "tablebox" && (customPack(p) || !p.contents?.length || p.photo.startsWith("mix:"));

function packObservation(p, brand) {
  if (p.id === "tablebox") return {
    gounbat: "크림색 띠지를 풀고 두 칸을 살폈어요. 토마토를 덜 때 옆 칸의 루꼴라는 그대로 둘 수 있었어요.",
    onari: "크라프트 상자 뚜껑을 열자 토마토와 루꼴라가 따로 보였어요. 한 끼에 쓸 몫만 꺼냈어요.",
    hecale: "포장을 열고 대추방울토마토와 루꼴라를 따로 꺼냈어요. 손님상에 낼 만큼만 덜고 남은 건 나눠 보관했어요.",
    ersa: "흰 라벨 곁으로 두 칸이 보여서 토마토와 루꼴라를 열기 전에 구별할 수 있었어요.",
  }[brand];
  const packed = {
    gounbat: "초록 심벌이 있는 크림색 띠지를 먼저 봤어요.",
    onari: "종이 라벨의 재료 그림을 보고 냉장고에서 찾았어요.",
    hecale: "버건디 띠 옆으로 원물이 보여서 열기 전에 한 번 살폈어요.",
    ersa: "흰 라벨 옆 투명한 부분으로 원물 색이 그대로 보였어요.",
  };
  return packed[brand] + " " + p.name + " " + p.weight + " 한 팩을 꺼내 놓으니 오늘 쓸 양을 가늠하기 좋았어요.";
}
function whyPoints(p, changed) {
  const current = [p.name, p.weight].join(" · ");
  const name = brandKey();
  const ingredient = changed ? p.composition : communityNotes[p.id].raw;
  const dish = changed ? "현재 구성에 맞춰 원물을 나눠 써 보세요." : communityNotes[p.id].dish + "에 쓸 분량과 따로 준비할 재료를 레시피에서 확인하세요.";
  const brandPoints = {
    gounbat: [
      ["무엇을 보고 고르나요", changed ? "이번 구성표에 적힌 품목을 하나씩 꺼내 상태를 확인하세요." : p.criterion],
      ["한 팩의 기준", current + ". 구성표에서 팩당 중량과 수량을 확인하세요."],
      ["받고 나서 살필 곳", changed ? p.composition : ingredient + ". 포장을 열어 원물 상태를 하나씩 살펴보세요."],
    ],
    onari: [
      ["한 끼에 쓸 분량", p.portion + ". 식사량에 맞춰 먼저 덜어 보세요."],
      ["도마 앞에서", changed ? "먹을 양을 품목마다 따로 덜어 씻어 주세요." : p.prepTime + "부터 시작해 보세요."],
      ["오늘 차릴 한 접시", dish],
    ],
    hecale: [
      ["접시에 담는 순서", dish],
      ["상자에서 꺼낼 재료", p.composition + ". 포장을 열 때 구성표와 맞춰 보세요."],
      ["곁들임 재료", "레시피의 ‘이 상품에서’와 ‘따로 준비’를 나눠 표시했어요. 접시에 더할 재료만 준비하세요."],
    ],
    ersa: [
      ["색과 모양을 먼저", ingredient + ". 흰 배경에서 원물의 윤곽을 살펴보세요."],
      ["팩마다 남긴 기록", "배치 " + p.batch + " · " + current + ". 품목별 배치는 구성표에서 확인하세요."],
      ["기록된 날짜", p.harvestDate ? "이 상품의 수확 기록은 " + p.harvestDate + "입니다." : "아직 등록된 수확일이 없어요. 확인된 날짜만 상품 정보에 표시해요."],
    ],
  };
  return [...brandPoints[name],
    ["품절로 구성이 바뀌면", "대체할 품목·수량·차액을 확인하고 직접 승인할 수 있어요."],
    ["받은 구성 다시 확인", "주문 조회와 동봉 노트에서 승인한 품목과 포장 수량을 맞춰 보세요."],
  ];
}
export function whyBrand(p) {
  const [label, latin] = theme();
  const marks = ["leaf", "box", "book", "check", "clock"];
  const points = whyPoints(p, changedBox(p));
  return `<section id="brandWhy" aria-label="${esc(label)}의 상품 운영 기준"><h2>WHY ${esc(latin)}</h2><p class="why-product">${esc(p.name)} · ${esc(p.weight)}</p><div class="why-grid">${points.map(([title, body], i) => `<section>${icon(marks[i], 30)}<h3>${esc(title)}</h3><p>${esc(body)}</p></section>`).join("")}</div></section>`;
}
function samplesFor(p) {
  if (changedBox(p)) return [
    "주문 조회에 적힌 구성과 각 팩을 맞춰 봤어요. 이번 구성은 " + p.composition + "예요.",
    "같은 재료가 여러 팩이면 먼저 쓸 팩만 열었어요. 나머지는 품목별로 따로 보관했어요.",
    "동봉 노트에 적힌 수량을 보고 한 끼에 쓸 양을 각각 덜었어요.",
  ];
  const note = communityNotes[p.id][brandKey()];
  return [packObservation(p, brandKey()), note[0], note[1]];
}
function reviewPhoto(p, i, big = false) {
  if (changedBox(p)) return productPhoto(p, { big });
  const src = "/assets/review-" + brandKey() + "-" + p.id + "-" + roles[i] + "-";
  const note = communityNotes[p.id];
  const description = [p.name + " 포장", note.raw, note.dish][i];
  return `<img class="ph" src="${src}180.webp" srcset="${src}180.webp 180w, ${src}720.webp 720w" sizes="${big ? '(max-width: 640px) 96vw, 580px' : '120px'}" width="720" height="720" alt="${esc(theme()[0] + ' · ' + description)}" loading="lazy">`;
}
function voteKey(p, i) {
  return storageKey("sample-help-" + p.id + "-" + i);
}
function votes(p, i) {
  const mine = localStorage.getItem(voteKey(p, i)) === "1";
  return { mine, n: [2, 4, 1][i] + Number(mine) };
}
export function reviewRows(p, sort = "recent") {
  const samples = samplesFor(p);
  const order = [0, 1, 2];
  if (sort === "helpful") order.sort((a, b) => votes(p, b).n - votes(p, a).n);
  return order.map(i => {
    const { mine, n } = votes(p, i);
    const hasPhoto = !changedBox(p) || i === 0;
    return `<article class="sample-review"><div class="review-author"><b>${authors[i]}</b></div><div class="review-content"><small>${esc(theme()[0])} · ${esc(p.name)} ${esc(p.weight)}</small><p>${esc(samples[i])}</p>${hasPhoto ? `<button class="review-photo" type="button" data-review-photo="${i}" aria-label="${labels[i]} 후기 사진 크게 보기">${reviewPhoto(p,i)}</button>` : ""}<div class="review-foot"><time>${dates[i]}</time><button type="button" data-helpful="${i}" aria-pressed="${mine}">도움돼요 ${n}</button></div></div></article>`;
  }).join("");
}
export function sampleReviews(p) {
  const indices = changedBox(p) ? [0] : [0, 1, 2];
  return `<p class="community-hint">샘플 후기 3건 · ${changedBox(p) ? "구성품 포장 사진" : "포장부터 한 끼 활용까지"}</p><div class="review-strip" role="group" aria-label="사진 후기">${indices.map(i => `<button class="review-photo" type="button" data-review-photo="${i}" aria-label="${labels[i]} 후기 크게 보기">${reviewPhoto(p,i)}<span>${labels[i]}</span></button>`).join("")}</div><div class="review-toolbar"><strong>후기 3건</strong><label>정렬 <select data-review-sort><option value="recent">최근등록순</option><option value="helpful">도움순</option></select></label></div><div class="sample-reviews">${reviewRows(p)}</div>`;
}
function inquiryData(p) {
  const brand = brandKey();
  const changed = changedBox(p);
  const note = communityNotes[p.id][brand];
  const unit = saleUnit(p.id);
  const productQ = changed
    ? ["바뀐 상자에는 무엇이 들어 있나요?", "현재 선택할 수 있는 품목과 팩 수를 알고 싶어요.", "현재 구성은 " + p.composition + "입니다. 구성표에 품목별 중량과 팩 수를 표시했어요."]
    : [note[2], {
        gounbat: p.name + " 구매 전, 받아서 살펴볼 점을 알고 싶어요.",
        onari: "레시피를 보고 집에서 만들어 보려고 해요. " + p.name + " 손질이 처음이에요.",
        hecale: "상차림 사진을 보고 " + p.name + " 주문을 생각하고 있어요.",
        ersa: p.name + " 원물 사진에서 본 특징을 실제 상품에서도 확인하고 싶어요.",
      }[brand], note[3]];
  const second = {
    gounbat: ["받은 뒤 어디부터 살펴볼까요?", "포장을 열고 남은 분량을 어떻게 보관하면 좋을까요?", p.storage],
    onari: ["한 " + unit + "을 어떻게 나눠 쓸까요?", "한 번에 조리할 분량을 정하고 싶어요.", p.composition + ". " + p.portion + " 정도로 나눠 쓰되, 한 번에 먹을 만큼 덜어 보세요."],
    hecale: ["한 " + unit + "의 실제 판매 구성은요?", "접시에 담긴 것 중 배송되는 품목을 확인하고 싶어요.", "판매 구성은 " + p.composition + "입니다. 레시피의 ‘따로 준비’에 적힌 재료는 별도로 준비해 주세요."],
    ersa: ["포장할 때의 기록은 어디 있나요?", "이 상품의 중량과 배치 번호를 보고 싶어요.", p.name + " · " + p.weight + " · 배치 " + p.batch + ". 구성표에서 품목별 배치와 수량을 확인하세요."],
  }[brand];
  const pending = {
    gounbat: "이번 출고분의 선별 기록도 볼 수 있을까요?",
    onari: "다음 출고 때도 같은 분량으로 주문할 수 있나요?",
    hecale: "다음 주에도 지금 본 포장으로 받을 수 있나요?",
    ersa: "다음 수확분의 배치 번호는 언제 정해지나요?",
  }[brand];
  return [productQ, second, [pending, p.name + " 다음 출고분에 대해 문의드려요.", ""]];
}
export function sampleInquiries(p) {
  return `<div class="question-table"><div class="question-head"><b>제목</b><span>작성자</span><span>작성일</span><span>답변상태</span></div>${inquiryData(p).map(([t,q,a],i) => `<details class="sample-inquiry"><summary><b>${esc(t)}</b><span>${authors[i]}</span><time>${dates[i]}</time><strong>${a ? "답변완료" : "답변대기"}</strong></summary><div class="qa-thread"><p><b>질문</b> ${esc(q)}</p>${a ? `<p class="sample-answer"><b>${esc(theme()[0])} 답변</b> ${esc(a)}</p>` : "<small>아직 등록된 답변이 없습니다.</small>"}</div></details>`).join("")}</div>`;
}
function openSamplePhoto(dialog,p,i) {
  const multiple = !changedBox(p);
  dialog.dataset.photoIndex = String(i);
  const nav = multiple ? `<nav class="review-pager" aria-label="후기 사진 넘기기"><button type="button" data-review-step="-1">이전 후기</button><span>${i+1} / 3</span><button type="button" data-review-step="1">다음 후기</button></nav>` : "";
  dialog.innerHTML = `<header><h2 id="dialogTitle">${labels[i]} · 포토 후기</h2><button data-dialog-close aria-label="닫기">${icon("close")}</button></header><div class="review-enlarged">${reviewPhoto(p,i,true)}</div><p>${esc(samplesFor(p)[i])}</p><small>${esc(theme()[0])} · ${esc(p.name)} · 샘플 후기 · ${authors[i]}</small>${nav}`;
  if (!dialog.open) dialog.showModal();
}

export function communityAction(button, p) {
  const dialog = document.getElementById("itemDialog");
  if (button.hasAttribute("data-dialog-close")) {
    dialog.close();
    return true;
  }
  if (button.hasAttribute("data-review-photo")) {
    openSamplePhoto(dialog, p, Number(button.dataset.reviewPhoto));
    return true;
  }
  if (button.hasAttribute("data-review-step")) {
    const step = Number(button.dataset.reviewStep);
    openSamplePhoto(dialog, p, (Number(dialog.dataset.photoIndex) + step + 3) % 3);
    dialog.querySelector('[data-review-step="' + step + '"]').focus();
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
