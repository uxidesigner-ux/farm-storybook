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
    title: "부드러운 샐러드용<br>버터헤드레터스",
    intro: "넓은 겉잎은 샌드위치에, 여린 속잎은 샐러드에 잘 어울려요.",
    shelf: "이번 주 선별 채소",
    caption: "샐러드용 잎채소부터 볶음용 채소까지",
    campaigns: {
      rocket: ["곁들임 채소로 좋은<br>루꼴라", "구운 닭고기나 달걀에 잘 어울리는 쌉싸름한 잎채소예요."],
      tomato: ["한입에 먹기 좋은<br>대추방울토마토", "간식으로는 통째로, 샐러드에는 반으로 잘라 먹기 좋아요."],
      tablebox: ["샐러드 채소 두 가지를<br>한 상자에", "대추방울토마토와 루꼴라를 한 상자에 따로 담았어요."],
    },
    order: ["butterhead", "tomato", "rocket", "tablebox"],
    notes: "선별 노트",
    editorial: "고운밭의 버터헤드<br>선별 기준",
    editorialAlt: "손으로 버터헤드레터스의 겉잎을 살피는 모습과 옆에 펼쳐 둔 고운밭 포장",
    editorialCaption: "버터헤드레터스의 선별 기준은 잎의 눌림과 마른 정도예요.",
    text: "크림색 띠지와 초록 심벌로 원물을 표시합니다.",
  },
  onari: {
    lead: featuredSku.onari,
    title: "간식으로 즐기는<br>대추방울토마토",
    intro:
      "한입에 먹기 좋은 크기예요. 반으로 잘라 달걀과 함께 볶아도 좋아요.",
    shelf: "한 끼에 쓰기 좋은 채소",
    caption: "아침 토스트와 도시락에 곁들이기 좋은 재료",
    campaigns: {
      rocket: ["아침 토스트에<br>루꼴라 한 줌", "따뜻한 달걀 토스트에 생으로 얹으면 알싸한 향이 더해져요."],
      butterhead: ["샌드위치에 좋은<br>버터헤드레터스", "잎이 넓고 부드러워 빵 사이에 한 장씩 넣기 편해요."],
      tablebox: ["한 끼 샐러드 재료,<br>토마토와 루꼴라", "두 재료를 따로 담아 먹을 만큼만 덜어 쓰기 좋아요."],
    },
    order: ["tomato", "rocket", "butterhead", "tablebox"],
    notes: "주방 노트",
    editorial: "토마토와 루꼴라로<br>만드는 샐러드",
    editorialProduct: "tablebox",
    editorialAlt: "열린 오나리 상자의 넓은 칸에 담긴 대추방울토마토와 옆 칸의 루꼴라",
    editorialCaption: "토마토와 루꼴라를 따로 포장해 한 끼에 쓸 만큼 덜기 편해요.",
    text: "재료 그림과 오나리 심벌을 넣은 종이 라벨을 사용합니다.",
  },
  hecale: {
    lead: featuredSku.hecale,
    title: "샐러드를 위한<br>토마토와 루꼴라 상자",
    intro:
      "대추방울토마토와 루꼴라를 한 상자에 담았어요. 올리브유만 더해도 간단한 식전 샐러드가 돼요.",
    shelf: "손님상에 어울리는 채소",
    caption: "식전 샐러드와 구이 곁들임으로 즐기는 채소",
    campaigns: {
      rocket: ["스테이크에 곁들이는<br>루꼴라", "올리브유에 가볍게 버무리면 고기 요리에 어울리는 곁들임이 돼요."],
      tomato: ["카프레제에 어울리는<br>대추방울토마토", "반으로 자른 토마토에 모차렐라와 바질을 더해 차가운 전채로 즐겨요."],
      butterhead: ["식전 샐러드용<br>버터헤드레터스", "작은 속잎을 접시에 담고 드레싱을 살짝 두르면 부드러운 샐러드가 돼요."],
    },
    order: ["tablebox", "rocket", "tomato", "butterhead"],
    notes: "상차림 노트",
    editorial: "두 사람을 위한<br>샐러드 레시피",
    editorialAlt: "식탁 위에 열린 헤칼레 상자와 두 칸에 나눠 담긴 대추방울토마토와 루꼴라",
    editorialCaption: "대추방울토마토와 루꼴라에 레몬즙과 올리브유를 곁들이는 10분 레시피예요.",
    text: "버건디와 아이보리로 구성한 선물 포장입니다.",
  },
  ersa: {
    lead: featuredSku.ersa,
    title: "알싸한 풍미의<br>루꼴라",
    intro:
      "갓 구운 피자나 달걀 샌드위치에 한 줌씩 곁들이기 좋아요.",
    shelf: "샐러드와 구이용 채소",
    caption:
      "아삭한 잎채소부터 구우면 단맛이 도는 파프리카까지",
    campaigns: {
      butterhead: ["부드러운 잎채소,<br>버터헤드레터스", "가볍게 버무리는 오일 드레싱과 잘 어울려요."],
      tomato: ["과즙 가득한<br>대추방울토마토", "한입 크기의 토마토예요. 그대로 먹거나 파스타에 가볍게 볶아 넣기 좋아요."],
      tablebox: ["토마토와 루꼴라<br>샐러드 상자", "달큰한 토마토와 알싸한 루꼴라를 함께 담은 채소 구성이에요."],
    },
    order: ["rocket", "butterhead", "tomato", "tablebox"],
    notes: "배치 기록",
    editorial: "루꼴라 한 팩의<br>수확·포장 기록",
    editorialAlt: "에르사의 투명한 포장 너머로 가늘게 갈라진 루꼴라 잎과 줄기가 보이는 모습",
    editorialCaption: "루꼴라 한 팩의 구성과 보관법, 수확일과 포장일의 등록 여부를 확인할 수 있어요.",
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
      ["선별 기준", p.criterion],
    ];
  return [];
}
export function brandGuide(p) {
  const rows = reading(p);
  return rows.length
    ? `<section class="brandguide"><h2>${experience().notes}</h2><dl>${rows.map(([label, value]) => `<div><dt>${label}</dt><dd>${esc(value)}</dd></div>`).join("")}</dl></section>`
    : "";
}
