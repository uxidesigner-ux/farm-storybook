import { db, esc, photo, link, icon, money, sku } from "./shared.js";

export const stores = {
  gounbat: {
    hero: "gounbat-cover",
    lead: "butterhead",
    title: "겹겹이 고른<br>버터헤드레터스",
    intro: "겹친 잎 사이의 눌림까지 한 포기씩 살펴봅니다.",
    shelf: "이번 주 선별 채소",
    caption: "쓰임과 중량을 보고 식탁에 맞는 원물을 고르세요.",
    order: ["butterhead", "tomato", "rocket", "tablebox"],
    notes: "선별 노트",
    editorial: "손에서 상자로,<br>고운밭의 선별",
    text: "채소의 모양에 맞춰 띠지와 트레이를 고르는 고운밭의 포장 시안입니다.",
    still: "gounbat-parcel",
  },
  onari: {
    hero: "onari-cover",
    lead: "tomato",
    title: "오늘의 식탁에<br>토마토 한 줌",
    intro: "간식에서 샐러드까지, 한 팩으로 나누어 쓰는 대추방울토마토.",
    shelf: "한 끼씩 나누는 채소",
    caption: "평소 먹는 양을 떠올리며 한 팩의 분량을 비교하세요.",
    order: ["tomato", "rocket", "butterhead", "tablebox"],
    notes: "주방 노트",
    editorial: "상자를 열면<br>한 끼가 보입니다",
    text: "토마토 봉투와 재료별 칸을 둔 오나리의 포장 시안을 만나보세요.",
    still: "onari-parcel",
  },
  hecale: {
    hero: "hecale-cover",
    lead: "tablebox",
    title: "한 사람을 위한<br>두 가지 채소",
    intro: "토마토와 루꼴라를 한 접시에. 받는 분을 생각하며 준비하는 식탁.",
    shelf: "함께 내는 한 접시",
    caption: "한 상자의 구성과 접시에 올릴 재료를 확인하세요.",
    order: ["tablebox", "rocket", "tomato", "butterhead"],
    notes: "상차림 노트",
    editorial: "식탁에 닿기 전,<br>상자를 여는 순간",
    text: "버건디 패키지와 동봉 카드로 구성한 헤칼레의 포장 디자인입니다.",
    still: "hecale-parcel",
  },
  ersa: {
    hero: "ersa-cover",
    lead: "rocket",
    title: "잎의 결로 읽는<br>루꼴라",
    intro: "잎의 모양과 줄기를 가까이 보고, 원물의 배치 기록을 확인하세요.",
    shelf: "원물 관찰 목록",
    caption: "중량과 배치를 살펴보고 원하는 채소를 고르세요.",
    order: ["rocket", "butterhead", "tomato", "tablebox"],
    notes: "배치 기록",
    editorial: "포장 너머로<br>잎을 봅니다",
    text: "원물이 보이는 투명 포장과 이름·유형을 담은 에르사의 라벨 시안입니다.",
    still: "ersa-parcel",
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
  const customBox = p.photo.startsWith("mix:");
  return `<div class="hero brandcover cover-${key}"><div class="coverphoto">${photo(s.hero, p.name + " 브랜드 연출 시안", true, true)}</div><div class="covercopy"><h1>${customBox ? esc(p.name) : s.title}</h1><p>${customBox ? esc(p.composition) : s.intro}</p><div class="coveroffer">${esc(p.weight)} · ${money(p.price)}</div>${link("item/" + p.id, "상품 살펴보기 " + icon("arrow", 17), "btn primary")}</div></div><div class="herocap"><span>${key === "onari" ? esc(p.prepTime) : key === "ersa" ? esc(p.batch) + " · " + recorded(p) : esc(p.use)}</span><span>포트폴리오 · AI 연출</span></div>`;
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
      ["개봉 후 보관", p.storage],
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
