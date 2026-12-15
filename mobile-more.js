(() => {
  const sheet = document.querySelector("#more-sheet");
  const toggle = document.querySelector("#mobile-more");
  if (!sheet || !toggle) return;
  const setOpen = (open) => { sheet.hidden = !open; toggle.setAttribute("aria-expanded", String(open)); };
  toggle.addEventListener("click", () => setOpen(sheet.hidden));
  sheet.addEventListener("click", (event) => {
    if (event.target.closest("[data-more-close], button")) setOpen(false);
  });
  document.addEventListener("keydown", (event) => { if (event.key === "Escape") setOpen(false); });
})();
