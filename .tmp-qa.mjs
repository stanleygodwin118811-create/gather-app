export default async function run(page, ui) {
  const out = { errors: [], consoleErrors: [] };
  page.on("pageerror", (e) => out.errors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error") out.consoleErrors.push(m.text()); });
  await page.route("**/supabase-config.js", (route) => route.fulfill({ status: 200, contentType: "application/javascript", body: "window.GATHER_SUPABASE_CONFIG = {};" }));
  await page.route("**/cdn.jsdelivr.net/**", (route) => route.fulfill({ status: 200, contentType: "application/javascript", body: "" }));
  await page.route("**/cdnjs.cloudflare.com/**", (route) => route.fulfill({ status: 200, contentType: "application/javascript", body: "" }));
  await page.route("**/api.rss2json.com/**", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ status: "ok", items: [{ title: "Test world headline about climate talks", link: "https://example.com/a", pubDate: new Date().toUTCString() }, { title: "Technology breakthrough announced by researchers", link: "https://example.com/b", pubDate: new Date(Date.now() - 3600e3).toUTCString() }] }) }));
  await page.route("**/api.codetabs.com/**", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ status: "ok", items: [] }) }));
  await page.goto("http://127.0.0.1:8770/index.html");
  await page.waitForTimeout(3000);

  out.initial = await page.evaluate(() => ({
    backHidden: document.querySelector("#back-button").hidden,
    feedHasHighlight: !!document.querySelector("#feed-page .world-news-section"),
    searchPageHidden: document.querySelector("#search-page").hidden,
    searchHasHighlight: !!document.querySelector("#search-page .world-news-section"),
  }));

  // Sign up
  await page.locator("#account-button").click();
  await page.waitForTimeout(300);
  await page.locator("#signup-form input[name='name']").fill("Ada Tester");
  await page.locator("#signup-form input[name='email']").fill("ada@example.com");
  await page.locator("#signup-form input[name='password']").fill("password123");
  await page.locator("#signup-form button[type='submit']").click();
  await page.waitForTimeout(500);

  // Composer cancel
  await page.locator("#composer-prompt").click();
  await page.locator("#post-text").fill("Something I might not post");
  out.beforeCancel = await page.evaluate(() => ({ expanded: document.querySelector(".composer").classList.contains("expanded"), text: document.querySelector("#post-text").value }));
  await page.locator("#post-cancel").click();
  await page.waitForTimeout(200);
  out.afterCancel = await page.evaluate(() => ({ expanded: document.querySelector(".composer").classList.contains("expanded"), text: document.querySelector("#post-text").value }));

  // Navigate to marketplace -> back button appears
  await page.locator(".left-sidebar .nav-row[data-view='marketplace']").click();
  await page.waitForTimeout(300);
  out.onMarketplace = await page.evaluate(() => ({ backHidden: document.querySelector("#back-button").hidden, marketHidden: document.querySelector("#marketplace-page").hidden }));
  // Back -> feed
  await page.locator("#back-button").click();
  await page.waitForTimeout(300);
  out.afterBack = await page.evaluate(() => ({ backHidden: document.querySelector("#back-button").hidden, feedHidden: document.querySelector("#feed-page").hidden }));

  // Click search input -> search screen with highlight
  await page.locator("#search-input").click();
  await page.waitForTimeout(600);
  out.searchScreen = await page.evaluate(() => ({
    searchHidden: document.querySelector("#search-page").hidden,
    feedHidden: document.querySelector("#feed-page").hidden,
    backHidden: document.querySelector("#back-button").hidden,
    highlightCards: document.querySelectorAll("#search-page #world-news-strip .news-card, #search-page #world-news-strip .news-lead").length,
    trendingChips: document.querySelectorAll("#search-results .news-trend-chip").length,
    title: document.querySelector("#search-page-title").innerText,
  }));
  await page.screenshot({ path: ".tmp-search.png" });

  // Type query
  await page.locator("#search-input").fill("climate");
  await page.waitForTimeout(500);
  out.searchQuery = await page.evaluate(() => ({
    title: document.querySelector("#search-page-title").innerText,
    sections: [...document.querySelectorAll("#search-results .search-section h2")].map((h) => h.innerText.trim()),
    newsResults: document.querySelectorAll("#search-results .search-news-grid .news-card").length,
  }));

  // Back from search returns to feed
  await page.locator("#back-button").click();
  await page.waitForTimeout(300);
  out.backFromSearch = await page.evaluate(() => ({ backHidden: document.querySelector("#back-button").hidden, feedHidden: document.querySelector("#feed-page").hidden, input: document.querySelector("#search-input").value }));

  // Mobile view
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  await page.locator(".mobile-nav [data-open-search]").click();
  await page.waitForTimeout(500);
  out.mobileSearch = await page.evaluate(() => ({ searchHidden: document.querySelector("#search-page").hidden, backHidden: document.querySelector("#back-button").hidden }));
  await page.screenshot({ path: ".tmp-mobile.png" });

  return out;
}
