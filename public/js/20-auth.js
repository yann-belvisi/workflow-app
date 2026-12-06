/* Module 20-auth — Authentification, barre supérieure, gestion globale des modales. */
"use strict";
// ---------------------------------------------------------------- authentification
async function init() {
  try {
    const me = await api("/api/me");
    onLoggedIn(me);
  } catch (e) {
    showLogin();
  }
}

function showLogin() {
  hide("#topbar"); hide("#view-board"); hide("#view-admin");
  show("#view-login");
}

function onLoggedIn(me) {
  state.me = me;
  state.workflow = me.workflow;
  state.users = me.users || [];
  show("#view-login"); hide("#view-login");
  show("#topbar"); show("#view-board"); hide("#view-admin");
  renderTopbar();
  loadBoard();
  loadNotifs();
  setInterval(loadNotifs, 30000); // rafraîchit le badge toutes les 30 s
}

function renderTopbar() {
  const u = state.me.user;
  $("#me-chip").innerHTML =
    `${esc(u.displayName)} <span class="role-badge">${esc(state.me.group.label)}</span>`;
  const btnNew = $("#btn-new-fiche");
  btnNew.classList.toggle("hidden", !can("canCreateFiche"));
  $("#btn-admin").classList.toggle("hidden", !(can("canManageUsers") || can("canEditWorkflow")));
}

$("#login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  hide("#login-error");
  try {
    const me = await api("/api/login", {
      method: "POST",
      body: { username: $("#login-username").value, password: $("#login-password").value },
    });
    onLoggedIn(me);
  } catch (err) {
    const el = $("#login-error");
    el.textContent = err.message;
    show("#login-error");
  }
});

$("#btn-logout").addEventListener("click", async () => {
  try { await api("/api/logout", { method: "POST" }); } catch (e) { /* ignore */ }
  state.me = null;
  showLogin();
});

$("#btn-new-fiche").addEventListener("click", () => openNewFicheModal());
$("#btn-admin").addEventListener("click", () => openAdmin());
$("#btn-back-board").addEventListener("click", () => {
  hide("#view-admin"); show("#view-board"); loadBoard();
});

// fermeture des modales
document.addEventListener("click", (e) => {
  const btn = e.target.closest(".modal-close");
  if (btn) hide("#" + btn.dataset.close);
  if (e.target.classList?.contains("modal-overlay")) e.target.classList.add("hidden");
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") $$(".modal-overlay").forEach((m) => m.classList.add("hidden"));
});

