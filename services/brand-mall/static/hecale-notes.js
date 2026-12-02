import { crumb, esc, link, productPhoto, storyPhoto, photo } from "./shared.js";
import { tableboxRecipe as recipe } from "./tablebox-recipe.js";

export function hecaleTableNotes(p, selectionNote) {
  const method = ["토마토에 밑간하기", "루꼴라 물기 빼기", "먹기 직전에 담기"];
  return `<article class="wrap reading table-journal">
    ${crumb("상차림 노트")}<h1>상차림 노트</h1>
    <div class="journal-cover">
      ${photo("story-hecale-tablescape", "버건디 식탁보 위, 두 사람을 위해 차린 토마토와 루꼴라 샐러드", true, true)}
      <div><p class="journal-meta">${recipe.portions} · ${recipe.time}</p>
        <h2>두 사람의 첫 접시,<br>토마토와 루꼴라</h2>
        <p>루꼴라를 접시 바닥에 가볍게 깔고 빨간 토마토를 잎 사이에 얹어 보세요. 토마토를 자를 때 나온 과즙까지 드레싱으로 쓰는 헤칼레의 첫 접시입니다.</p>
      </div>
    </div>
    <section class="journal-row">
      <div class="journal-copy"><h2>상자에서 오늘 쓸 만큼</h2>
        <p>한 상자의 구성은 ${esc(p.composition)}입니다. 두 사람이 곁들임 샐러드로 먹을 분량을 먼저 덜어 주세요.</p>
        <dl class="journal-measures">
          <div><dt>대추방울토마토</dt><dd>${recipe.amounts.tomato} g</dd></div>
          <div><dt>루꼴라</dt><dd>${recipe.amounts.rocket} g</dd></div>
          <div><dt>따로 준비할 양념</dt><dd>${esc(recipe.pantry)}</dd></div>
        </dl>
      </div>
      <figure class="journal-pack">${productPhoto(p, { big: true })}<figcaption>${esc(p.name)} · ${esc(p.weight)}</figcaption></figure>
    </section>
    <section class="journal-row journal-prep">
      <div class="journal-copy"><h2>씻고, 나누고, 담기</h2>
        <ol class="method-list">${recipe.steps.map((step, i) => `<li><h3>${method[i]}</h3><p>${esc(step)}</p></li>`).join("")}</ol>
      </div>
      <figure>${photo("story-hecale-prep", "길이로 반 가른 대추방울토마토와 마른 천에 펼친 루꼴라", true)}
        <figcaption>토마토는 길이로 반 가르고, 루꼴라는 물기를 털어 둡니다.</figcaption></figure>
    </section>
    <section class="journal-row journal-serve">
      <div class="journal-copy"><h2>손님상에 내는 두 가지 방법</h2>
        <h3>한 사람씩 작은 접시에</h3><p>두 접시에 루꼴라를 먼저 반씩 나누세요. 방울토마토의 자른 면이 위로 보이게 얹으면 붉은 속살이 초록 잎 사이로 드러납니다.</p>
        <h3>함께 덜어 먹는 큰 접시에</h3><p>넓고 얕은 접시에 잎을 한 겹 펼치고 토마토를 듬성듬성 놓으세요. 자리에 앉는 시간이 다르면 드레싱은 작은 그릇에 담아 곁들입니다.</p>
      </div>
      <figure>${storyPhoto(p, "dish", "두 접시에 나누어 담은 루꼴라와 대추방울토마토 샐러드", true)}</figure>
    </section>
    <section class="journal-keep"><div><h2>남은 토마토는 다음 식탁으로</h2>
      <p>이 분량대로 만들면 한 상자에서 토마토 약 1.2 kg이 남아요. 남겨 둔 열매는 물기 없이 따로 냉장 보관하고, 다음 끼니에 먹을 만큼만 꺼내 씻으세요. 반으로 갈라 따뜻한 팬에 살짝 구우면 샐러드와는 또 다른 곁들임이 됩니다.</p></div>
      ${link("item/" + p.id, esc(p.name) + " 구성 보기", "btn primary")}
    </section>
    <details class="journal-records"><summary>이 상자의 선별 기록</summary>
      ${p.verified ? `<p>이번 원물 · ${esc(p.origin)} · ${esc(p.producer)}</p>` : ""}
      ${selectionNote}
    </details>
  </article>`;
}
