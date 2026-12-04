import "./press-feedback.js";
import { policyPage, recover, showSecret, paymentRecord } from "./customer-services.js";
import { updateReturnQuote } from "./returns.js";
import {
  $,
  api,
  db,
  esc,
  link,
  money,
  sku,
  saveCart,
  saleUnit,
  purchaseAllowance,
  storeSlug,
  storageKey,
  toast,
  clearToast,
  track,
  wrap,
  theme,
} from "./shared.js";
import {
  shell,
  hero,
  heroSlides,
  updateCardAvailability,
  home,
  shop,
  storeDirectory,
  item,
  gallery,
  updateDetailQuantity,
  notes,
  cart,
  checkout,
} from "./storefront.js";
import { sheetAction } from "./item-community.js";
import { experience } from "./brands.js";
let productStory;
let auth, orders, order, help, refreshHelpHistory, alertPage, admin, adminSection, updateInventoryReadouts, setupAdminNavigation, farm, orderList, packingNote;
async function loadView(page) {
  if (page === "item" && !productStory)
    ({ productStory } = await import("./produce-detail.js"));
  if (
    !auth &&
    [
      "orders",
      "order",
      "complete",
      "help",
      "alert",
      "login",
      "join",
      "admin",
      "farm",
    ].includes(page)
  )
    ({ auth, orders, order, help, refreshHelpHistory, alertPage } = await import("./customer.js"));
  if (!admin && ["admin", "farm", "farm-note"].includes(page))
    ({ admin, adminSection, updateInventoryReadouts, setupAdminNavigation, farm, orderList, packingNote } = await import("./admin.js"));
}
let revision = 0,
  current = "",
  orderData = null,
  adminData = null,
  lock = false,
  pendingPayment = null,
  selectionSeen = false;
const source = new URLSearchParams(location.search).get("utm_source");
if (source)
  sessionStorage.setItem(storageKey("harvest-source"), source.slice(0, 50));
const pathname = storeSlug
  ? location.pathname.replace("/stores/" + storeSlug, "")
  : location.pathname;
const route = () =>
  location.hash.slice(1) ||
  {
    "/admin": "admin",
    "/farm": "farm",
    "/stores": "stores",
    "/stores/": "stores",
  }[pathname] ||
  (pathname.startsWith("/item/") ? pathname.slice(1) : "home");
const go = (path) => {
  if (route() === path) render();
  else location.hash = path;
};
const offer = () => sessionStorage.getItem(storageKey("harvest-offer")) || "";
const getSource = () =>
  sessionStorage.getItem(storageKey("harvest-source")) || "direct";
