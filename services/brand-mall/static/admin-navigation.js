import { db, esc } from "./shared.js";

const menuGroups = [
  ["판매·출고", [["오늘 처리할 일","inbox"], ["마감 발주", "truck"], ["주문", "receipt"], ["수확·재고", "boxes-stacked"], ["상품", "box-open"]]],
  ["고객·운영", [["고객 안내","receipt"], ["문의", "comment-dots"], ["정산·지표", "chart-column"], ["운영 설정", "gear"], ["채널", "store"]]],
];
const narrow = matchMedia("(max-width: 760px)");
narrow.addEventListener("change", () => {
  document.querySelector(".admin-layout")?.dispatchEvent(new Event("admin-resize"));
});
const preference = "harvest-admin-compact";
const glyph = (name) =>
  `<svg class="admin-icon" aria-hidden="true" focusable="false"><use href="/assets/admin-icons.svg#${name}"></use></svg>`;

export function adminHeading(tab) {
  return `<div class="admin-pagehead"><h2 id="admin-title" tabindex="-1">${esc(tab)}</h2>
    ${tab === "마감 발주" ? `<button type="button" class="btn" data-retry>${glyph("rotate-right")}최신 상태 확인</button>` : ""}</div>`;
}

function menuGroup([label, items]) {
  return `<div class="admin-menu-group"><p class="menu-group-title">${label}</p>
    ${items.map(([name, icon]) => `<button type="button" class="admin-nav-item" data-tab="${name}" aria-label="${name}" title="${name}"${db.adminTab === name ? ' aria-current="page"' : ""}>${glyph(icon)}<span class="nav-text">${name}</span></button>`).join("")}</div>`;
}

export function adminWorkspace(week, content) {
  return `<div class="admin-layout">
    <aside class="admin-sidebar" id="admin-sidebar" aria-label="운영 메뉴">
      <div class="admin-identity">${glyph("layer-group")}<strong class="nav-text">수확 예약 관리</strong><button type="button" class="nav-close" aria-label="운영 메뉴 닫기">${glyph("xmark")}</button></div>
      <nav class="admin-menu" aria-label="운영 메뉴">${menuGroups.map(menuGroup).join("")}</nav>
      <div class="admin-account">
        <a href="/stores/" class="admin-nav-item" aria-label="브랜드 상점 전체" title="브랜드 상점 전체">${glyph("arrow-up-right-from-square")}<span class="nav-text">브랜드 상점 전체</span></a>
        <button type="button" class="admin-nav-item" data-logout aria-label="로그아웃" title="로그아웃">${glyph("arrow-right-from-bracket")}<span class="nav-text">로그아웃</span></button>
      </div>
    </aside>
    <dialog class="admin-drawer" aria-label="운영 메뉴"></dialog>
    <div class="admin-workspace">
      <div class="admin-toolbar"><div><button type="button" data-nav-toggle aria-controls="admin-sidebar">${glyph("table-columns")}</button><h1>수확 운영 센터</h1></div><span>모의 운영</span></div>
      <section class="adminbody" aria-labelledby="admin-title"><p class="admin-week">${glyph("calendar-days")}판매 기준 · ${esc(week)} 주간</p><div class="admin-section">${content}</div></section>
    </div></div>`;
}

export function setupAdminNavigation(layout, selectSection) {
  const sidebar = layout.querySelector(".admin-sidebar");
  const drawer = layout.querySelector(".admin-drawer");
  const toggle = layout.querySelector("[data-nav-toggle]");
  const compact = () => layout.dataset.compact === "true";
  layout.dataset.compact = String(localStorage.getItem(preference) === "true");

  function syncToggle() {
    const expanded = narrow.matches ? drawer.open : !compact();
    const label = expanded ? "운영 메뉴 접기" : "운영 메뉴 펼치기";
    toggle.setAttribute("aria-expanded", String(expanded));
    toggle.setAttribute("aria-label", label);
    toggle.title = label;
  }

  function closeDrawer() {
    drawer.close();
    layout.prepend(sidebar);
    syncToggle();
  }

  toggle.addEventListener("click", () => {
    if (narrow.matches) {
      drawer.append(sidebar);
      drawer.showModal();
      sidebar.querySelector('[aria-current="page"]').focus();
    } else {
      layout.dataset.compact = String(!compact());
      localStorage.setItem(preference, layout.dataset.compact);
    }
    syncToggle();
  });
  sidebar.querySelector(".nav-close").addEventListener("click", closeDrawer);
  drawer.addEventListener("cancel", (e) => { e.preventDefault(); closeDrawer(); });
  drawer.addEventListener("click", (e) => { if (e.target === drawer) closeDrawer(); });

  sidebar.addEventListener("click", (e) => {
    const button = e.target.closest("[data-tab]");
    if (!button) return;
    if (!button.hasAttribute("aria-current")) {
      selectSection(button.dataset.tab);
      sidebar.querySelector('[aria-current="page"]')?.removeAttribute("aria-current");
      button.setAttribute("aria-current", "page");
    }
    if (drawer.open) closeDrawer();
    layout.querySelector("#admin-title").focus({ preventScroll: true });
    window.scrollTo(0, 0);
  });
  layout.addEventListener("admin-resize", () => {
    if (drawer.open) closeDrawer();
    if (narrow.matches && sidebar.contains(document.activeElement)) toggle.focus();
    syncToggle();
  });
  syncToggle();
}
