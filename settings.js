(() => {
  const storageKey = "gather-social-settings-v1";
  const defaults = {
    theme: "system",
    reduceMotion: false,
    showBadges: true,
    browserAlerts: false,
  };

  function loadPreferences() {
    const stored = localStorage.getItem(storageKey);
    if (!stored) return { ...defaults };
    try {
      const value = JSON.parse(stored);
      return {
        theme: ["system", "light", "dark"].includes(value.theme) ? value.theme : defaults.theme,
        reduceMotion: value.reduceMotion === true,
        showBadges: value.showBadges !== false,
        browserAlerts: value.browserAlerts === true,
      };
    } catch (error) {
      console.warn("Could not load Gather settings.", error);
      return { ...defaults };
    }
  }

  let preferences = loadPreferences();

  function applyPreferences() {
    const systemDark = window.matchMedia?.("(prefers-color-scheme: dark)").matches || false;
    const darkMode = preferences.theme === "dark" || (preferences.theme === "system" && systemDark);
    document.documentElement.classList.toggle("theme-dark", darkMode);
    document.body.classList.toggle("theme-dark", darkMode);
    document.body.classList.toggle("reduce-motion", preferences.reduceMotion);
    document.querySelectorAll(".notification-dot").forEach((dot) => {
      dot.hidden = !preferences.showBadges;
    });
  }

  function syncControls() {
    const darkMode = document.querySelector("#setting-dark-mode");
    const reducedMotion = document.querySelector("#setting-reduced-motion");
    const badges = document.querySelector("#setting-show-badges");
    const browserAlerts = document.querySelector("#setting-browser-alerts");
    const systemDark = window.matchMedia?.("(prefers-color-scheme: dark)").matches || false;
    if (darkMode) darkMode.checked = preferences.theme === "dark" || (preferences.theme === "system" && systemDark);
    if (reducedMotion) reducedMotion.checked = preferences.reduceMotion;
    if (badges) badges.checked = preferences.showBadges;
    if (browserAlerts) browserAlerts.checked = preferences.browserAlerts;
  }

  function setPreference(name, value) {
    if (name === "theme" && !["system", "light", "dark"].includes(value)) {
      throw new TypeError("Choose a supported theme.");
    }
    if (name !== "theme" && !["reduceMotion", "showBadges", "browserAlerts"].includes(name)) {
      throw new TypeError("Choose a supported Gather setting.");
    }
    if (name !== "theme" && typeof value !== "boolean") {
      throw new TypeError("This Gather setting must be on or off.");
    }
    const next = { ...preferences, [name]: value };
    localStorage.setItem(storageKey, JSON.stringify(next));
    preferences = next;
    applyPreferences();
    syncControls();
  }

  if (typeof window.matchMedia === "function") {
    const systemTheme = window.matchMedia("(prefers-color-scheme: dark)");
    systemTheme.addEventListener?.("change", () => {
      if (preferences.theme === "system") applyPreferences();
    });
  }

  applyPreferences();
  window.GatherSettings = Object.freeze({
    get: (name) => preferences[name],
    set: setPreference,
    syncControls,
  });
})();
