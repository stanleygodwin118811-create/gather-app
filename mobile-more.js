(() => {
  const sheet = document.querySelector("#more-sheet");
  const mobileToggle = document.querySelector("#mobile-more");
  const desktopToggle = document.querySelector("#desktop-more-open");
  if (!sheet) return;
  const setOpen = (open, source = "mobile") => {
    sheet.hidden = !open;
    sheet.classList.toggle("desktop-open", open && source === "desktop");
    if (mobileToggle) mobileToggle.setAttribute("aria-expanded", String(open && source === "mobile"));
    if (desktopToggle) desktopToggle.setAttribute("aria-expanded", String(open && source === "desktop"));
  };
  mobileToggle?.addEventListener("click", () => setOpen(sheet.hidden));
  desktopToggle?.addEventListener("click", () => setOpen(sheet.hidden, "desktop"));
  sheet.addEventListener("click", (event) => {
    if (event.target.closest("[data-more-close], button")) setOpen(false);
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      setOpen(false);
      document.querySelector(".topbar").classList.remove("search-open");
    }
  });
  document.querySelectorAll("[data-open-search]").forEach((button) => {
    button.addEventListener("click", () => {
      const topbar = document.querySelector(".topbar");
      if (window.matchMedia("(max-width: 760px)").matches) topbar.classList.add("search-open");
      document.querySelector("#search-input").focus();
    });
  });
})();
