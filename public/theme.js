// Runs before the page draws, so it never flashes the wrong theme.
(() => {
  let saved = null;
  try { saved = localStorage.getItem("rf-theme"); } catch { /* private window */ }
  const root = document.documentElement;
  if (saved === "light" || saved === "dark") root.dataset.theme = saved;
  else if (!root.dataset.theme) root.dataset.theme = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
})();
