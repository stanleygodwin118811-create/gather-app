export default async function run(page) {
  const out = {};
  page.on("pageerror", (e) => out.errors = (out.errors || []).concat(String(e)));
  await page.route("**/supabase-config.js", (route) => route.fulfill({ status: 200, contentType: "application/javascript", body: "window.GATHER_SUPABASE_CONFIG = {};" }));
  await page.route("**/cdn.jsdelivr.net/**", (route) => route.fulfill({ status: 200, contentType: "application/javascript", body: "" }));
  await page.route("**/cdnjs.cloudflare.com/**", (route) => route.fulfill({ status: 200, contentType: "application/javascript", body: "" }));
  await page.route("**/api.rss2json.com/**", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ status: "ok", items: [] }) }));
  await page.route("**/api.codetabs.com/**", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ status: "ok", items: [] }) }));

  const box = (sel) => page.evaluate((s) => { const el = document.querySelector(s); if (!el) return null; const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), w: Math.round(r.width), display: cs.display, visible: r.width > 0 && r.height > 0 && cs.visibility !== "hidden" }; }, sel);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("http://127.0.0.1:8770/index.html");
  await page.waitForTimeout(1500);
  out.mobile = { messagesButton: await box("#messages-button"), account: await box("#account-button"), topbar: await box(".topbar"), viewportW: 390 };
  // Topmost element at the button's centre should belong to the button itself.
  out.hitTest = await page.evaluate(() => { const b = document.querySelector("#messages-button").getBoundingClientRect(); const el = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return el ? (el.closest("#messages-button") ? "messages-button" : el.tagName + "#" + el.id + "." + el.className) : null; });
  await page.screenshot({ path: ".tmp-msg-top.png" });

  // Click it -> messages view opens, back button appears.
  await page.locator("#messages-button").click();
  await page.waitForTimeout(500);
  out.afterClick = await page.evaluate(() => ({ activeView: [...document.querySelectorAll("[data-view].active")].map((n) => n.dataset.view), messagesHidden: document.querySelector("#messages-page").hidden, backHidden: document.querySelector("#back-button").hidden, searchOpen: document.querySelector(".topbar").classList.contains("search-open") }));

  // On the search page too, the message button remains visible and clickable.
  await page.locator("#back-button").click();
  await page.waitForTimeout(300);
  await page.locator(".mobile-nav [data-open-search]").click();
  await page.waitForTimeout(500);
  out.onSearch = { messagesButton: await box("#messages-button") };
  await page.locator("#messages-button").click();
  await page.waitForTimeout(500);
  out.searchToMessages = await page.evaluate(() => ({ messagesHidden: document.querySelector("#messages-page").hidden, searchHidden: document.querySelector("#search-page").hidden, searchOpen: document.querySelector(".topbar").classList.contains("search-open") }));

  // Desktop: messages button in the top-right actions as before.
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.waitForTimeout(300);
  out.desktop = { messagesButton: await box("#messages-button"), account: await box("#account-button"), topbar: await box(".topbar") };
  return out;
}
