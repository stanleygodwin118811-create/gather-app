/* World news: live headlines from around the world for the highlight strip,
   trending list and search results. Several free public RSS-to-JSON proxies
   are tried in turn (no API key needed); when every source is unreachable
   a small curated offline set keeps the UI useful. */
(() => {
  const CACHE_KEY = "gather-world-news-v1";
  const CACHE_TTL_MS = 60 * 60 * 1000;
  const MAX_ITEMS = 40;

  // Each feed is one "source" and has a topic so the UI can group trends.
  const FEEDS = [
    { source: "BBC News", url: "https://feeds.bbci.co.uk/news/world/rss.xml", topic: "World", topicLabel: "World" },
    { source: "BBC News", url: "https://feeds.bbci.co.uk/news/business/rss.xml", topic: "Business", topicLabel: "Business" },
    { source: "BBC News", url: "https://feeds.bbci.co.uk/news/technology/rss.xml", topic: "Technology", topicLabel: "Technology" },
    { source: "BBC Sport", url: "https://feeds.bbci.co.uk/sport/rss.xml", topic: "Sports", topicLabel: "Sports" },
    { source: "BBC News", url: "https://feeds.bbci.co.uk/news/science_and_environment/rss.xml", topic: "Science", topicLabel: "Science" },
    { source: "BBC News", url: "https://feeds.bbci.co.uk/news/health/rss.xml", topic: "Health", topicLabel: "Health" },
    { source: "BBC News", url: "https://feeds.bbci.co.uk/news/entertainment_and_arts/rss.xml", topic: "Entertainment", topicLabel: "Entertainment" },
    { source: "Al Jazeera", url: "https://www.aljazeera.com/xml/rss/all.xml", topic: "World", topicLabel: "World" },
    { source: "NPR", url: "https://feeds.npr.org/1001/rss.xml", topic: "Politics", topicLabel: "Politics" },
  ];

  // Free CORS-enabled RSS-to-JSON proxies, tried in order per feed.
  const PROXIES = [
    (feedUrl) => `https://api.rss2json.com/v1/api.json?rss_url=${encodeURIComponent(feedUrl)}&count=10`,
    (feedUrl) => `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(feedUrl)}`,
  ];

  const FALLBACK_NEWS = [
    { title: "World leaders gather for climate talks as new emissions targets are debated", source: "BBC News", topic: "World", link: "https://www.bbc.com/news/world", author: "BBC News" },
    { title: "Global markets steady as central banks signal a pause in rate rises", source: "BBC News", topic: "Business", link: "https://www.bbc.com/business", author: "BBC News" },
    { title: "New AI model shows faster reasoning on everyday tasks, researchers say", source: "BBC News", topic: "Technology", link: "https://www.bbc.com/innovation", author: "Tech Desk" },
    { title: "Scientists confirm record ocean temperatures for a third month running", source: "Al Jazeera", topic: "Science", link: "https://www.aljazeera.com/", author: "Science Desk" },
    { title: "Underdogs stun favourites in a dramatic weekend of cup football", source: "BBC Sport", topic: "Sports", link: "https://www.bbc.com/sport", author: "Sports Desk" },
    { title: "Film festival opens with a wave of new voices and sold-out premieres", source: "BBC News", topic: "Entertainment", link: "https://www.bbc.com/culture", author: "Culture Desk" },
    { title: "Health agencies urge seasonal vaccination ahead of winter flu surge", source: "BBC News", topic: "Health", link: "https://www.bbc.com/news/health", author: "Health Desk" },
    { title: "Election monitors report record turnout in early voting across three regions", source: "NPR", topic: "Politics", link: "https://www.npr.org/sections/politics/", author: "NPR" },
    { title: "Electric vehicle sales pass a new milestone as prices fall", source: "BBC News", topic: "Business", link: "https://www.bbc.com/business", author: "Business Desk" },
    { title: "Space agency releases first images from a newly launched telescope", source: "BBC News", topic: "Science", link: "https://www.bbc.com/news/science_and_environment", author: "Science Desk" },
  ].map((item, index) => ({ ...item, id: `fallback-${index}`, publishedAt: new Date(Date.now() - index * 36e5).toISOString(), imageUrl: "" }));

const TRENDING_TOPICS = ["World", "Technology", "Business", "Sports", "Science", "Entertainment", "Health", "Politics"];

// Topics that are restricted for users under 18.
const RESTRICTED_TOPICS_FOR_MINORS = new Set(["Politics"]);

let cache = { fetchedAt: 0, items: [] };
let loadingPromise = null;
let proxyIndex = 0;
let userAgeGroup = "adult";
const listeners = new Set();

function setUserAgeGroup(ageGroup) {
  userAgeGroup = ageGroup;
}

function isTopicAllowed(topic) {
  if (userAgeGroup === "adult") return true;
  return !RESTRICTED_TOPICS_FOR_MINORS.has(topic);
}

function filterByAge(items) {
  if (userAgeGroup === "adult") return items;
  return items.filter((item) => isTopicAllowed(item.topic));
}

  function stripHtml(value) {
    return String(value ?? "").replace(/<[^>]*>/g, " ").replace(/&[a-z#0-9]+;/gi, " ").replace(/\s+/g, " ").trim();
  }

  function safeUrl(value) {
    if (typeof value !== "string") return "";
    try {
      const url = new URL(value);
      return url.protocol === "https:" || url.protocol === "http:" ? url.href : "";
    } catch (error) {
      return "";
    }
  }

  function readCache() {
    try {
      const stored = JSON.parse(localStorage.getItem(CACHE_KEY));
      if (stored && Array.isArray(stored.items) && typeof stored.fetchedAt === "number") return stored;
    } catch (error) {
      console.warn("Could not read the news cache.", error);
    }
    return { fetchedAt: 0, items: [] };
  }

  function writeCache() {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
    } catch (error) {
      console.warn("Could not save the news cache.", error);
    }
  }

  function normalizeItem(raw, feed, index) {
    const title = stripHtml(raw.title || raw.title_text || "");
    if (!title) return null;
    const published = Date.parse(raw.pubDate || raw.isoDate || raw.published_at || raw.published || raw.date || "");
    const thumbnail = raw.thumbnail || raw.image_url || raw.imageUrl || (raw.enclosure && (raw.enclosure.link || raw.enclosure.url)) || (raw.media && raw.media.thumbnail) || "";
    const rawLink = raw.link || raw.guid || "";
    return {
      id: `${feed.source}:${index}:${title.slice(0, 40)}`,
      title,
      source: feed.source,
      topic: feed.topic,
      topicLabel: feed.topicLabel,
      link: safeUrl(typeof rawLink === "object" ? rawLink.href || rawLink.url : rawLink),
      author: stripHtml(raw.author || raw.creator || feed.source),
      publishedAt: Number.isFinite(published) ? new Date(published).toISOString() : new Date().toISOString(),
      imageUrl: safeUrl(thumbnail),
    };
  }

  function parseRssXml(xmlText, feed) {
    if (!xmlText || !/<item[\s>]/i.test(xmlText)) return [];
    // DOMParser is available in browsers; this module only runs there.
    const doc = new DOMParser().parseFromString(xmlText, "text/xml");
    if (doc.querySelector("parsererror")) return [];
    return [...doc.querySelectorAll("rss > channel > item, feed > entry")].slice(0, 10).map((node, index) => {
      const text = (tag) => node.querySelector(tag)?.textContent || "";
      const enclosure = node.querySelector("enclosure");
      return normalizeItem({
        title: text("title"),
        link: node.querySelector("link")?.getAttribute("href") || text("link") || node.querySelector("guid")?.textContent || "",
        pubDate: text("pubDate") || text("published") || text("updated"),
        author: text("author") || text("dc\\:creator"),
        thumbnail: enclosure?.getAttribute("url") || "",
      }, feed, index);
    }).filter(Boolean);
  }

  async function fetchFeedWithProxy(feed, proxyFn) {
    const response = await fetch(proxyFn(feed.url), { cache: "no-store" });
    if (!response.ok) throw new Error(`News proxy responded ${response.status}`);
    const text = await response.text();
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch (error) {
      return parseRssXml(text, feed);
    }
    if (parsed && parsed.status === "ok" && Array.isArray(parsed.items)) {
      return parsed.items.slice(0, 10).map((item, index) => normalizeItem(item, feed, index)).filter(Boolean);
    }
    if (parsed && typeof parsed.contents === "string") return parseRssXml(parsed.contents, feed);
    if (typeof text === "string" && text.trim().startsWith("<?xml")) return parseRssXml(text, feed);
    return [];
  }

  async function fetchFeed(feed) {
    for (let attempt = 0; attempt < PROXIES.length; attempt += 1) {
      const index = (proxyIndex + attempt) % PROXIES.length;
      try {
        const items = await fetchFeedWithProxy(feed, PROXIES[index]);
        if (items.length) return items;
      } catch (error) {
        // Try the next proxy.
      }
    }
    return [];
  }

  function dedupe(items) {
    const seen = new Set();
    const result = [];
    for (const item of items) {
      const key = item.title.toLowerCase().slice(0, 70);
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(item);
    }
    return result;
  }

  async function refresh() {
    if (loadingPromise) return loadingPromise;
    loadingPromise = (async () => {
      const results = await Promise.all(FEEDS.map(fetchFeed));
      const live = dedupe(results.flat()).sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
      if (live.length) proxyIndex = (proxyIndex + 1) % PROXIES.length;
      const items = (live.length ? live : FALLBACK_NEWS).slice(0, MAX_ITEMS);
      cache = { fetchedAt: Date.now(), items };
      writeCache();
      listeners.forEach((listener) => {
        try { listener(filterByAge(cache.items)); } catch (error) { console.error(error); }
      });
      return cache.items;
    })();
    try {
      return await loadingPromise;
    } finally {
      loadingPromise = null;
    }
  }

  async function load() {
    if (!cache.items.length) cache = readCache();
    const fresh = cache.items.length && Date.now() - cache.fetchedAt < CACHE_TTL_MS;
    if (fresh) return filterByAge(cache.items);
    // Show cached/fallback immediately, refresh in the background when possible.
    void refresh();
    return cache.items.length ? filterByAge(cache.items) : filterByAge(FALLBACK_NEWS);
  }

  function trendingTopics(items) {
    const allowed = filterByAge(items);
    const counts = new Map();
    allowed.forEach((item) => {
      if (!item.topic) return;
      const entry = counts.get(item.topic) || { topic: item.topic, label: item.topicLabel || item.topic, count: 0 };
      entry.count += 1;
      counts.set(item.topic, entry);
    });
    const topics = [...counts.values()].sort((a, b) => b.count - a.count);
    return topics.length ? topics : TRENDING_TOPICS.map((topic) => ({ topic, label: topic, count: 1 }));
  }

  function trendingForRegion(country, items) {
    const topics = trendingTopics(items);
    return { country: country || "Global", topics };
  }

  function search(query, items = cache.items.length ? cache.items : FALLBACK_NEWS) {
    const q = String(query || "").trim().toLowerCase();
    if (!q) return [];
    const allowed = filterByAge(items);
    const words = q.split(/\s+/).filter((word) => word.length > 1);
    return allowed.map((item) => {
      const haystack = `${item.title} ${item.source} ${item.topicLabel} ${item.author}`.toLowerCase();
      let score = 0;
      if (item.title.toLowerCase().includes(q)) score += 5;
      if (item.topicLabel.toLowerCase() === q) score += 4;
      words.forEach((word) => { if (haystack.includes(word)) score += 1; });
      return { item, score };
    }).filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score || Date.parse(b.item.publishedAt) - Date.parse(a.item.publishedAt))
      .map((entry) => entry.item);
  }

  function relativeTime(value) {
    const time = Date.parse(value);
    if (!Number.isFinite(time)) return "";
    const seconds = Math.max(0, Math.floor((Date.now() - time) / 1000));
    if (seconds < 60) return "Just now";
    if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
    if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
    return `${Math.floor(seconds / 86400)}d ago`;
  }

  function subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  window.GatherNews = { load, refresh, search, trendingTopics, trendingForRegion, relativeTime, subscribe, setUserAgeGroup, getItems: () => filterByAge(cache.items.length ? cache.items : FALLBACK_NEWS), fallback: FALLBACK_NEWS, topics: TRENDING_TOPICS };
})();
