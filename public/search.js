const form = document.querySelector(".find");
const input = form.querySelector("input[type=search]");
const results = document.querySelector("#results");
const projects = results.classList.contains("directory");
const limit = Number(form.dataset.limit);
const sort = document.querySelector(".sort a");
const sponsors = [...results.querySelectorAll(".sponsor-slots")];
const pinned =
  results.querySelector(".pinned") || document.createElement("section");
pinned.className = "pinned";
pinned.setAttribute("aria-label", "Pinned projects");

// Restore the server's sort order, even on a bookmarked search or later page.
const rows = [...document.querySelector("#more-results").content.children];
const positions = form.dataset.positions.split(",");
results.querySelectorAll("article, .repo").forEach((row, i) => {
  rows.splice(Number(positions[i]), 0, row);
});
const entries = rows.map((row) => {
  const text = projects
    ? row.querySelector(".author").textContent.slice(1) +
      "/" +
      row.querySelector("h2 a").textContent +
      " " +
      row.querySelector("p").textContent
    : row.querySelector(".repo-name").textContent;
  return { row, text: text.toLowerCase() };
});

const status = document.createElement("span");
status.className = "search-status";
status.setAttribute("role", "status");
form.append(status);

const clear = form.querySelector("a") || document.createElement("a");
clear.textContent = "×";
clear.setAttribute("aria-label", "Clear search");
const base = new URL(form.action);
if (form.elements.sort) base.searchParams.set("sort", "new");
clear.href = base;
clear.addEventListener("click", clearSearch);
function clearSearch(event) {
  event.preventDefault();
  input.value = "";
  input.focus();
  filter();
}

function filter() {
  const query = input.value.trim();
  const needle = query.toLowerCase();
  const url = new URL(base);
  if (query) url.searchParams.set("q", query);
  if (input.value && !clear.isConnected) form.append(clear);
  if (!input.value) clear.remove();
  if (sort) {
    const alternate = new URL(url);
    if (alternate.searchParams.has("sort"))
      alternate.searchParams.delete("sort");
    else alternate.searchParams.set("sort", "new");
    sort.href = alternate;
  }
  const address = url.pathname + url.search + location.hash;

  const matches = [];
  for (const entry of entries) {
    if (!entry.text.includes(needle)) continue;
    matches.push(entry.row);
    if (matches.length > limit) break;
  }

  const visible = matches.slice(0, limit);
  const content = document.createDocumentFragment();
  pinned.replaceChildren();
  for (const row of visible) {
    if (projects && row.querySelector(".pin")) pinned.append(row);
    else content.append(row);
  }
  if (pinned.childElementCount) content.prepend(pinned);
  // Keep the sponsor columns between results on smaller screens.
  if (projects) {
    for (const [i, slot] of sponsors.entries()) {
      const next = visible
        .slice(i === 0 ? 2 : 7)
        .find((row) => row.parentNode === content);
      content.insertBefore(slot, next || null);
    }
  }
  if (!matches.length) {
    const empty = document.createElement("p");
    empty.textContent = projects
      ? "No projects found."
      : "No repositories match your search.";
    if (projects) {
      const reset = document.createElement("a");
      reset.href = base;
      reset.textContent = "View all projects";
      reset.addEventListener("click", clearSearch);
      const wrapper = document.createElement("div");
      wrapper.className = "empty";
      wrapper.append(empty, reset);
      content.append(wrapper);
    } else content.append(empty);
  }
  if (matches.length > limit) {
    const nav = document.createElement("nav");
    nav.className = "pages";
    const next = document.createElement("a");
    url.searchParams.set("page", "2");
    next.href = url;
    next.textContent = "Next →";
    nav.append(next);
    content.append(nav);
  }
  results.replaceChildren(content);
  status.textContent =
    matches.length > limit
      ? "Showing the first " + limit + " results"
      : matches.length + (matches.length === 1 ? " result" : " results");
  history.replaceState(history.state, "", address);
}

const missing = document.querySelector(".missing");
if (missing) {
  input.addEventListener("paste", (event) => {
    const value = event.clipboardData.getData("text").trim();
    if (!/^(?:https?:\/\/)?(?:www\.)?github\.com\//i.test(value)) return;
    event.preventDefault();
    missing.open = true;
    const lookup = missing.querySelector("input");
    lookup.value = value;
    lookup.focus();
  });
}
input.addEventListener("input", filter);
form.addEventListener("submit", (event) => {
  event.preventDefault();
  filter();
});
if (input.value !== input.defaultValue) filter();