const snapshotKey = storageKey("harvest-submitted-checkout");
function submittedCheckout() {
  return JSON.parse(sessionStorage.getItem(snapshotKey) || "null");
}
function resetAttempt() {
  if (!submittedCheckout()) sessionStorage.removeItem(storageKey("harvest-attempt"));
}
function attempt() {
  let k = sessionStorage.getItem(storageKey("harvest-attempt"));
  if (!k) {
    k = crypto.randomUUID();
    sessionStorage.setItem(storageKey("harvest-attempt"), k);
  }
  return k;
}
function saved() {
  // If the shopper removes an original unit while approval is pending,
  // a unit added later belongs to the next purchase.
  const submitted = pendingPayment || submittedCheckout();
  if (submitted) {
    for (const id of Object.keys(submitted.remaining)) {
      submitted.remaining[id] = Math.min(submitted.remaining[id], db.cart[id] || 0);
    }
    sessionStorage.setItem(snapshotKey, JSON.stringify(submitted));
  }
  saveCart();
  resetAttempt();
  if (!Object.keys(db.cart).length)
    sessionStorage.removeItem(storageKey("harvest-offer"));
}
function finishCheckout(snapshot, id) {
  for (const [sku, paid] of Object.entries(snapshot.remaining)) {
    const left = (db.cart[sku] || 0) - paid;
    if (left > 0) db.cart[sku] = left;
    else delete db.cart[sku];
  }
  pendingPayment = null;
  sessionStorage.removeItem(snapshotKey);
  sessionStorage.removeItem(storageKey("harvest-offer"));
  sessionStorage.removeItem(storageKey("harvest-form"));
  saved();
  go("complete/" + id);
}
function zipCheck(el, finished = false) {
  if (!el) return;
  const value = el.value;
  const complete = /^[0-9]{5}$/.test(value);
  const blocked = complete && db.catalog.config.blocked.some(prefix => value.startsWith(prefix));
  const error = blocked ? "배송 제외 지역입니다. 다른 수령지를 입력해 주세요."
    : value && !complete ? "우편번호는 숫자 5자리로 입력해 주세요." : "";
  el.setCustomValidity(error);
  const hint = $("#zipcheck");
  if (hint) {
    const typing = !finished && /^[0-9]{1,4}$/.test(value);
    hint.classList.toggle("warn", !typing && Boolean(error));
    hint.textContent = typing ? "" : error || (complete ? "배송 가능한 우편번호입니다." : "");
  }
}
function errorAt(el, msg) {
  const target = el?.querySelector(".feedback") || $("#main .feedback");
  if (target) {
    target.textContent = msg;
    target.scrollIntoView({ block: "nearest" });
  } else toast(msg);
}
function foldKey(s) {
  return (
    s.parentElement.dataset.foldKey ||
    s.textContent.match(/GB-[A-F0-9]+/)?.[0] ||
    s.textContent
  );
}
async function render(refresh = false) {
  const rev = ++revision,
    [page, id] = route().split("/");
  const main = $("#main");
  const changed = current !== route();
  if (changed && $("#toast").dataset.context === "cart-add") clearToast();
  const openDescription =
    !current &&
    page === "item" &&
    new URLSearchParams(location.search).get("section") === "description";
  const existingY = scrollY;
  const openKeys = refresh
    ? new Set(
        Array.from(main.querySelectorAll("details[open]>summary")).map(foldKey),
      )
    : new Set();
  main.setAttribute("aria-busy", "true");
  try {
    const [data] = await Promise.all([api("catalog"), loadView(page)]);
    if (rev !== revision) return;
    db.catalog = data;
    const retired = Object.keys(db.cart).filter((id) => !sku(id));
    if (retired.length) {
      retired.forEach((id) => delete db.cart[id]);
      saved();
      toast("판매가 끝난 상품을 장바구니에서 정리했습니다.");
    }
    let html, title;
    const snapshot = route();
    if (page === "stores") {
      html = storeDirectory();
      title = "브랜드 상점";
    } else if (page === "home") {
      html = home();
      title = "제철 상점";
      if (changed) track("view_home");
    } else if (["policy","agreement"].includes(page)) {
      title = "판매자와 구매 조건";
      html = policyPage(page === "agreement" ? await api("policy",{version:id}) : data.config.policy, page === "policy" ? id : "");
    } else if (page === "payment") {
      title = "모의 결제 내역"; html = paymentRecord((await api("order",{id})).order);
    } else if (page === "recover") {
      title = "계정·주문 복구"; html = recover(id === "member");
    } else if (page === "favorites") {
      title = "찜한 상품"; html = shop(true);
    } else if (page === "shop") {
      html = shop();
      title = "제철 상점";
    } else if (page === "notes") {
      html = notes();
      title = experience().notes;
      if (changed) track("view_selection_note", experience().lead);
    } else if (page === "item" && sku(id)) {
      if (changed) db.qty = 1;
      db.qty = Math.min(Math.max(1, db.qty), purchaseAllowance(sku(id)).limit);
      html = item(sku(id), productStory);
      title = sku(id).name;
      if (changed) track("view_item", id);
    } else if (page === "cart") {
      try {
        const quote = Object.keys(db.cart).length
          ? await api("quote", { cart: db.cart, offer: offer() })
          : null;
        html = cart(quote);
      } catch (e) {
        html = cart(null, e.message, e.code !== "stock_shortage" && Boolean(offer()));
      }
      title = "장바구니";
    } else if (page === "checkout" && pendingPayment) {
      title = "결제 승인 중";
      html = wrap(title, '<p class="notice" role="status">' + money(pendingPayment.total) + " 결제 승인 결과를 확인하고 있어요.</p>");
    } else if (page === "checkout") {
      try {
        const previous = submittedCheckout();
        if (previous) {
          const outcome = await api("checkout-outcome", { attempt: previous.attempt });
          if (rev !== revision) return;
          if (outcome.id) {
            finishCheckout(submittedCheckout() || previous, outcome.id);
            return;
          }
        }
        db.quote = await api("quote", { cart: db.cart, offer: offer() });
        html = checkout(db.quote);
        title = "주문서";
        if (changed) track("begin_checkout");
      } catch (e) {
        if (e.code === "stock_shortage") {
          // The outstanding request may have committed between the outcome read and the quote.
          const previous = submittedCheckout();
          if (previous) {
            const final = await api("checkout-outcome", { attempt: previous.attempt, replace: true });
            if (rev !== revision) return;
            if (final.id) {
              finishCheckout(submittedCheckout() || previous, final.id);
              return;
            }
            sessionStorage.removeItem(snapshotKey);
            resetAttempt();
          }
          title = "예약 수량이 바뀌었어요";
          html = wrap(title, '<div class="stock-issue" id="stockIssue" tabindex="-1"><strong>' +
            esc(e.message) + '</strong><p>이 주문은 결제되지 않았습니다. 장바구니에서 상품과 수량을 다시 선택해 주세요.</p></div>' +
            link("cart", "장바구니 확인", "btn primary"));
        } else {
          title = "주문서 확인";
          html = wrap("주문서를 열 수 없습니다",
            '<p class="notice">' + esc(e.message) + "</p>" + link("cart", "장바구니 조정", "btn primary"));
        }
      }
    } else if (page === "orders") {
      html = orders((await api("orders")).orders);
      title = "주문 조회";
    } else if (["order", "complete"].includes(page)) {
      const out = await api("order", { id });
      orderData = out.order;
      html = order(orderData, out.lookup, page === "complete");
      title = "주문 상세";
    } else if (page === "help") {
      if (id) await api("order",{id});
      html = help(id);
      title = "이용 안내";
    } else if (page === "alert") {
      html = alertPage();
      title = "출시 알림";
    } else if (["login", "join"].includes(page)) {
      html = auth(page);
      title = "회원 계정";
    } else if (page === "admin") {
      if (data.role === "operator") {
        adminData = await api("admin/data");
        html = admin(adminData);
      } else html = auth("admin");
      title = "운영 센터";
    } else if (page === "farm-note") {
      html = packingNote(await api("admin/packing-note", { id }));
      title = "동봉 선별 노트";
    } else if (page === "farm") {
      html = ["farm", "operator"].includes(data.role)
        ? farm(await api("admin/farm"))
        : auth("farm");
      title = "농가 발주서";
    } else {
      html = wrap(
        "페이지를 찾을 수 없습니다",
        link("home", "상점으로", "btn primary"),
      );
      title = "페이지 안내";
    }
    if (rev !== revision || snapshot !== route()) return;
    const active = ["cart", "farm", "admin"].includes(page) && refresh ? document.activeElement : null;
    const focusedAttrs = active?.matches(page === "cart" ? "a[href],button" : "[data-retry]")
      ? [
          "data-qty",
          "data-id",
          "data-remove",
          "data-go-checkout",
          "data-retry",
          "href",
        ].filter((name) => active.hasAttribute(name))
      : [];
    const focusSelector = focusedAttrs.length
      ? active.tagName +
        focusedAttrs
          .map(
            (name) =>
              "[" + name + '="' + CSS.escape(active.getAttribute(name)) + '"]',
          )
          .join("")
      : "";
    document.documentElement.dataset.page = page;
    const waybillDrafts = new Map();
    if (page === "farm" && refresh) {
      for (const input of main.querySelectorAll(".farm-action [name=tracking]")) {
        const {id, expectedHistory} = input.form.elements;
        waybillDrafts.set(id.value, {revision: expectedHistory.value, value: input.value});
      }
    }
    shell(page);
    main.innerHTML = html;
    for (const input of main.querySelectorAll(".farm-action [name=tracking]")) {
      const {id, expectedHistory} = input.form.elements;
      const draft = waybillDrafts.get(id.value);
      if (draft?.revision === expectedHistory.value) input.value = draft.value;
    }
    if (page === "admin" && data.role === "operator") {
      setupAdminNavigation(main.querySelector(".admin-layout"), (tab) => {
        db.adminTab = tab;
        main.querySelector(".admin-section").innerHTML = adminSection(adminData);
      });
    }
    if (page === "help") refreshHelpHistory($("#help-history"));
    if (focusSelector) {
      const next =
        document.querySelector(focusSelector + ":not(:disabled)") ||
        (active.dataset.id &&
          main.querySelector(
            '[data-id="' +
              CSS.escape(active.dataset.id) +
              '"][data-qty]:not(:disabled)',
          ));
      next?.focus({ preventScroll: true });
    }
    for (const s of main.querySelectorAll("details>summary"))
      if (openKeys.has(foldKey(s))) s.parentElement.open = true;
    document.title = title + " · " + theme()[0];
    current = snapshot;
    if (changed) selectionSeen = false;
    if (page === "checkout") {
      let draft = {};
      try {
        draft = JSON.parse(
          sessionStorage.getItem(storageKey("harvest-form")) || "{}",
        );
      } catch {}
      for (const [k, v] of Object.entries(draft)) {
        const el = $("#checkout")?.elements[k];
        if (el && el.type !== "checkbox") el.value = v;
      }
      zipCheck($("#checkout [name=zip]"));
    }
    if (changed && !refresh) {
      const target = openDescription && $("#record");
      if (target) {
        target.tabIndex = -1;
        target.focus({ preventScroll: true });
        target.scrollIntoView({ block: "start" });
      } else {
        window.scrollTo(0, 0);
        main.focus({ preventScroll: true });
      }
    } else window.scrollTo(0, existingY);
  } catch (e) {
    if (rev === revision) {
      main.innerHTML = wrap(
        "화면을 열 수 없습니다",
        '<p class="notice">' +
          esc(e.message) +
          '</p><button class="btn" data-retry>다시 시도</button> ' +
          link("home", "상점으로", "btn"),
      );
    }
  } finally {
    if (rev === revision) main.setAttribute("aria-busy", "false");
  }
}
function add(id, count) {
  const p = sku(id),
    n = (db.cart[id] || 0) + count;
  if (!p || count < 1 || count > purchaseAllowance(p).limit)
    throw Error(
      "담을 수 있는 수량을 초과했습니다. 장바구니 수량을 확인해 주세요.",
    );
  db.cart[id] = n;
  saved();
  track("add_to_cart", id);
  shell(route().split("/")[0]);
  updateCardAvailability();
}
const inquiryRequests = new WeakMap();
async function readProductInquiries(button, refresh = false) {
  if (!button || (button.disabled && !refresh)) return;
  const request = Symbol();
  inquiryRequests.set(button, request);
  const output = button.parentElement.querySelector(".myinquiries");
  button.disabled = true;
  output.textContent = "내 문의를 조회하는 중입니다.";
  try {
    const { rows } = await api("inquiries", {
      sku: button.dataset.inquiryList,
    });
    if (inquiryRequests.get(button) !== request) return;
    output.innerHTML = rows.length
      ? rows
          .slice()
          .reverse()
          .map(
            (r) =>
              `<article class="pd-answer"><small>${esc(r.id)} · ${r.answer ? "답변 완료" : "접수"}</small><p>${esc(r.body)}</p><p><b>답변</b> ${esc(r.answer || "답변을 기다리고 있습니다.")}</p></article>`,
          )
          .join("")
      : "이 상품에 접수한 문의가 없습니다.";
  } catch {
    if (inquiryRequests.get(button) !== request) return;
    output.textContent = "내 문의를 불러오지 못했습니다. 다시 조회해 주세요.";
  } finally {
    if (inquiryRequests.get(button) === request) button.disabled = false;
  }
}
async function readReviews(button) {
  if (!button || button.hidden || button.disabled) return;
  const output = button.parentElement.querySelector(".reviewrows");
  button.disabled = true;
  output.textContent = "구매 후기를 불러오는 중입니다.";
  try {
    const data = await api("reviews", { sku: button.dataset.reviews });
    output.innerHTML = data.rows.length
      ? "<strong>구매 후기 " + data.rows.length + "건</strong>" + data.rows.map((review) => "<p>" + esc(review.body) + "</p>").join("")
      : "아직 공개된 사용 기록이 없습니다.";
    button.hidden = true;
  } catch {
    output.textContent =
      "후기를 불러오지 못했습니다. 연결 상태를 확인하고 다시 시도해 주세요.";
    button.textContent = "후기 다시 불러오기";
  } finally {
    button.disabled = false;
  }
}
document.addEventListener(
  "toggle",
  (event) => {
    const element = event.target;
    if (!(element instanceof HTMLDetailsElement) || !element.open) return;
    if (element.querySelector("[data-inquiry-list]"))
      readProductInquiries(element.querySelector("[data-inquiry-list]"));
    if (element.closest("#feedbackBlock"))
      readReviews(element.querySelector("[data-reviews]"));
    if (element.closest(".pd-note") && !selectionSeen) {
      selectionSeen = true;
      track("view_selection_note", route().split("/")[1]);
    }
  },
  true,
);
document.addEventListener("click", async (event) => {
  if (event.target.closest(".skip")) {
    event.preventDefault();
    ($("#admin-title") || $("#main")).focus();
    return;
  }
  const b = event.target.closest("button");
  if (!b || (b.type === "submit" && b.closest("form")) || b.disabled) return;
  try {
    if (b.closest(".detail")) {
      const p = sku(route().split("/")[1]);
      if (p && sheetAction(b, p, add, go)) return;
      if (b.hasAttribute("data-share-item")) {
        const url = new URL(location.origin);
        const storePath = storeSlug ? "/stores/" + storeSlug : "";
        url.pathname = storePath + "/item/" + encodeURIComponent(p.id);
        if (navigator.share) {
          try {
            await navigator.share({ title: p.name, url: url.href });
          } catch (error) {
            if (error.name !== "AbortError") throw error;
          }
        } else {
          const dialog = $("#itemDialog");
          dialog.innerHTML =
            '<header><h2 id="dialogTitle">상품 링크 공유</h2><button data-dialog-close>닫기</button></header><label>상품 주소<input readonly value="' +
            esc(url.href) +
            '"></label><button class="btn" type="button" data-copy-item>링크 복사</button>';
          dialog.showModal();
          dialog.querySelector("input").select();
        }
        return;
      }
      if (b.hasAttribute("data-copy-item")) {
        await navigator.clipboard.writeText($("#itemDialog input").value);
        toast("상품 주소를 복사했습니다.");
        return;
      }
      if (b.hasAttribute("data-favorite")) {
        const next = b.getAttribute("aria-pressed") !== "true";
        localStorage.setItem(storageKey("favorite-" + p.id), next ? "1" : "0");
        b.setAttribute("aria-pressed", String(next));
        toast(
          next
            ? "이 기기에 찜한 상품으로 저장했습니다."
            : "상품 찜을 해제했습니다.",
        );
        return;
      }
      if (b.hasAttribute("data-shipping-info")) {
        const details = $("#shippingFacts details");
        details.open = true;
        details.querySelector("summary").focus({ preventScroll: true });
        details.scrollIntoView({ block: "start" });
        return;
      }
      if (b.hasAttribute("data-inquiry-open")) {
        const form = $("#productInquiry");
        form.closest("details").open = true;
        form.querySelector("textarea").focus();
        return;
      }
    }
    if (b.hasAttribute("data-inventory-refresh")) {
      if (b.getAttribute("aria-busy") === "true") return;
      const status = b.parentElement.querySelector(".stock-refresh-status");
      b.setAttribute("aria-busy", "true");
      status.textContent = "조회 중…";
      try {
        const data = await api("admin/data");
        if (b.isConnected) {
          adminData = data;
          updateInventoryReadouts(b, data);
          status.textContent = "최신 수량을 확인했습니다.";
        }
      } catch (error) {
        status.textContent = error.message;
      } finally {
        b.removeAttribute("aria-busy");
      }
      return;
    }
    if (b.dataset.retryImport) {
      const row = adminData.checks.find(r=>r.id===b.dataset.retryImport);
      const form = document.querySelector('form[data-op="import"]');
      form.elements.external.value = row.id;
      if ([...form.elements.map.options].some(option=>option.value===row.map)) form.elements.map.value=row.map;
      form.elements.qty.value=row.qty;
      form.elements.external.focus();
      return;
    }
    if (b.hasAttribute("data-clear-query")) {
      db.shopQuery = ""; await render(true); $("#shopSearch input").focus(); return;
    }
    if (b.dataset.deskTab) {
      db.adminTab = b.dataset.deskTab;
      await render(true);
      const row = document.querySelector('[data-fold-key="'+CSS.escape(b.dataset.record)+'"]');
      if (row) {
        if (row.parentElement.matches("record-browser")) row.parentElement.select(row,true);
        else row.open = true;
        row.scrollIntoView({block:"center"});
        (row.querySelector("summary") || row).focus();
      }
      return;
    }
    if (b.dataset.viewOrder) {
      db.adminTab = "주문";
      db.search = b.dataset.viewOrder;
      await render(true);
      const row = $(`#orderlist > details[data-fold-key="${CSS.escape(b.dataset.viewOrder)}"]`);
      if (row) {
        const small = matchMedia("(max-width: 900px)").matches;
        row.parentElement.select(row, small);
        if (!small) row.querySelector("summary").focus();
      }
      return;
    }
    if (b.hasAttribute("data-open-return")) {
      const form = $("#itemReturn");
      form.closest("details").open = true;
      form.elements.sku.focus();
      return;
    }
    if (b.hasAttribute("data-print-note")) {
      const currentNote = route(),
        el = b.closest(".packnote");
      b.disabled = true;
      try {
        const updated = await api("admin/packing-note", {
          id: currentNote.split("/")[1],
        });
        if (route() !== currentNote || !el.isConnected) return;
        if (el.dataset.version !== updated.version) {
          $("#main").innerHTML = packingNote(updated);
          toast(
            "포장 수량이나 노트가 변경됐습니다. 새 구성을 확인한 뒤 인쇄해 주세요.",
          );
        } else window.print();
      } catch (err) {
        if (route() === currentNote) {
          await render(true);
          toast(err.message);
        }
      } finally {
        if (b.isConnected) b.disabled = false;
      }
    } else if (b.hasAttribute("data-slide")) {
      const direction = b.dataset.slide;
      const count = heroSlides().length;
      db.slide = (db.slide + Number(direction) + count) % count;
      $("#heroarea").innerHTML = hero();
      $("#campaign-status").textContent = (db.slide + 1) + " / " + count + " · " + sku(heroSlides()[db.slide].id).name;
      $('#heroarea button[data-slide="' + direction + '"]').focus({
        preventScroll: true,
      });
    } else if (b.hasAttribute("data-photo")) {
      const i = Number(b.dataset.photo);
      $(".gallery").innerHTML = gallery(sku(route().split("/")[1]), i);
      $('.gallery [data-photo="' + i + '"]').focus({ preventScroll: true });
    } else if (b.dataset.filter) {
      const search = $("#shopSearch");
      db.shopQuery = search.elements.query.value.trim();
      db.shopSort = search.elements.sort.value;
      db.filter = b.dataset.filter;
      $("#main").innerHTML = shop();
      $('#main [data-filter="' + db.filter + '"]').focus();
    } else if (b.dataset.qty) {
      const n = Number(b.dataset.qty),
        id = b.dataset.id;
      if (id) {
        const currentQuantity = db.cart[id];
        if (!currentQuantity) return;
        if (n > 0 && !purchaseAllowance(sku(id)).limit) return;
        db.cart[id] = Math.max(1, currentQuantity + n);
        saved();
        await render(true);
        return;
      } else {
        updateDetailQuantity(sku(route().split("/")[1]), n);
      }
      const next =
        $('[data-qty="' + n + '"][data-id="' + id + '"]:not(:disabled)') ||
        $('[data-id="' + id + '"][data-qty]:not(:disabled)');
      next?.focus({ preventScroll: true });
    } else if (b.dataset.add) {
      add(b.dataset.add, b.dataset.detail ? db.qty : 1);
      if (b.dataset.detail) go("cart");
      else
        toast(
          sku(b.dataset.add).name +
            " 1" +
            saleUnit(b.dataset.add) +
            " 담았어요. 이 상품은 총 " +
            db.cart[b.dataset.add] +
            saleUnit(b.dataset.add) +
            " 담겨 있어요.", "cart-add",
        );
    } else if (b.dataset.remove) {
      const rows = [...document.querySelectorAll(".cartrow [data-remove]")];
      const index = rows.indexOf(b);
      delete db.cart[b.dataset.remove];
      saved();
      await render(true);
      if (route() === "cart" && index >= 0) {
        const remaining = document.querySelectorAll(".cartrow [data-remove]");
        (remaining[Math.min(index, remaining.length - 1)] || $('.empty a[href="#shop"]'))?.focus();
      }
    } else if (b.hasAttribute("data-clear-offer")) {
      sessionStorage.removeItem(storageKey("harvest-offer"));
      resetAttempt();
      await render(true);
    } else if (b.hasAttribute("data-go-checkout")) {
      go("checkout");
    } else if (b.hasAttribute("data-help-history")) {
      await refreshHelpHistory($("#help-history"));
    } else if (b.dataset.inquiryList) {
      await readProductInquiries(b);
    } else if (b.dataset.reviews) {
      await readReviews(b);
    } else if (b.dataset.jump) {
      const el = document.getElementById(b.dataset.jump);
      if (el.id === "feedbackBlock") el.querySelector("details").open = true;
      setCurrentSection(el.id);
      el.tabIndex = -1;
      el.focus({ preventScroll: true });
      el.scrollIntoView({ block: "start" });
    } else if (b.hasAttribute("data-logout")) {
      await api("logout");
      sessionStorage.removeItem(storageKey("harvest-form"));
      go("home");
      toast("로그아웃했습니다.");
    } else if (b.hasAttribute("data-rebuy")) {
      const copy = { ...db.cart };
      for (const p of orderData.lines) {
        const cur = sku(p.id);
        if (!cur || p.qty + (copy[p.id] || 0) > Math.min(cur.limit, cur.stock))
          throw Error(p.name + "의 수량을 다시 선택해 주세요.");
        copy[p.id] = (copy[p.id] || 0) + p.qty;
      }
      const origin =
        orderData.marketing && orderData.offer && !orderData.offer.redeemed
          ? orderData.id
          : "";
      await api("quote", { cart: copy, offer: origin });
      if (origin) sessionStorage.setItem(storageKey("harvest-offer"), origin);
      else sessionStorage.removeItem(storageKey("harvest-offer"));
      db.cart = copy;
      saved();
      for (const p of orderData.lines) track("add_to_cart", p.id);
      go("cart");
    } else if (b.dataset.orderact) {
      await api("customer-action", {
        id: orderData.id,
        action: b.dataset.orderact,
      });
      await render(true);
      if (b.dataset.orderact === "unsubscribe")
        sessionStorage.removeItem(storageKey("harvest-offer"));
      toast("요청을 기록했습니다.");
    } else if (b.hasAttribute("data-retry")) render(["farm", "admin"].includes(route()));
  } catch (e) {
    if (b.closest(".detail")) {
      const panel = b.closest("dialog") || $(".buybox");
      let feedback = panel.querySelector(".purchase-error");
      if (!feedback) {
        feedback = document.createElement("p");
        feedback.className = "purchase-error warn";
        feedback.setAttribute("role", "alert");
        panel.append(feedback);
      }
      feedback.textContent = e.message;
      feedback.scrollIntoView({ block: "nearest" });
    } else errorAt(b.closest("form") || $("#main"), e.message);
  }
});
document.addEventListener("change", (e) => {
  if (e.target.matches("#itemReturn [name=sku]"))
    updateReturnQuote(e.target.form, orderData, true);
  if (e.target.matches("#proposalDecision [name=choice]")) {
    const confirm = e.target.form.querySelector("button[type=submit]");
    confirm.textContent = e.target.dataset.confirmLabel;
    confirm.disabled = false;
  }
  if (e.target.id === "capWeek") {
    db.capWeek = e.target.value;
    $(".admin-section").innerHTML = adminSection(adminData);
    $("#capWeek").focus({ preventScroll: true });
  }
});
document.addEventListener("focusout", (e) => {
  if (e.target.matches("#checkout [name=zip]")) zipCheck(e.target, true);
});
document.addEventListener("input", (e) => {
  if (e.target.matches("#itemReturn [name=quantity]"))
    updateReturnQuote(e.target.form, orderData, false);
  if (e.target.id === "goods-search") {
    db.goodsQuery = e.target.value;
    document.querySelector('[data-filter="goods-search"]').filter(db.goodsQuery);
  }
  if (e.target.id === "adminSearch") {
    db.search = e.target.value;
    $("#orderlist").innerHTML = orderList(adminData);
    $("#orderlist").refresh();
  }
  if (e.target.closest("#checkout")) {
    if (e.target.name === "zip") zipCheck(e.target);
    const f = $("#checkout");
    const d = Object.fromEntries(new FormData(f));
    delete d.agree;
    sessionStorage.setItem(storageKey("harvest-form"), JSON.stringify(d));
  }
});
function focusFarmOrder(id) {
  const row = $(`[data-farm-order="${CSS.escape(id)}"]`);
  if (row) {
    row.focus({ preventScroll: true });
    row.scrollIntoView({ block: "nearest" });
  }
}
document.addEventListener("submit", async (e) => {
  const f = e.target;
  if (!(f instanceof HTMLFormElement)) return;
  const formId = f.getAttribute("id");
  e.preventDefault();
  if (lock || f.dataset.paymentComplete === "true") return;
  lock = true;
  const b = e.submitter || f.querySelector("button[type=submit]");
  b.disabled = true;
  const label = b.textContent;
  const paymentStatus = f.querySelector(".payment-status");
  const paymentHint = paymentStatus?.textContent;
  const d = Object.fromEntries(new FormData(f));
  const returning = formId === "itemReturn";
  const refunding = f.dataset.op === "action" && d.action === "refund";
  const returnFields = returning || refunding
    ? [...f.querySelectorAll("input:enabled:not([type=hidden]), select:enabled, textarea:enabled, number-stepper button:enabled")]
    : [];
  const paymentFields = paymentStatus ? [...f.querySelectorAll("input:enabled, select:enabled, textarea:enabled")] : [];
  if (paymentStatus) {
    for (const field of paymentFields) field.disabled = true;
    b.setAttribute("aria-busy", "true");
    b.textContent = money(db.quote.total) + " 결제 승인 중…";
    paymentStatus.textContent = "승인 결과를 확인하고 있어요.";
  } else if (returning || refunding) {
    for (const field of returnFields) field.disabled = true;
    b.setAttribute("aria-busy", "true");
    b.textContent = returning ? d.quantity + saleUnit(d.sku) + " 반품 접수 중…" : "모의 환불 승인 중…";
  } else if (f.dataset.op === "farm-dispatch" || f.dataset.op === "ack-cutoff") {
    b.setAttribute("aria-busy", "true");
    b.textContent = { 농가수신: "포장 시작 중…", 포장: "출고 등록 중…", 출고: "배송 완료 반영 중…" }[d.expectedStatus] || "수신 중…";
    for (const input of f.querySelectorAll("input:not([type=hidden])")) input.disabled = true;
  } else b.textContent = "처리 중…";
  const feedback = f.querySelector(".feedback");
  if (feedback) feedback.textContent = "";
  try {
    if (formId === "checkout") {
      const previous = submittedCheckout();
      let out;
      if (previous && previous.review !== db.quote.review) {
        pendingPayment = previous;
        const result = await api("checkout-outcome", { attempt: previous.attempt, replace: true });
        if (result.id) out = result;
        else {
          sessionStorage.removeItem(snapshotKey);
          resetAttempt();
          pendingPayment = null;
        }
      } else pendingPayment = previous;
      if (!pendingPayment) {
        pendingPayment = { remaining: { ...db.cart }, total: db.quote.total, review: db.quote.review, attempt: attempt() };
      }
      sessionStorage.setItem(snapshotKey, JSON.stringify(pendingPayment));
      if (!out) out = await api("checkout", {
        ...d,
        cart: db.cart,
        expected: db.quote.total,
        review: db.quote.review,
        buyerEmail:d.buyerEmail || "",
        method: d.method,
        agree: !!d.agree,
        marketing: !!d.marketing,
        offer: offer(),
        source: getSource(),
        attempt: pendingPayment.attempt,
      });
      if (out.failed) {
        sessionStorage.removeItem(snapshotKey);
        resetAttempt();
        throw Error(out.failed);
      }
      f.dataset.paymentComplete = "true";
      b.textContent = "결제 승인 완료";
      paymentStatus.textContent = "주문 내역을 불러오고 있어요.";
      finishCheckout(pendingPayment, out.id);
    } else if (formId === "shopSearch") {
      db.shopQuery = d.query.trim(); db.shopSort = d.sort; await render(true);
      const results = $("#shopResults");
      results.focus({preventScroll:true});
      if (matchMedia("(max-width: 700px)").matches) results.scrollIntoView({block:"start"});
    } else if (formId === "recoveryRequest") {
      await api("recovery-request",d);
      feedback.textContent = "접수 정보를 확인했습니다. 등록된 연락처와 일치하면 담당자가 확인 후 안내해 드려요.";
      $("#recoveryRedeem [name=identity]").value = d.identity;
    } else if (formId === "recoveryRedeem") {
      await api("recovery-redeem",d);
      go(d.kind === "member" ? "login" : "order/"+d.identity.toUpperCase());
    } else if (formId === "auth") {
      await api("auth", { ...d, mode: f.dataset.mode });
      if (f.dataset.mode === "operator" || f.dataset.mode === "farm")
        await render(true);
      else go(Object.keys(db.cart).length ? "checkout" : "orders");
    } else if (formId === "lookup") {
      await api("lookup", d);
      go("order/" + d.id.toUpperCase().trim());
    } else if (formId === "itemReturn") {
      await api("customer-action", {
        id: orderData.id,
        action: "claim",
        expectedHistory: orderData.history.length,
        expectedStatus: orderData.status,
        reason: d.reason,
        detail: d.detail,
        itemReturn: { sku: d.sku, qty: Number(d.quantity) },
      });
      await render(true);
      $(".claim-record")?.focus();
      toast("상품 반품을 접수했습니다.");
    } else if (["claim", "review", "diary"].includes(formId)) {
      await api("customer-action", {
        ...d,
        id: orderData.id,
        action: formId,
        ...(formId === "claim" ? { expectedStatus: orderData.status, expectedHistory: orderData.history.length } : {}),
        day: Number(f.dataset.day || 0),
        share: !!d.share,
      });
      await render(true);
      toast(formId === "claim" ? "요청을 접수했어요. 주문 상세에서 처리 결과를 확인하세요." : "기록을 저장했습니다.");
    } else if (formId === "alert") {
      await api("alert", {
        ...d,
        agree: !!d.agree,
        marketing: !!d.marketing,
        source: getSource(),
      });
      f.innerHTML =
        '<p class="notice" role="status">출시 알림 신청을 저장했습니다. 실제 이메일은 발송하지 않습니다.</p>' +
        link("home", "상점으로", "btn");
    } else if (formId === "productInquiry") {
      const result = await api("inquiry", {
        detail: d.detail,
        sku: f.dataset.sku,
      });
      f.reset();
      if (f.isConnected) {
        const button = $("#inquiryBlock [data-inquiry-list]");
        const list = button.closest("details");
        if (list.open) await readProductInquiries(button, true);
        else list.open = true;
        feedback.textContent = "문의가 접수되었습니다. 접수번호 " + result.id;
      }
    } else if (formId === "inquiry") {
      const result = await api("inquiry", d);
      f.reset();
      if (f.isConnected) {
        feedback.textContent = "문의를 접수했어요. 접수번호 " + result.id;
        await refreshHelpHistory($("#help-history"));
      }
    } else if (formId === "proposalDecision") {
      f.querySelector("fieldset").disabled = true;
      b.setAttribute("aria-busy", "true");
      const decline = d.choice === "decline";
      b.textContent = decline ? "전체 취소 요청 중…" : label + " 중…";
      feedback.textContent = decline ? "취소 요청을 접수하고 있어요." : "받을 품목과 수량을 반영하고 있어요.";
      await api("proposal-decision", {
        id: d.id,
        proposal: d.proposal,
        decision: d.choice === "decline" ? "decline" : "accept",
        selection: d.choice === "decline" ? null : Number(d.choice),
      });
      await render(true);
      $(".decisionstatus")?.focus();
      toast(d.choice === "decline" ? "주문 전체 취소를 요청했어요." : "선택한 품목과 수량으로 변경했어요.");
    } else if (f.dataset.op) {
      let units = {},
        components = {};
      for (const el of f.elements) {
        if (el.type === "number" && el.name) {
          d[el.name] = Number(el.value);
          if (el.name.startsWith("part_"))
            components[el.name.slice(5)] = Number(el.value);
          if (el.name.startsWith("unit_"))
            units[el.name.slice(5)] = Number(el.value);
        }
      }
      if (f.dataset.op === "propose")
        d.options = [1, 2, 3]
          .filter((i) => d["candidate" + i])
          .map((i) => ({
            id: d["candidate" + i],
            qty: Number(d["count" + i]),
          }));
      if (d.action === "refund") d.amount = Number(d.amount);
      if (Object.keys(units).length) d.units = units;
      if (Object.keys(components).length) d.components = components;
      if ("paused" in d) d.paused = d.paused === "true";
      if (f.dataset.op === "farm-proof") d.verified = !!d.verified;
      const r = await api("admin/" + (f.dataset.op === "import" ? "channel-try" : f.dataset.op), d);
      if (r.retry) { feedback.textContent = r.retry+" · 입력 정보를 확인해 다시 시도하세요."; return; }
      await render(true);
      if (r.secret) showSecret(r);
      if (refunding)
        $(`#orderlist [data-fold-key="${CSS.escape(d.id)}"] .claim-record`)?.focus();
      if (f.dataset.op === "farm-dispatch")
        focusFarmOrder(d.id);
      toast(
        refunding ? money(d.amount) + " 모의 환불을 반영했습니다."
          : r.reconciliation ? r.reconciliation
          : r.prepared !== undefined
            ? r.prepared + "건의 주문 안내를 준비했습니다."
            : r.countOrders !== undefined
              ? r.countOrders + "건에 회수 안내를 기록했습니다."
              : r.duplicate
                ? "이미 반영된 주문입니다."
                : r.count !== undefined
                  ? r.count + "건의 수령 정보를 지웠습니다."
                  : "운영 기록에 반영했습니다.",
      );
    }
  } catch (err) {
    if (formId === "checkout") pendingPayment = null;
    if (formId === "checkout" && route().split("/")[0] === "checkout" &&
        (["quote_changed", "stock_shortage"].includes(err.code) || !f.isConnected)) {
      await render(true);
      if (route().split("/")[0] !== "checkout") return;
      const notice = $("#checkout .checkout-notice");
      if (notice) {
        notice.textContent = err.message;
        notice.hidden = false;
        notice.focus();
      } else if ($("#stockIssue")) $("#stockIssue").focus();
      else toast(err.message);
    } else if (err.code === "proposal_changed" && f.isConnected) {
      await render(true);
      ($(".decisionstatus") || $("#proposalDecision input[type=radio]:enabled"))?.focus();
      toast(err.message);
    } else if (formId === "checkout" && !f.isConnected) {
      toast(err.message);
    } else if (
      err.code === "dispatch_changed" &&
      (["admin", "farm"].includes(route()) || formId === "itemReturn" || formId === "claim")
    ) {
      await render(true);
      if (f.dataset.op === "farm-dispatch") focusFarmOrder(d.id);
      if (refunding) $(`#orderlist [data-fold-key="${CSS.escape(d.id)}"] .claim-record`)?.focus();
      if (returning) $(".purchase-record .claim-record")?.focus();
      toast(err.message);
    } else errorAt(f, err.message);
  } finally {
    lock = false;
    if (b.isConnected && f.dataset.paymentComplete !== "true") {
      if (returning || refunding) {
        for (const field of returnFields) field.disabled = false;
        b.removeAttribute("aria-busy");
      }
      if (formId === "proposalDecision") {
        f.querySelector("fieldset").disabled = false;
        b.removeAttribute("aria-busy");
      }
      if (f.dataset.op === "farm-dispatch" || f.dataset.op === "ack-cutoff") {
        b.removeAttribute("aria-busy");
        for (const input of f.querySelectorAll("input:not([type=hidden])")) input.disabled = false;
      }
      if (paymentStatus) {
        for (const field of paymentFields) field.disabled = false;
        b.removeAttribute("aria-busy");
        paymentStatus.textContent = paymentHint;
      }
      b.disabled = false;
      b.textContent = label;
    }
  }
});
window.addEventListener("hashchange", () => render());
window.addEventListener("pageshow", (e) => {
  if (e.persisted) render(true);
});
async function start() {
  const m = location.hash.match(/^#access\/(operator|farm)\/([\w-]+)$/);
  if (m) {
    history.replaceState(null, "", m[1] === "farm" ? "/farm" : "/admin");
    try {
      await api("auth", { mode: "launch", password: m[2] });
    } catch (e) {
      toast(e.message);
    }
  }
  await render();
}
start();

function setCurrentSection(id) {
  for (const button of document.querySelectorAll(".detailnav [data-jump]")) {
    if (button.dataset.jump === id)
      button.setAttribute("aria-current", "location");
    else button.removeAttribute("aria-current");
  }
}
let sectionFrame = 0;
window.addEventListener(
  "scroll",
  () => {
    if (sectionFrame || document.documentElement.dataset.page !== "item")
      return;
    sectionFrame = requestAnimationFrame(() => {
      sectionFrame = 0;
      const ids = ["record", "conditions", "feedbackBlock", "inquiryBlock"];
      const active = ids
        .filter(
          (id) =>
            document.getElementById(id)?.getBoundingClientRect().top <= 84,
        )
        .pop();
      setCurrentSection(active || "record");
    });
  },
  { passive: true },
);
