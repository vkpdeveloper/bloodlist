const dialog = document.querySelector("#sponsor");
function openSponsorLink() {
  if (location.hash === "#sponsor" && !dialog.open) dialog.showModal();
}
openSponsorLink();
window.addEventListener("hashchange", openSponsorLink);
dialog.addEventListener("close", () => {
  if (location.hash === "#sponsor")
    history.replaceState(
      history.state,
      "",
      location.pathname + location.search,
    );
});
