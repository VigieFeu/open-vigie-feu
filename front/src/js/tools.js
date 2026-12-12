// ==========================================================
// OpenVigieFeu — menu d'outils
// Chaque bouton du menu active / désactive un outil.
// L'état est porté par l'attribut aria-pressed du bouton.
//
// Pour brancher un outil, écouter l'événement "tool-toggle" :
//   document.addEventListener("tool-toggle", (e) => {
//     if (e.detail.tool === "geocodeur") { ... e.detail.active ... }
//   });
// ==========================================================

const buttons = document.querySelectorAll(".tool-toggle");

function setActive(button, active) {
  button.setAttribute("aria-pressed", String(active));
  document.dispatchEvent(
    new CustomEvent("tool-toggle", {
      detail: { tool: button.dataset.tool, active },
    })
  );
}

buttons.forEach((button) => {
  button.addEventListener("click", () => {
    const active = button.getAttribute("aria-pressed") !== "true";

    // Les outils qui utilisent les clics sur la carte (data-map-click) sont
    // exclusifs : en activer un désactive les autres.
    if (active && button.hasAttribute("data-map-click")) {
      buttons.forEach((other) => {
        if (
          other !== button &&
          other.hasAttribute("data-map-click") &&
          other.getAttribute("aria-pressed") === "true"
        ) {
          setActive(other, false);
        }
      });
    }

    setActive(button, active);
  });
});

// La touche Échap ferme les outils ouverts (sauf si un outil l'a déjà utilisée,
// par exemple le géocodeur pour fermer sa liste de résultats)
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || event.defaultPrevented) return;
  buttons.forEach((button) => {
    if (button.getAttribute("aria-pressed") === "true") setActive(button, false);
  });
});
