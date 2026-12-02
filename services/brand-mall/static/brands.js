import { db, esc, photo, link, icon, money, sku } from "./shared.js";

export const stores = {
  gounbat: {
    hero: "orchard",
    lead: "mandarin",
    title: "겨울의 첫맛,<br>온주밀감",
    intro: "한 알씩 살펴 고른 이번 주의 상자.",
    shelf: "이번 수확",
    caption: "어떻게 먹을지 생각하며 고른 겨울 감귤 네 가지.",
    order: ["mandarin", "orange", "lemon", "duo"],
    notes: "선별 노트",
    editorial: "한 상자에 담긴<br>선별의 기준",
    text: "어떤 열매를 남기고, 어떤 열매를 골라내는지. 이번 원물의 기록을 펼쳐보세요.",
    still: "slice",
  },
  onari: {
    hero: "prep",
    lead: "lemon",
    title: "오늘의 한 끼,<br>레몬 한 방울",
    intro:
      "즙을 짜서 드레싱에, 남은 조각은 따뜻한 차에. 두 사람이 먹기 좋은 분량을 골라 보세요.",
    shelf: "우리 집에서 먹을 만큼",
    caption: "한 끼 분량과 손질 시간을 보고 고르세요.",
    order: ["lemon", "mandarin", "orange", "duo"],
    notes: "주방 노트",
    editorial: "마지막 한 알까지<br>쓰는 방법",
    text: "한 번에 먹을 양을 정하고 나머지는 따로 보관하세요. 상자별 분량과 손질법을 담았습니다.",
    still: "bowl",
  },
  hecale: {
    hero: "mandarin",
    lead: "mandarin",
    title: "손님을 위한<br>겨울 과일 한 접시",
    intro:
      "식사를 마친 자리에 온주밀감을 냅니다. 한 알씩 나누기 좋은 겨울의 디저트입니다.",
    shelf: "손님상에 놓을 과일",
    caption: "그대로 내거나 썰어 나누기 좋은 구성을 골랐습니다.",
    order: ["mandarin", "duo", "orange", "lemon"],
    notes: "상차림 노트",
    editorial: "상자를 열고,<br>한 접시를 내기까지",
    text: "받는 분이 먼저 살필 것과 식탁에 내는 방법을 함께 전하세요.",
    still: "plated",
  },
  ersa: {
    hero: "orange",
    lead: "orange",
    title: "단면으로 읽는<br>테이블 오렌지",
    intro:
      "과육의 결, 무게, 배치 기록을 차례로 살펴보세요. 이번 출고분의 정보를 한곳에 모았습니다.",
    shelf: "배치별 원물",
    caption: "구성과 중량을 비교하고 상품별 기록을 열어 보세요.",
    order: ["orange", "lemon", "mandarin", "duo"],
    notes: "배치 기록",
    editorial: "기록과 함께<br>열어 보는 상자",
    text: "원물 배치와 수확·포장 기록을 확인하세요. 등록된 날짜만 표시합니다.",
    still: "slice",
  },
};
export const experience = () => stores[db.catalog.config.theme];
export const recorded = (p) =>
  [
    p.harvestDate ? "수확 " + p.harvestDate : "수확일 미등록",
    p.packDate ? "포장 " + p.packDate : "포장일 미등록",
  ].join(" · ");
export function signatureHero() {
  const s = experience(),
    p = sku(s.lead),
    key = db.catalog.config.theme;
  return `<div class="hero brandcover cover-${key}"><div class="coverphoto">${photo(s.hero, p.name + " 활용 참고 사진", true, true)}</div><div class="covercopy"><h1>${s.title}</h1><p>${s.intro}</p><div class="coveroffer">${esc(p.weight)} · ${money(p.price)}</div>${link("item/" + p.id, "상품 살펴보기 " + icon("arrow", 17), "btn primary")}</div></div><div class="herocap"><span>${key === "onari" ? esc(p.prepTime) : key === "ersa" ? esc(p.batch) + " · " + recorded(p) : esc(p.use)}</span><span>활용 참고 사진</span></div>`;
}
export function storeDirectory() {
  return `<section class="wide store-directory"><h1>브랜드 상점</h1><div class="directorygrid">${Object.entries(
    stores,
  )
    .map(
      ([key, s]) =>
        `<a href="/stores/${key}/"><div class="directoryphoto">${photo(s.hero, "", true)}</div><div><img src="/assets/${key}.png" alt="${db.catalog.themes[key][0]}"><p>${db.catalog.themes[key][4]}</p><span>상점으로 ${icon("arrow", 16)}</span></div></a>`,
    )
    .join("")}</div></section>`;
}
export function reading(p) {
  const key = db.catalog.config.theme;
  if (key === "onari")
    return [
      ["한 상자의 분량", p.portion],
      ["손질하기", p.prepTime],
      ["먹는 방법", p.serve],
    ];
  if (key === "hecale")
    return [
      ["상자를 받으면", p.storage],
      ["접시에 내기", p.serve],
      ["함께 나눌 분량", p.weight + " · " + p.composition],
    ];
  if (key === "ersa")
    return [
      ["원물 배치", p.batch],
      ["수확과 포장", recorded(p)],
      ["관찰할 점", p.criterion],
    ];
  return [];
}
export function brandGuide(p) {
  const rows = reading(p);
  return rows.length
    ? `<section class="brandguide"><h2>${experience().notes}</h2><dl>${rows.map(([label, value]) => `<div><dt>${label}</dt><dd>${esc(value)}</dd></div>`).join("")}</dl></section>`
    : "";
}
