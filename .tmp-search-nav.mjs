export default async function run(page) {
  const out = {};
  page.on("pageerror", (e) => out.errors = (out.errors || []).concat(String(e)));
  await page.route("**/supabase-config.js", (route) => route.fulfill({ status: 200, contentType: "application/javascript", body: "window.GATHER_SUPABASE_CONFIG = {};" }));
  await page.route("**/cdn.jsdelivr.net/**", (route) => route.fulfill({ status: 200, contentType: "application/javascript", body: "" }));
  await page.route("**/cdnjs.cloudflare.com/**", (route) => route.fulfill({ status: 200, contentType: "application/javascript", body: "" }));
  const items = Array.from({ length: 10 }, (_, i) => ({
    title: `Headline number ${i + 1}: a fairly long world news headline about talks, trade and climate`,
    link: `https://example.com/${i}`,
    pubDate: new Date(Date.now() - i * 3600e3).toUTCString(),
  }));
  await page.route("**/api.rss2json.com/**", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ status: "ok", items }) }));
  await page.route("**/api.codetabs.com/**", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ status: "ok", items: [] }) }));

  const measure = (label) => page.evaluate((l) => {
    const b = (sel) => { const el = document.querySelector(sel); if (!el) return null; const r = el.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), h: Math.round(r.height), display: getComputedStyle(el).display }; };
    return {
      label: l, viewportH: innerHeight, docScrollH: document.documentElement.scrollHeight,
      searchPage: b("#search-page"), highlight: b("#world-news-strip"), lead: b(".news-lead"), nav: b(".mobile-nav"),
      navVisible: (() => { const n = document.querySelector(".mobile-nav"); if (!n) return null; const r = n.getBoundingClientRect(); return r.bottom <= innerHeight + 1 && r.top >= 0 && getComputedStyle(n).display !== "none"; })()
    };
  }, label);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("http://127.0.0.1:8770/index.html");
  await page.waitForTimeout(1500);
  await page.locator(".mobile-nav [data-open-search]").click();
  await page.waitForTimeout(800);
  out.mobile = await measure("390x844 search, empty query");
  out.backTop = await page.evaluate(() => { const b = document.querySelector("#back-button").getBoundingClientRect(); const el = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return el ? (el.closest("#back-button") ? "back-button" : el.tagName + "." + el.className) : null; });
  await page.screenshot({ path: ".tmp-search-nav.png" });

  await page.setViewportSize({ width: 390, height: 667 });
  await page.waitForTimeout(300);
  out.small = await measure("390x667 search, empty query");

  await page.setViewportSize({ width: 360, height: 640 });
  await page.waitForTimeout(300);
  out.smaller = await measure("360x640 search, empty query");

  // feed still has the full highlight (lead + strip + chips)
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.locator("#back-button").click();
  await page.waitForTimeout(500);
  out.feedHighlight = await page.evaluate(() => ({ strip: getComputedStyle(document.querySelector(".news-strip")).display, chips: getComputedStyle(document.querySelector(".news-trending-row")).display, lead: !!document.querySelector(".news-lead") }));
  return out;
}
