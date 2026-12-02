import { db, esc, fold, customPack, productPhoto, storyPhoto, sku, theme } from "./shared.js";
import { seasonalGuide, shelfLine } from "./seasonal-copy.js";
import { experience } from "./brands.js";

// The recipes are serving suggestions. Pack weights and contents come from the live catalog.
const guides = {
  rocket: {
    title: "따뜻한 한 조각에 얹는 알싸한 잎",
    intro:
      "루꼴라는 씹을 때 올라오는 후추 같은 향이 매력입니다. 치즈나 달걀처럼 부드러운 재료 곁에 조금씩 얹으면 작은 잎 한 줌으로도 접시의 맛이 달라져요.",
    rawAlt: "줄기와 잎의 모양이 보이는 루꼴라 원물",
    points: [
      [
        "잎과 줄기를 함께 보세요",
        "잎의 폭과 갈라진 모양은 포기마다 조금씩 달라요. 한데 겹친 잎을 살짝 펼쳐 물러진 부분과 짓눌린 줄기가 있는지 살펴보세요.",
      ],
      [
        "열을 마지막에 만나게",
        "피자나 토스트를 먼저 굽고 접시에 옮긴 뒤 잎을 얹어보세요. 뜨거운 팬에 오래 두면 잎이 숨을 잃어, 생잎의 향과 식감을 즐길 시간이 짧아져요.",
      ],
    ],
    handling: [
      [
        "받은 날",
        "봉투를 열어 줄기 아래쪽과 겹친 잎을 살핍니다. 물러진 잎은 골라내고 젖은 부분은 마른 키친타월로 가볍게 눌러주세요.",
      ],
      [
        "씻을 때",
        "먹을 분량만 덜어 흐르는 물에 부드럽게 헹구세요. 잎을 비비지 말고 채반에 펼쳐 물기를 뺍니다.",
      ],
      [
        "남은 잎",
        "마른 키친타월을 깐 용기에 잎이 눌리지 않게 담으세요. 타월이 젖으면 갈아주고 냉장 보관하세요.",
      ],
    ],
    recipe: {
      name: "루꼴라 치즈 피자",
      portions: "1인분",
      time: "약 10분",
      amounts: { rocket: 25 },
      pantry: "치즈 피자 1인분, 얇게 간 단단한 치즈 1큰술, 올리브유 1작은술",
      steps: [
        "피자는 포장에 적힌 방법으로 치즈가 녹고 가장자리가 따뜻해질 때까지 데우세요.",
        "씻어 물기를 뺀 루꼴라는 긴 줄기만 먹기 좋은 길이로 나눕니다.",
        "피자를 접시로 옮겨 루꼴라를 올리고, 치즈와 올리브유를 더해 바로 드세요.",
      ],
    },
    questions: [
      [
        "루꼴라 향이 낯설면 어떻게 먹을까요?",
        "처음에는 구운 빵이나 달걀 위에 잎 몇 장만 얹어보세요. 부드러운 잎채소와 섞은 뒤 취향에 맞게 루꼴라 양을 늘려도 좋습니다.",
      ],
      [
        "미리 씻어 두어도 되나요?",
        "먹을 만큼 씻으면 잎에 물기가 오래 머무는 것을 줄일 수 있어요. 이미 씻은 잎은 물기를 충분히 빼서 냉장하고 먼저 사용하세요.",
      ],
    ],
  },
  butterhead: {
    title: "겹친 잎을 한 장씩, 부드러운 한 포기",
    intro:
      "버터헤드레터스는 넓은 잎이 포개져 자라는 상추입니다. 겉잎은 빵 사이를 채우기 좋고, 안쪽의 작은 잎은 그대로 떼어 접시에 올리기 알맞아요.",
    rawAlt: "포개진 버터헤드 잎과 포기 모양",
    points: [
      [
        "바깥에서 안쪽으로",
        "넓은 겉잎은 한입 크기로 찢고 작은 속잎은 모양을 살려보세요. 잎 한 장마다 드레싱이 가볍게 묻어 포크로 집기 쉽습니다.",
      ],
      [
        "포기 수보다 중량으로",
        "같은 중량이어도 잎이 벌어진 정도와 한 포기의 크기는 다를 수 있어요. 구성표의 판매 중량을 기준으로 필요한 양을 골라주세요.",
      ],
    ],
    handling: [
      [
        "받은 날",
        "겉잎 가장자리와 잎 밑동을 확인해 손상된 잎을 떼어냅니다. 남길 부분은 잎이 눌리지 않게 넉넉한 용기에 담으세요.",
      ],
      [
        "씻을 때",
        "먹을 잎을 바깥쪽부터 한 장씩 떼어 오목한 부분까지 흐르는 물로 헹굽니다. 채반에서 물을 뺀 뒤 마른 타월에 펼쳐주세요.",
      ],
      [
        "남은 잎",
        "씻지 않은 잎과 씻은 잎은 따로 냉장하세요. 씻어 둔 잎은 먼저 먹고, 드레싱은 먹기 직전에 묻혀요.",
      ],
    ],
    recipe: {
      name: "버터헤드 레몬 샐러드",
      portions: "1인분",
      time: "약 5분",
      amounts: { butterhead: 50 },
      pantry: "레몬즙 1작은술, 올리브유 2작은술, 소금 한 꼬집",
      steps: [
        "겉잎은 크게 찢고 속잎은 한 장씩 떼어 씻습니다. 잎 사이에 고인 물기를 가볍게 털어주세요.",
        "볼 바닥에 레몬즙과 소금을 섞은 뒤 올리브유를 넣어 고루 저어주세요.",
        "먹기 직전에 잎을 넣고 아래에서 위로 두세 번 가볍게 섞어 접시에 담으세요.",
      ],
    },
    questions: [
      [
        "잎 크기가 다른데 어떻게 나눌까요?",
        "작은 속잎은 샐러드에 그대로 쓰고, 넓은 잎은 샌드위치의 빵 안쪽에 펴서 쓰면 편합니다.",
      ],
      [
        "뿌리까지 포함한 상품인가요?",
        "이 판매 예시는 중량으로 구성합니다. 뿌리 부착 여부는 농가 출하 사양이 확정될 때 표시합니다.",
      ],
    ],
  },
  tomato: {
    title: "한입 크기에 담긴 과즙, 대추방울토마토",
    intro:
      "길쭉한 열매는 통째로 집어 먹기에도, 길게 반을 갈라 접시에 펼치기에도 좋아요. 익은 정도에 따라 단맛과 산미도 조금씩 달라요. 과즙까지 소스에 살리고 싶다면 자른 단면이 위로 오도록 담아보세요.",
    rawAlt: "길쭉한 대추방울토마토와 세로로 가른 단면",
    points: [
      [
        "크기보다 표면을 살펴요",
        "길이와 굵기는 열매마다 차이가 있어요. 갈라진 곳이나 눌려 즙이 나온 부분이 있는지 확인하고 나머지 열매와 구분해 주세요.",
      ],
      [
        "한 팩을 나누어 쓰는 법",
        "간식 분량은 씻기 전에 미리 덜어두면 편합니다. 샐러드에는 길게 반으로, 토스트 위에는 작은 조각으로 썰어 얹어보세요.",
      ],
    ],
    handling: [
      [
        "받은 날",
        "팩 아래쪽까지 살펴 무르거나 터진 열매를 골라냅니다. 무게가 실리지 않도록 얕은 용기에 담으세요.",
      ],
      [
        "씻을 때",
        "먹을 분량의 꼭지를 떼고 꼭지 주변까지 흐르는 물에 씻습니다. 자르기 전에 깨끗한 타월로 물기를 닦아주세요.",
      ],
      [
        "남은 열매",
        "씻지 않은 열매는 물기 없이 냉장하세요. 이미 자른 토마토는 별도 용기에 담아 냉장하고 먼저 사용합니다.",
      ],
    ],
    recipe: {
      name: "레몬 오일 토마토 한 접시",
      portions: "1인분",
      time: "약 8분",
      amounts: { tomato: 150 },
      pantry: "올리브유 2작은술, 레몬즙 1작은술, 소금 한 꼬집",
      steps: [
        "토마토를 씻어 물기를 닦고 길이 방향으로 반을 가르세요.",
        "볼에 레몬즙과 소금을 먼저 섞고 올리브유를 넣어 저어주세요.",
        "토마토를 담아 살살 버무립니다. 바닥에 남은 과즙과 오일도 함께 접시에 옮겨주세요.",
      ],
    },
    questions: [
      [
        "한 팩에 몇 알이 들어가나요?",
        "열매의 크기에 따라 개수가 달라집니다. 판매 단위는 상품 정보에 표시한 한 팩의 중량입니다.",
      ],
      [
        "꼭지가 붙어 오나요?",
        "원물 사진은 열매의 모양을 보여주는 참고 사진입니다. 꼭지와 송이의 부착 상태는 출하 배치에 따라 달라질 수 있어요.",
      ],
    ],
  },
  tablebox: {
    title: "토마토의 과즙과 루꼴라의 향을 한 접시에",
    intro:
      "토마토를 먼저 자르고 루꼴라를 맨 마지막에 얹어보세요. 열매에서 나온 과즙은 드레싱에 어울리고, 물기를 뺀 잎은 식탁에 낼 때까지 모양을 잘 살릴 수 있어요.",
    rawAlt: "토마토와 루꼴라 두 원물의 구성 참고 사진",
    points: [
      [
        "각각의 팩을 확인하세요",
        "상자를 열어 구성표의 두 품목과 중량을 먼저 확인하세요. 토마토 아래에 잎이 눌려 있다면 두 품목을 분리해 상태를 살핍니다.",
      ],
      [
        "한 접시씩 조합해요",
        "루꼴라를 먼저 쓸 분량만 덜고 토마토를 곁들여 보세요. 남은 토마토는 다음 식사의 간식이나 따뜻한 요리에 쓸 수 있습니다.",
      ],
    ],
    handling: [
      [
        "받은 날",
        "토마토와 루꼴라를 꺼내 각각의 포장을 확인합니다. 무른 열매와 눌린 잎을 골라낸 뒤 서로 다른 용기에 담으세요.",
      ],
      [
        "씻을 때",
        "토마토는 꼭지 주변을 씻어 반으로 가르고, 잎은 따로 헹궈 물기를 뺍니다. 손질한 잎 위에 무거운 열매를 쌓지 마세요.",
      ],
      [
        "남은 재료",
        "잎은 마른 타월을 깐 용기에 냉장하고 토마토는 물기를 닦아 별도로 냉장하세요. 조립과 양념은 먹기 직전에 합니다.",
      ],
    ],
    recipe: {
      name: "토마토와 루꼴라 오픈 샐러드",
      portions: "2인분",
      time: "약 10분",
      amounts: { tomato: 300, rocket: 50 },
      pantry: "올리브유 1큰술, 레몬즙 2작은술, 소금 한 꼬집",
      steps: [
        "토마토를 씻어 반으로 가른 뒤 볼에 담아 소금과 레몬즙을 넣으세요.",
        "루꼴라는 흐르는 물에 헹궈 물기를 뺀 뒤 두 접시에 나누어 펼칩니다.",
        "토마토를 잎 사이로 올리고 볼에 남은 즙과 올리브유를 둘러주세요.",
      ],
    },
    questions: [
      [
        "사진에 보이는 접시와 소품도 받나요?",
        "배송 대상은 구성표에 적힌 원물입니다. 식탁 사진의 접시와 조리 재료, 포장 시안의 소품은 연출에 사용했습니다.",
      ],
      [
        "한 품목의 수확량이 부족하면 어떻게 되나요?",
        "대체 제안이 생기면 주문 상세에서 후보와 차액을 확인할 수 있습니다. 고객이 선택해 승인하기 전에는 해당 주문의 농가 발주를 보류합니다.",
      ],
    ],
  },
};

