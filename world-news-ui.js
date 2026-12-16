/* Renders the World news highlight strip, Trending list and news search
   results. Shared by both the Supabase-backed app and the local demo. */
(() => {
  const News = window.GatherNews;

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, (character) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[character]);
  }

  function safeUrl(value) {
    if (typeof value !== "string" || !value) return "";
    try {
      const url = new URL(value, window.location.href);
      return url.protocol === "https:" || url.protocol === "http:" ? url.href : "";
    } catch (error) {
      return "";
    }
  }

  function newsCard(item, extraClass = "") {
    const link = safeUrl(item.link);
    const image = safeUrl(item.imageUrl);
    const tag = `<span class="news-tag">${escapeHtml(item.topicLabel || item.topic || "World")}</span>`;
    const meta = `<span class="news-meta">${escapeHtml(item.source || "News")} · ${escapeHtml(News.relativeTime(item.publishedAt))}</span>`;
    const body = `${image ? `<span class="news-thumb" style="background-image:url('${escapeHtml(image)}')" role="img" aria-label=""></span>` : `<span class="news-thumb news-thumb-fallback" aria-hidden="true">${escapeHtml((item.source || "N").slice(0, 1))}</span>`}
      <span class="news-card-copy">${tag}<strong>${escapeHtml(item.title)}</strong>${meta}</span>`;
    if (link) {
      return `<a class="news-card ${extraClass}" href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer">${body}</a>`;
    }
    return `<article class="news-card ${extraClass}">${body}</article>`;
  }

  function renderHighlight(items) {
    const strip = document.querySelector("#world-news-strip");
    if (!strip) return;
    if (!items.length) {
      strip.innerHTML = `<p class="news-empty">No headlines right now. Check back in a moment.</p>`;
      return;
    }
    const lead = items[0];
    const rest = items.slice(1, 12);
    const leadLink = safeUrl(lead.link);
    const leadImage = safeUrl(lead.imageUrl);
    const leadBody = `
      ${leadImage ? `<span class="news-lead-image" style="background-image:url('${escapeHtml(leadImage)}')" role="img" aria-label=""></span>` : ""}
      <span class="news-lead-copy">
        <span class="news-tag">${escapeHtml(lead.topicLabel || "World")}</span>
        <strong>${escapeHtml(lead.title)}</strong>
        <span class="news-meta">${escapeHtml(lead.source || "News")} · ${escapeHtml(News.relativeTime(lead.publishedAt))}</span>
      </span>`;
    const leadHtml = leadLink
      ? `<a class="news-lead" href="${escapeHtml(leadLink)}" target="_blank" rel="noopener noreferrer">${leadBody}</a>`
      : `<article class="news-lead">${leadBody}</article>`;
    strip.innerHTML = `
      <div class="news-highlight">${leadHtml}</div>
      <div class="news-strip" role="list">${rest.map((item) => newsCard(item, "news-card-compact")).join("")}</div>
      <div class="news-trending-row" aria-label="Trending topics">${News.trendingTopics(items).slice(0, 8).map((entry) => `<button type="button" class="news-trend-chip" data-news-topic="${escapeHtml(entry.label)}">#${escapeHtml(entry.label)}</button>`).join("")}</div>
    `;
  }

  function renderTrending(items) {
    const root = document.querySelector("#trending-news-list");
    if (!root) return;
    const topics = News.trendingTopics(items).slice(0, 6);
    const topStories = [...items].sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt)).slice(0, 4);
    root.innerHTML = `
      <div class="trending-topics">${topics.map((entry) => `<button type="button" class="news-trend-chip" data-news-topic="${escapeHtml(entry.label)}"><span>#${escapeHtml(entry.label)}</span><small>${entry.count} ${entry.count === 1 ? "story" : "stories"}</small></button>`).join("")}</div>
      <div class="trending-stories">${topStories.map((item) => newsCard(item, "news-card-trending")).join("")}</div>
    `;
  }

  function renderTrendingByRegion(country, items) {
    const root = document.querySelector("#trending-by-region");
    if (!root) return;
    const { country: region, topics } = News.trendingForRegion(country, items);
    const topStories = [...items].sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt)).slice(0, 4);
    root.innerHTML = `
      <div class="trending-region-heading">
        <h2>Trending from ${escapeHtml(region)}</h2>
      </div>
      <div class="trending-topics">${topics.slice(0, 6).map((entry) => `<button type="button" class="news-trend-chip" data-news-topic="${escapeHtml(entry.label)}"><span>#${escapeHtml(entry.label)}</span><small>${entry.count} ${entry.count === 1 ? "story" : "stories"}</small></button>`).join("")}</div>
      <div class="trending-stories">${topStories.map((item) => newsCard(item, "news-card-trending")).join("")}</div>
    `;
  }

  function renderAll(items) {
    renderHighlight(items);
    renderTrending(items);
  }

  function newsSearchHtml(query) {
    const results = News.search(query);
    if (!results.length) {
      return `<p class="search-empty">No world news matches “${escapeHtml(query)}” right now. Try a topic like World, Technology, Business or Sports.</p>`;
    }
    return `<div class="search-news-grid">${results.slice(0, 12).map((item) => newsCard(item)).join("")}</div>`;
  }

  function mount() {
    if (!News) return;
    const initial = News.getItems();
    if (initial.length) renderAll(initial);
    News.subscribe(renderAll);
    News.load().then((items) => { if (items && items.length) renderAll(items); });

    // Trending topic chips set the search box and trigger search from anywhere.
    document.addEventListener("click", (event) => {
      const chip = event.target.closest("[data-news-topic]");
      if (!chip) return;
      const input = document.querySelector("#search-input");
      if (!input) return;
      input.value = chip.dataset.newsTopic;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      if (window.matchMedia("(max-width: 760px)").matches) document.querySelector(".topbar")?.classList.add("search-open");
      input.focus();
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
    // Keep the floating mobile search box open while the search box has focus or text,
    // so the user can clear the query without it vanishing mid-edit.
    const input = document.querySelector("#search-input");
    const syncMobileSearch = () => {
      const topbar = document.querySelector(".topbar");
      if (!topbar || !window.matchMedia("(max-width: 760px)").matches) return;
      if (input.value.trim() || document.activeElement === input) topbar.classList.add("search-open");
      else topbar.classList.remove("search-open");
    };
    input?.addEventListener("input", syncMobileSearch);
    input?.addEventListener("focus", syncMobileSearch);
    input?.addEventListener("blur", syncMobileSearch);
    input?.addEventListener("search", syncMobileSearch);
    // Leaving the search page (back button, nav) closes the floating box.
    const observer = new MutationObserver(() => {
      const page = document.querySelector("#search-page");
      if (page && page.hidden) document.querySelector(".topbar")?.classList.remove("search-open");
    });
    const page = document.querySelector("#search-page");
    if (page) observer.observe(page, { attributes: true, attributeFilter: ["hidden"] });
    document.querySelector("#trending-refresh")?.addEventListener("click", () => {
      refreshTrending();
      const toast = document.querySelector("#toast");
      if (toast) {
        toast.textContent = "Trending news refreshed.";
        toast.classList.add("show");
        window.setTimeout(() => toast.classList.remove("show"), 2400);
      }
    });
  }

  function refreshTrending() {
    if (!News) return;
    Promise.resolve(News.refresh()).then((items) => { if (items && items.length) renderAll(items); });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount);
  else mount();

  window.GatherNewsUI = { escapeHtml, safeUrl, newsCard, renderHighlight, renderTrending, renderTrendingByRegion, renderAll, newsSearchHtml, refreshTrending };
})();
