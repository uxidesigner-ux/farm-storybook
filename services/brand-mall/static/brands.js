import { customPack } from "./shared.js";
import {
  db,
  esc,
  productPhoto,
  featuredSku,
  link,
  icon,
  money,
  sku,
} from "./shared.js";

export const stores = {
  gounbat: {
    lead: featuredSku.gounbat,
    title: "겹겹이 고른<br>버터헤드레터스",
    intro: "겹친 잎 사이의 눌림까지 한 포기씩 살펴봅니다.",
    shelf: "이번 주 선별 채소",
    caption: "채소마다 어디를 살펴 고르는지, 한 팩에 얼마나 담는지 알려드려요.",
    order: ["butterhead", "tomato", "rocket", "tablebox"],
    notes: "선별 노트",
    editorial: "손에서 상자로,<br>고운밭의 선별",
    editorialAlt: "손으로 버터헤드레터스의 겉잎을 살피는 모습과 옆에 펼쳐 둔 고운밭 포장",
    editorialCaption: "잎이 겹친 곳까지 살펴보고, 고른 버터헤드레터스를 한 포기씩 담아요.",
    text: "크림색 띠지와 초록 심벌로 원물을 표시합니다.",
  },
  onari: {
    lead: featuredSku.onari,
    title: "오늘은 한 줌,<br>내일은 샐러드",
    intro:
      "대추방울토마토는 먹을 만큼만 씻어요. 오늘 간식으로 덜고, 남은 건 내일 샐러드로 즐겨요.",
    shelf: "한 끼씩 나누는 채소",
    caption: "평소 먹는 양을 떠올리며 한 팩의 분량을 비교하세요.",
    order: ["tomato", "rocket", "butterhead", "tablebox"],
    notes: "주방 노트",
    editorial: "상자를 열면<br>한 끼가 보입니다",
    editorialProduct: "tablebox",
    editorialAlt: "열린 오나리 상자의 넓은 칸에 담긴 대추방울토마토와 옆 칸의 루꼴라",
    editorialCaption: "대추방울토마토 1.5 kg과 루꼴라 50 g을 따로 담았어요. 먹을 만큼씩 덜어 한 접시에 올려 보세요.",
    text: "재료 그림과 오나리 심벌을 넣은 종이 라벨을 사용합니다.",
  },
  hecale: {
    lead: featuredSku.hecale,
    title: "토마토와 루꼴라로<br>차리는 한 접시",
    intro:
      "반으로 가른 토마토에 루꼴라를 얹어 보세요. 상자에 담긴 두 재료로 손님상을 시작해요.",
    shelf: "함께 내는 한 접시",
    caption: "한 상자의 구성과 접시에 올릴 재료를 확인하세요.",
    order: ["tablebox", "rocket", "tomato", "butterhead"],
    notes: "상차림 노트",
    editorial: "식탁에 닿기 전,<br>상자를 여는 순간",
    editorialAlt: "식탁 위에 열린 헤칼레 상자와 두 칸에 나눠 담긴 대추방울토마토와 루꼴라",
    editorialCaption: "한쪽에는 대추방울토마토 1.5 kg, 다른 쪽에는 루꼴라 50 g을 담았어요.",
    text: "버건디와 아이보리로 구성한 선물 포장입니다.",
  },
  ersa: {
    lead: featuredSku.ersa,
    title: "깊게 갈라진 잎,<br>알싸한 루꼴라",
    intro:
      "잎 가장자리를 따라가 보세요. 가늘게 갈라진 잎을 씹으면 후추를 닮은 향이 올라와요.",
    shelf: "잎과 줄기를 가까이",
    caption:
      "결이 도드라진 줄기부터 겹겹이 포개진 잎까지, 생김새와 식감으로 고르세요.",
    order: ["rocket", "butterhead", "tomato", "tablebox"],
    notes: "배치 기록",
    editorial: "포장 너머로<br>잎을 봅니다",
    editorialAlt: "에르사의 투명한 포장 너머로 가늘게 갈라진 루꼴라 잎과 줄기가 보이는 모습",
    editorialCaption: "투명한 봉투 사이로 루꼴라 잎의 갈라진 가장자리와 가느다란 줄기를 살펴보세요.",
    text: "흰 라벨 옆 투명한 포장으로 원물의 모양과 색이 보입니다.",
  },
};
export const experience = () => stores[db.catalog.config.theme];
export const recorded = (p) =>
  [
    p.harvestDate ? "수확 " + p.harvestDate : "수확일 미등록",
    p.packDate ? "포장 " + p.packDate : "포장일 미등록",
  ].join(" · ");
export function signatureHero(slide, pager) {
  const p = sku(slide.id), key = db.catalog.config.theme;
  const changed = p.id === "tablebox" && (!p.contents?.length || customPack(p) || p.photo.startsWith("mix:"));
  const stillLife = key === "ersa";
  const stem = "/assets/" + (stillLife ? "stilllife-" : "home-") + key + "-" + p.id;
  const widths = stillLife ? [480, 800, 1200] : [960, 1440, 2160];
  const sizes = stillLife ? "(max-width: 1440px) 48vw, 680px" : "100vw";
  const image = changed ? productPhoto(p, { big: true, priority: true }) :
    `<picture><source media="(max-width: 700px)" srcset="${stem}-mobile.webp"><img src="${stem}-${widths[1]}.webp" srcset="${widths.map(w => stem + "-" + w + ".webp " + w + "w").join(", ")}" sizes="${sizes}" width="${widths[2]}" height="${stillLife ? 800 : 720}" alt="${esc(p.name)} · ${esc(p.composition)}" fetchpriority="high"></picture>`;
  return `<div class="hero brandcover cover-${key}${changed ? " campaign-mix" : ""}">
    <div class="coverphoto">${image}</div>
    <div class="wide campaign-layout"><div class="covercopy"><h1>${changed ? esc(p.name) : slide.title}</h1><p>${esc(changed ? p.composition : slide.copy)}</p><div class="coveroffer">${esc(p.weight)} · ${money(p.price)}</div>${link("item/" + p.id, "상품 살펴보기 " + icon("arrow", 15), "btn primary")}</div>${pager}</div>
  </div>`;
}
export function storeDirectory() {
  return `<section class="wide store-directory"><h1>브랜드 상점</h1><div class="directorygrid">${Object.entries(
    stores,
  )
    .map(
      ([key, s]) =>
        `<a href="/stores/${key}/"><div class="directoryphoto">${productPhoto(sku(s.lead), { brand: key, big: true, campaign: true, decorative: true })}</div><div><img src="/assets/${key}.png" alt="${db.catalog.themes[key][0]}"><p>${db.catalog.themes[key][4]}</p><span>상점 둘러보기 ${icon("arrow", 16)}</span></div></a>`,
    )
    .join("")}</div></section>`;
}
export function reading(p) {
  const key = db.catalog.config.theme;
  if (key === "onari")
    return [
      ["한 번에 쓰는 분량", p.portion],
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