const brandComments = {
  gounbat: {
    tomato:
      "꼭지 주변과 팩 바닥을 함께 살펴보세요. 같은 팩에서도 열매가 맞닿은 자리에 눌림이 먼저 보일 수 있어요.",
    rocket:
      "잎 한 줌을 살짝 펼쳐보세요. 윗면과 함께 아래쪽에 겹친 잎의 눌림도 확인할 수 있어요.",
    butterhead:
      "포기의 겉모양을 보고 나면 바깥 잎을 한 장 들어보세요. 안쪽에 겹친 잎의 가장자리까지 살피기 쉽습니다.",
    tablebox:
      "열매와 잎은 따로 살펴요. 구성표에서 품목을 짚어가며 각 팩의 눌림과 무름을 확인해 보세요.",
  },
  onari: {
    tomato:
      "오늘 먹을 토마토만 작은 그릇에 먼저 덜어보세요. 남은 분량을 씻지 않고 보관하기 편해요.",
    rocket:
      "빵이나 피자를 먼저 데우고 루꼴라는 마지막에 꺼내세요. 잎의 물기가 빠지는 동안 접시를 준비하면 순서가 잘 맞습니다.",
    butterhead:
      "샌드위치를 만들 때는 가장 넓은 잎부터 고르세요. 작은 속잎은 통째로 곁들이면 한 번의 손질로 두 가지 쓰임을 챙길 수 있어요.",
    tablebox:
      "재료마다 씻을 양을 먼저 정하세요. 한꺼번에 섞는 대신 먹을 만큼만 손질하면 남은 팩을 다음 끼니에 쓰기 편해요.",
  },
  hecale: {
    tomato:
      "얕은 접시에 자른 열매의 단면을 번갈아 놓아보세요. 접시 가장자리를 비워 두면 한 알씩 집어 먹기 좋아요.",
    rocket:
      "큰 접시에 잎을 낮게 펼치고 따뜻한 빵을 옆에 내어보세요. 처음 루꼴라를 맛보는 분도 원하는 만큼 덜어 먹을 수 있어요.",
    butterhead:
      "크기가 비슷한 속잎은 작은 접시에 한 장씩 올려보세요. 한입 크기의 재료를 담기 좋은 작은 잎 그릇이 됩니다.",
    tablebox:
      "받는 분이 상자를 열자마자 구성을 확인할 수 있도록, 구성표에 품목별 중량과 포장 수를 함께 적었습니다.",
  },
  ersa: {
    tomato:
      "길쭉한 모양과 껍질의 결을 사진에서 먼저 살펴보세요. 실제로 받은 열매의 배치는 주문 상세의 기록과 대조할 수 있어요.",
    rocket:
      "줄기에서 잎 끝까지 따라가 보세요. 폭과 갈라짐은 잎마다 다르므로, 상태를 살필 때는 눌리거나 무른 곳을 함께 확인하세요.",
    butterhead:
      "포기를 위에서 보면 잎이 겹치는 방향이 보입니다. 펼친 잎의 가장자리와 밑동을 각각 살펴보세요.",
    tablebox:
      "상자 단위 기록과 원물 배치를 구분해 확인하세요. 구성표에서 각 품목의 배치와 중량을 함께 볼 수 있습니다.",
  },
};

