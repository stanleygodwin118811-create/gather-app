export default async function run(page) {
  const out = {};
  page.on("pageerror", (e) => out.errors = (out.errors || []).concat(String(e)));
  await page.route("**/supabase-config.js", (route) => route.fulfill({ status: 200, contentType: "application/javascript", body: "window.GATHER_SUPABASE_CONFIG = {};" }));
  await page.route("**/cdn.jsdelivr.net/**", (route) => route.fulfill({ status: 200, contentType: "application/javascript", body: "" }));
  await page.route("**/cdnjs.cloudflare.com/**", (route) => route.fulfill({ status: 200, contentType: "application/javascript", body: "" }));
  await page.route("**/api.rss2json.com/**", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ status: "ok", items: [{ title: "Test world headline about climate talks", link: "https://example.com/a", pubDate: new Date().toUTCString() }] }) }));
  await page.route("**/api.codetabs.com/**", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ status: "ok", items: [] }) }));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("http://127.0.0.1:8770/index.html");
  await page.waitForTimeout(1500);

  await page.locator(".mobile-nav [data-open-search]").click();
  await page.waitForTimeout(700);

  const box = (selector) => page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const b = el.getBoundingClientRect();
    return { top: Math.round(b.top), bottom: Math.round(b.bottom), left: Math.round(b.left), right: Math.round(b.right), h: Math.round(b.height), w: Math.round(b.width) };
  }, selector);

  out.searchOpen = await page.evaluate(() => document.querySelector(".topbar").classList.contains("search-open"));
  out.searchPageHidden = await page.evaluate(() => document.querySelector("#search-page").hidden);
  out.boxes = {
    topbar: await box(".topbar"),
    searchBox: await box(".topbar .search-box"),
    searchPage: await box("#search-page"),
    heading: await box(".search-page-heading"),
    h1: await box("#search-page-title"),
    eyebrow: await box(".search-page-heading .eyebrow"),
    newsSection: await box("#search-world-news"),
  };

  // what element is on top at the heading's centre?
  out.topElementAtHeading = await page.evaluate(() => {
    const h = document.querySelector("#search-page-title");
    if (!h) return null;
    const b = h.getBoundingClientRect();
    const el = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
    return el ? `${el.tagName.toLowerCase()}.${el.className}` : null;
  });

  // Is the back button reachable, or covered by the topbar overlay?
  out.backButtonBox = await box("#back-button");
  out.topElementAtBack = await page.evaluate(() => {
    const b = document.querySelector("#back-button");
    if (!b) return null;
    const r = b.getBoundingClientRect();
    const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return el ? `${el.tagName.toLowerCase()}#${el.id}.${el.className}` : null;
  });
  // Now open the menu or navigate away, does search-open linger?
  await page.locator("#back-button").click({ force: true });
  await page.waitForTimeout(400);
  out.afterBack = await page.evaluate(() => ({
    searchOpen: document.querySelector(".topbar").classList.contains("search-open"),
    searchBoxDisplay: getComputedStyle(document.querySelector(".topbar .search-box")).display,
    feedHidden: document.querySelector("#feed-page").hidden,
  }));

  return out;
}
