import { esc, sku } from "./shared.js";

function crops(p) {
  return p.contents?.length ? p.contents.map(row => sku(row.id)) : [p];
}
function known(crop) {
  return crop.verified && crop.origin && crop.producer;
}
export function originSummary(p) {
  const items = crops(p);
  if (items.length === 1) return known(items[0]) ? items[0].origin : "확인 중";
  return items.map(crop => crop.name + " " + (known(crop) ? crop.origin : "확인 중")).join(" · ");
}
export function farmSource(p) {
  const items = crops(p);
  return `<section id="farmSource" class="pd-source"><h2>산지와 생산자</h2>
    ${items.map(crop => `<section><h3>${esc(crop.name)}</h3>
      <dl><div><dt>원산지</dt><dd>${esc(known(crop) ? crop.origin : "확인 중")}</dd></div>
      <div><dt>생산자</dt><dd>${esc(known(crop) ? crop.producer : "확인 중")}</dd></div>
      <div><dt>배치번호</dt><dd>${esc(crop.batch)}</dd></div>
      ${[["수확일", crop.harvestDate], ["포장일", crop.packDate]].filter(([,v]) => v).map(([k,v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>
      ${known(crop) && crop.farmStory ? `<h4>농가 이야기</h4><p class="producer-story">${esc(crop.farmStory)}</p>` : ""}
      <p><strong>선별 기준</strong> ${esc(crop.criterion)}</p></section>`).join("")}
    <button class="textlink" type="button" data-inquiry-open>이 상품의 산지 문의하기</button></section>`;
}