function customBox(p, contents) {
  const names = contents.map((row) => row.product.name).join("·");
  return {
    title: "구성에 맞춰 차리는 채소 한 접시",
    intro: `이번 상자의 원물은 ${names}입니다. 품목마다 쓰이는 양이 다르니 아래 구성표를 보고 한 끼 분량을 먼저 덜어보세요.`,
    rawAlt: names + " 구성 원물",
    points: [
      [
        "구성표대로 열어보세요",
        "받은 팩마다 품목과 중량을 확인해 주세요. 같은 재료가 여러 팩일 때는 한 팩을 먼저 열면 남은 양을 관리하기 편합니다.",
      ],
      [
        "재료마다 따로 손질해요",
        "품목별로 필요한 양만 덜고 씻은 재료부터 사용하세요. 아래에 현재 구성에 맞는 손질 방법을 담았습니다.",
      ],
    ],
    handling: contents.map(({ product }) => [product.name, product.storage]),
    recipe: {
      name: "구성 채소 오일 샐러드",
      portions: "작은 접시 1개",
      time: "약 8분",
      pantry: "올리브유 1작은술, 레몬즙 약간",
      steps: [
        "구성품마다 한 접시에 쓸 양을 덜어 흐르는 물에 씻고 물기를 제거하세요.",
        "각 재료를 한입 크기로 나누고 얕은 접시에 펼쳐주세요.",
        "먹기 직전에 올리브유와 레몬즙을 가볍게 둘러 섞어주세요.",
      ],
    },
    questions: guides.tablebox.questions,
  };
}
const list = (entries, tag) =>
  `<${tag}>${entries.map((text) => `<li>${esc(text)}</li>`).join("")}</${tag}>`;
