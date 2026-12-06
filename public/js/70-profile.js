/* Module 70-profile — Profil utilisateur (nom, e-mail, préférences de notification). */
"use strict";
// ---------------------------------------------------------------- mon profil
$("#btn-profile").addEventListener("click", openProfile);

function openProfile() {
  const u = state.me.user;
  const prefs = u.notifications || {};
  $("#profile-body").innerHTML = `
    <form id="profile-form">
      <div class="form-grid">
        <div class="field"><label>Nom d'utilisateur</label>
          <input type="text" id="pf-username" value="${esc(u.username)}" required /></div>
        <div class="field"><label>Nom affiché</label>
          <input type="text" value="${esc(u.displayName)}" disabled title="modifiable par l'administrateur" /></div>
      </div>
      <div class="field mt-8"><label>Adresse e-mail</label>
        <input type="email" id="pf-email" value="${esc(u.email || "")}" placeholder="vous@exemple.com" /></div>
      <div class="section-title"><span>Notifications à recevoir</span></div>
      <div class="perm-grid">
        <label><input type="checkbox" id="pf-n-comment" ${prefs.comment !== false ? "checked" : ""} />
          💬 Nouveau commentaire sur une fiche dont je suis partie (créateur / assigné d'une tâche)</label>
        <label><input type="checkbox" id="pf-n-task" ${prefs.task_assigned !== false ? "checked" : ""} />
          ✅ Une tâche me est assignée</label>
        <label><input type="checkbox" id="pf-n-status" ${prefs.status_change !== false ? "checked" : ""} />
          🔀 Une fiche dont je suis partie change de statut</label>
        <label><input type="checkbox" id="pf-n-email" ${prefs.email ? "checked" : ""} />
          ✉ Recevoir aussi ces notifications par e-mail (nécessite une adresse e-mail renseignée)</label>
      </div>
      <p class="muted mt-8">Les notifications sont visibles dans l'application via la cloche 🔔 en haut à droite.
      Sans serveur SMTP configuré, les e-mails sont écrits dans <code>data/outbox/</code> (mode démo).</p>
      <div id="profile-error" class="error hidden"></div>
      <div class="mt-16"><button type="submit" class="btn btn-primary btn-block">💾 Enregistrer</button></div>
    </form>`;
  show("#modal-profile");
  $("#profile-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    hide("#profile-error");
    try {
      const res = await api("/api/profile", {
        method: "PATCH",
        body: {
          username: $("#pf-username").value,
          email: $("#pf-email").value,
          notifications: {
            comment: $("#pf-n-comment").checked,
            task_assigned: $("#pf-n-task").checked,
            status_change: $("#pf-n-status").checked,
            email: $("#pf-n-email").checked,
          },
        },
      });
      state.me.user = res.user;
      hide("#modal-profile");
      renderTopbar();
      toast("Profil enregistré ✔", "ok");
    } catch (err) {
      const el = $("#profile-error");
      el.textContent = err.message;
      show("#profile-error");
    }
  });
}

