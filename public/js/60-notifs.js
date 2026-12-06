/* Module 60-notifs — Notifications (badge, panneau, marquer comme lu). */
"use strict";
// ---------------------------------------------------------------- notifications
async function loadNotifs() {
  try {
    const d = await api("/api/notifications");
    state.notifs = d.notifications;
    state.unread = d.unread;
    renderNotifBadge();
    if (!document.querySelector("#notif-panel").classList.contains("hidden")) renderNotifList();
  } catch (e) { /* silencieux (ex: session expirée) */ }
}

function renderNotifBadge() {
  const b = $("#notif-badge");
  b.textContent = state.unread;
  b.classList.toggle("hidden", state.unread === 0);
}

const NOTIF_ICONS = { comment: "💬", task_assigned: "✅", status_change: "🔀" };

function renderNotifList() {
  const list = $("#notif-list");
  if (!state.notifs.length) {
    list.innerHTML = '<p class="muted" style="padding:14px;">Aucune notification.</p>';
    return;
  }
  list.innerHTML = state.notifs.map((n) => `
    <div class="notif-item ${n.read ? "" : "unread"}" data-notif-id="${esc(n.id)}" data-fiche-id="${esc(n.ficheId)}">
      <span class="notif-icon">${NOTIF_ICONS[n.type] || "🔔"}</span>
      <div class="notif-body">
        <div class="notif-title">${esc(n.title)}</div>
        <div class="notif-msg">${esc(n.message)}</div>
        <div class="notif-date">${fmtDateTime(n.createdAt)}${n.emailSent ? " · ✉ envoyé" : ""}</div>
      </div>
    </div>`).join("");
  $$("#notif-list .notif-item").forEach((item) => item.addEventListener("click", async () => {
    try { await api("/api/notifications/read", { method: "POST", body: { id: item.dataset.notifId } }); } catch (e) { /* ignore */ }
    $("#notif-panel").classList.add("hidden");
    loadNotifs();
    if (item.dataset.ficheId) openFiche(item.dataset.ficheId);
  }));
}

$("#btn-notifs").addEventListener("click", (e) => {
  e.stopPropagation();
  const p = $("#notif-panel");
  p.classList.toggle("hidden");
  if (!p.classList.contains("hidden")) renderNotifList();
});
document.addEventListener("click", (e) => {
  if (!e.target.closest("#notif-panel") && !e.target.closest("#btn-notifs")) {
    $("#notif-panel").classList.add("hidden");
  }
});
$("#btn-notif-readall").addEventListener("click", async () => {
  try { await api("/api/notifications/read", { method: "POST", body: {} }); } catch (e) { /* ignore */ }
  loadNotifs();
  renderNotifList();
});