function contentsFor(p) {
  return p.contents.map((row) => ({ product: sku(row.id), count: row.count }));
}
const cultivation = {
  tomato: [
    "시설 재배 대추형 토마토",
    "한국농업기술진흥원 방울토마토 재배 가이드",
    "https://gj.koat.or.kr/guides/1/pdf",
  ],
  butterhead: [
    "버터헤드 Rex의 온실 수경 재배 시험",
    "퍼듀대학교 품종 시험",
    "https://ag.purdue.edu/department/hla/extension/extension-publications-library/ext-pubs/ho-311-w.html",
  ],
  rocket: [
    "샐러드 로켓 Astro의 수경 재배 시험",
    "HortScience 연구 원문",
    "https://doi.org/10.21273/HORTSCI18391-24",
  ],
};
function cultivationNotes(rows) {
  const references = rows.map(({ product }) => {
    const [subject, label, url] =
      cultivation[product.id] ||
      (["pepper", "cucumber"].includes(product.id)
        ? [
            "온실 과채류 재배",
            "미국 메릴랜드대학교 채소 재배 자료",
            "https://extension.umd.edu/sites/extension.umd.edu/files/2022-01/2022-2023%20Vegetable%20Production%20Recommendations.pdf",
          ]
        : product.id === "celery"
          ? [
              "셀러리류의 환경제어 재배 연구",
              "Chinese celery 재배 시험",
              "https://doi.org/10.1016/J.ATECH.2024.100545",
            ]
          : [
              "잎채소와 허브의 환경제어 재배",
              "뉴질랜드 1차산업부 Greengrower 보고서",
              "https://www.mpi.govt.nz/dmsdocument/70246/direct",
            ]);
    return `<li>${esc(subject)} · <a href="${url}">${esc(label)}</a></li>`;
  });
  return fold(
    "어떤 재배 자료를 참고했나요?",
    "<p>스마트팜 상품 기획 때 참고한 재배 자료입니다. 이 판매 예시에 공급할 농가의 실제 품종·재배 방식과 인증은 확인 전입니다.</p><ul>" +
      references.join("") +
      "</ul>",
  );
}
const packaging = {
  gounbat: ["크림색 띠지의 초록 심벌로 고운밭 포장을 알아볼 수 있어요.", "넓은 칸에는 토마토, 좁은 칸에는 루꼴라를 담고 크림색 띠지로 둘렀어요."],
  onari: ["종이 라벨의 재료 그림과 투명한 창으로 안에 든 채소를 확인할 수 있어요.", "크라프트 상자를 열면 토마토와 루꼴라가 칸을 나눠 담겨 있어요."],
  hecale: ["버건디 띠와 아이보리 라벨 사이로 채소의 모양이 보여요.", "버건디 상자 안에서 토마토와 루꼴라가 서로 눌리지 않도록 칸을 나눴어요."],
  ersa: ["투명한 포장에 남색 ERSA 로고와 원물 그림이 있는 흰 라벨을 붙였어요.", "투명한 두 칸에 토마토와 루꼴라를 나눠 담아 뚜껑을 열기 전에도 두 재료가 보여요."],
};
function packagingCopy(brand, p) {
  if (customPack(p)) return "현재 구성에 맞춰 품목별 포장과 팩 수를 표시했어요.";
  return packaging[brand][p.id === "tablebox" ? 1 : 0];
}
function contentsTable(p, rows) {
  return `<section class="pd-contents" id="insidePack"><h2>${p.id === "tablebox" ? "상자에 담기는 원물" : "한 팩의 구성"}</h2>
  <table><caption class="pd-sr">${esc(p.name)} 판매 구성</caption><thead><tr><th scope="col">원물</th><th scope="col">팩당 중량</th><th scope="col">수량</th></tr></thead><tbody>${rows.map(({ product, count }) => `<tr><th scope="row">${esc(product.name)}<small>배치 ${esc(product.batch)}</small></th><td>${esc(product.weight)}</td><td>${count}팩</td></tr>`).join("")}</tbody><tfoot><tr><th scope="row" colspan="2">총 표시 중량</th><td>${esc(p.weight)}</td></tr></tfoot></table><p><strong>나누어 먹는 예시</strong> ${esc(p.portion)}</p></section>`;
}
function recipePanel(p, r, rows) {
  const supplied = [],
    extra = [];
  for (const { product, count } of rows) {
    const needed = r.amounts?.[product.id];
    if (!needed) {
      supplied.push(product.name + " 적당량");
      continue;
    }
    const available = Math.min(needed, product.grams * count);
    supplied.push(product.name + " " + available + " g");
    if (available < needed)
      extra.push(product.name + " " + (needed - available) + " g");
  }
  extra.push(r.pantry);
  return `<section class="pd-recipe" id="recipe"><figure>${storyPhoto(p, "dish", r.name + " 완성 예시")}<figcaption>${customPack(p) ? "조리에 사용할 구성 원물" : "조리 예시"} · AI 연출</figcaption></figure><div><p class="pd-meta">${esc(r.portions)} · ${esc(r.time)}</p><h2>${esc(r.name)}</h2><dl><dt>이 상품에서</dt><dd>${esc(supplied.join(", "))}</dd><dt>따로 준비</dt><dd>${esc(extra.join(", "))}</dd></dl>${list(r.steps, "ol")}</div></section>`;
}
export function productStory(p, selectionNote) {
  const rows = contentsFor(p),
    brand = db.catalog.config.theme;
  const profile = p.photo.startsWith("mix:")
    ? customBox(p, rows)
    : guides[p.id] || seasonalGuide(p);
  const pack = experience(),
    r = profile.recipe;
  return `<article class="pd-article" aria-label="${esc(p.name)} 상품설명">
  <header class="pd-opening"><figure>${storyPhoto(p, "raw", profile.rawAlt)}<figcaption>구성 원물 · AI 연출</figcaption></figure><div><p class="pd-meta">${esc(p.name)} · ${esc(p.weight)}</p><h2>${esc(shelfLine(p, brand))}</h2><p>${esc(profile.intro)}</p></div></header>
  <nav class="pd-links" aria-label="상품설명 바로가기"><button type="button" data-jump="insidePack">구성·분량</button><button type="button" data-jump="keeping">손질·보관</button><button type="button" data-jump="recipe">레시피</button></nav>
  <section class="pd-points"><h2>고를 때 살펴볼 점</h2><dl>${profile.points.map(([t, v]) => `<div><dt>${esc(t)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl></section>
  ${contentsTable(p, rows)}
  <aside class="pd-note"><h3>${esc(theme()[0])}의 ${esc(pack.notes)}</h3><p>${esc(brand === "gounbat" && p.photo.startsWith("mix:") ? "구성표의 품목을 하나씩 꺼내 각 팩의 상태를 확인해 보세요. 눌린 곳과 무른 곳은 품목별로 살펴보면 구분하기 쉽습니다." : brandComments[brand][p.id] || shelfLine(p, brand))}</p>${fold("배치 " + p.batch + " 선별 기록 보기", selectionNote)}</aside>
  <section class="pd-parcel"><figure>${productPhoto(p, { big: true })}<figcaption>브랜드 포트폴리오 · AI 포장 시안</figcaption></figure><div><h2>${esc(theme()[0])}의 포장</h2><p>${esc(packagingCopy(brand, p))}</p><p>판매 구성 · ${esc(p.composition)}. 실제 출하 포장 사양은 농가 확정 후 안내합니다.</p></div></section>
  <section class="pd-care" id="keeping"><h2>${p.photo.startsWith("mix:") ? "원물별 손질과 보관" : "받은 날부터 남은 분량까지"}</h2><dl>${profile.handling.map(([t, v]) => `<div><dt>${esc(t)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl><p class="pd-storage"><strong>보관 안내</strong> ${esc(p.storage)}</p></section>
  ${recipePanel(p, r, rows)}
  <section class="pd-questions"><h2>구매 전 궁금한 점</h2>${profile.questions.map(([q, a]) => fold(q, `<p>${esc(a)}</p>`)).join("")}${cultivationNotes(rows)}</section>
  </article>`;
}
