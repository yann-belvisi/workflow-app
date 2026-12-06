/* Module 40-fiche — Modale fiche (champs par section, tâches, commentaires, intérêt) et création. */
"use strict";
// ---------------------------------------------------------------- modale fiche
function fieldInput(field, value, disabled) {
  const v = value ?? field.default ?? "";
  const dis = disabled ? "disabled" : "";
  const lock = disabled ? ' <span class="lock">🔒 non modifiable par votre groupe</span>' : "";
  switch (field.type) {
    case "textarea":
      return `<div class="field full"><label>${esc(field.label)}${field.required ? ' <span class="req">*</span>' : ""}${lock}</label>
        <textarea name="${esc(field.key)}" ${dis}>${esc(v)}</textarea></div>`;
    case "select":
      return `<div class="field"><label>${esc(field.label)}${field.required ? ' <span class="req">*</span>' : ""}${lock}</label>
        <select name="${esc(field.key)}" ${dis}>
          ${(field.options || []).map((o) => `<option value="${esc(o)}" ${o === v ? "selected" : ""}>${esc(o)}</option>`).join("")}
        </select></div>`;
    case "checkbox":
      return `<div class="field"><label>${esc(field.label)}${lock}</label>
        <input type="checkbox" name="${esc(field.key)}" ${v ? "checked" : ""} ${dis} /></div>`;
    default:
      return `<div class="field"><label>${esc(field.label)}${field.required ? ' <span class="req">*</span>' : ""}${lock}</label>
        <input type="${field.type === "number" ? "number" : field.type === "date" ? "date" : "text"}"
          name="${esc(field.key)}" value="${esc(v)}" ${dis} ${field.type === "number" ? 'step="any"' : ""} /></div>`;
  }
}

// Rend les champs du formulaire groupés par « section » (titre de groupe du formulaire)
function fieldsHtmlBySection(values, disabledFor) {
  const groups = [];
  const bySec = new Map();
  for (const fd of state.workflow.fields) {
    const sec = fd.section || "";
    if (!bySec.has(sec)) {
      const arr = [];
      bySec.set(sec, arr);
      groups.push({ sec, fields: arr });
    }
    bySec.get(sec).push(fd);
  }
  return groups.map((g) => `
    ${g.sec ? `<div class="section-title"><span>${esc(g.sec)}</span></div>` : ""}
    <div class="form-grid">${g.fields.map((fd) => fieldInput(fd, values ? values[fd.key] : undefined, disabledFor(fd))).join("")}</div>`).join("");
}

async function openFiche(ficheId) {
  let data;
  try {
    data = await api(`/api/fiches/${ficheId}`);
  } catch (err) {
    toast(err.message, "error");
    return;
  }
  const { fiche, tasks, comments } = data;
  state.fiches = state.fiches.map((f) => (f.id === fiche.id ? fiche : f));

  $("#fiche-title").textContent = fiche.values.titre || "Fiche sans titre";
  const stage = stageById(fiche.stageId);
  const body = $("#fiche-body");
  const creator = fiche.createdByName || "";

  // champs du formulaire (groupés par section)
  const fieldsHtml = fieldsHtmlBySection(fiche.values, (fd) => !canEditField(fd));
  const anyEditable = state.workflow.fields.some(canEditField);

  // étape : modifiable seulement si canChangeStatus
  let stageHtml;
  if (can("canChangeStatus")) {
    const current = stageById(fiche.stageId);
    const allowed = current.next === undefined || current.next === null
      ? state.workflow.stages
      : state.workflow.stages.filter((s) => current.next.includes(s.id));
    stageHtml = `<select id="fiche-stage-select">
      ${state.workflow.stages.map((s) => `<option value="${s.id}" ${s.id === fiche.stageId ? "selected" : ""}
        ${!allowed.some((a) => a.id === s.id) && s.id !== fiche.stageId ? "disabled" : ""}>${esc(s.name)}</option>`).join("")}
    </select>
    <button id="btn-move" class="btn btn-sm btn-primary">Déplacer</button>
    <span class="muted">transitions autorisées : ${esc(allowed.map((s) => s.name).join(", ") || "aucune")}</span>`;
  } else {
    stageHtml = `<span class="muted">🔒 Le changement de statut est réservé aux utilisateurs habilités.</span>`;
  }

  // propriétaire de la fiche : modifiable par l'admin ou le propriétaire actuel
  const ownerId = fiche.ownerId || fiche.createdBy;
  const canEditOwner = can("admin") || ownerId === state.me.user.id;
  const ownerHtml = `<label class="muted" style="display:flex;gap:6px;align-items:center;">👤 Propriétaire
      <select id="fiche-owner" ${canEditOwner ? "" : "disabled"}>
        ${state.users.map((u) => `<option value="${u.id}" ${u.id === ownerId ? "selected" : ""}>${esc(u.displayName)}</option>`).join("")}
      </select>
      ${canEditOwner ? "" : '<span class="muted">(réservé à l\'admin / au propriétaire)</span>'}
    </label>`;

  // tâches
  const usersOptions = `<option value="">— non assignée —</option>` +
    state.users.map((u) => `<option value="${u.id}">${esc(u.displayName)}</option>`).join("");
  const taskRows = tasks.map((t) => `
    <div class="task-item" data-task-id="${t.id}">
      <input type="checkbox" data-role="task-status" ${t.status === "done" ? "checked" : ""}
        title="Terminée" ${can("canManageTasks") || t.assignedTo === state.me.user.id ? "" : "disabled"} />
      <span class="task-title ${t.status === "done" ? "done" : ""}">${esc(t.title)}</span>
      <select data-role="task-assign" ${can("canManageTasks") ? "" : "disabled"}>
        ${usersOptions.replace(`value="${t.assignedTo}"`, `value="${t.assignedTo}" selected`)}
      </select>
      <input type="date" data-role="task-due" value="${esc(t.dueDate || "")}" ${can("canManageTasks") ? "" : "disabled"}
        class="${t.dueDate && t.status !== "done" && t.dueDate < new Date().toISOString().slice(0, 10) ? "overdue" : ""}" />
      ${can("canManageTasks") ? `<button class="btn btn-sm btn-danger" data-role="task-del">✕</button>` : ""}
    </div>`).join("");

  const taskForm = can("canManageTasks") ? `
    <div class="add-row">
      <input type="text" id="new-task-title" placeholder="Nouvelle tâche…" />
      <select id="new-task-assign">${usersOptions}</select>
      <input type="date" id="new-task-due" />
      <button class="btn btn-sm btn-primary" id="btn-add-task">Ajouter</button>
    </div>` : `<p class="muted">🔒 La gestion des tâches est réservée aux utilisateurs habilités.</p>`;

  // intérêts (tout utilisateur connecté peut signifier son intérêt)
  const myId = state.me.user.id;
  const mine = (fiche.interests || []).includes(myId);
  const interestChips = (fiche.interestNames || []).map((u) =>
    `<span class="interest-chip">${esc(u.name)}</span>`).join("");
  const interestsHtml = `
    <div class="section-title"><span>Intérêts manifestés (${fiche.interestCount || 0})</span>
      <button id="btn-interest" class="btn btn-sm ${mine ? "btn-danger" : "btn-primary"}">
        ${mine ? "✋ Retirer mon intérêt" : "🙋 Je manifeste mon intérêt"}</button>
    </div>
    <div class="interest-list">${interestChips || '<p class="muted">Aucun intérêt pour le moment.</p>'}</div>`;

  // commentaires
  const commentRows = comments.map((c) => `
    <div class="comment-item">
      <div class="comment-head">
        <span><strong>${esc(c.authorName)}</strong> ${c.authorGroup ? `· ${esc(c.authorGroup)}` : ""}</span>
        <span>${fmtDateTime(c.createdAt)} ${c.authorId === state.me.user.id || can("admin") ? `<button class="btn btn-sm btn-danger" data-comment-del="${c.id}">✕</button>` : ""}</span>
      </div>
      <div class="comment-text">${esc(c.text)}</div>
    </div>`).join("");
  const commentForm = can("canComment") ? `
    <div class="add-row">
      <textarea id="new-comment-text" placeholder="Écrire un commentaire…"></textarea>
      <button class="btn btn-sm btn-primary" id="btn-add-comment">Commenter</button>
    </div>` : `<p class="muted">🔒 Les commentaires sont réservés aux utilisateurs habilités.</p>`;

  // historique
  const stageName = (id) => (stageById(id)?.name || id);
  const histRows = (fiche.history || []).slice().reverse().map((h) => {
    const who = (userById(h.by)?.displayName) || "?";
    let txt = "";
    if (h.action === "create") txt = `fiche créée dans « ${stageName(h.to)} »`;
    else if (h.action === "move") txt = `déplacée de « ${stageName(h.frm)} » vers « ${stageName(h.to)} »`;
    else if (h.action === "update") txt = `champs modifiés : ${(h.fields || []).join(", ")}`;
    return `<li>${fmtDateTime(h.at)} — <strong>${esc(who)}</strong> : ${esc(txt)}</li>`;
  }).join("");

  body.innerHTML = `
    <div class="fiche-stage-line">
      <span class="stage-pill">${esc(stage?.name || fiche.stageId)}</span>
      ${stageHtml}
      ${ownerHtml}
    </div>
    <div class="fiche-meta">Créée par ${esc(creator)} le ${fmtDate(fiche.createdAt)} · mise à jour le ${fmtDate(fiche.updatedAt)}</div>
    <form id="fiche-form">
      <div class="form-grid">${fieldsHtml}</div>
      ${anyEditable ? `<div class="mt-16"><button type="submit" class="btn btn-primary">💾 Enregistrer les modifications</button></div>` : ""}
    </form>
    ${interestsHtml}
    <div class="section-title"><span>Tâches (${tasks.filter((t) => t.status === "done").length}/${tasks.length})</span></div>
    <div id="task-list">${taskRows || '<p class="muted">Aucune tâche.</p>'}</div>
    ${taskForm}
    <div class="section-title"><span>Commentaires (${comments.length})</span></div>
    <div id="comment-list">${commentRows || '<p class="muted">Aucun commentaire.</p>'}</div>
    ${commentForm}
    ${histRows ? `<div class="section-title"><span>Historique</span></div><ul class="history-list">${histRows}</ul>` : ""}
  `;
  show("#modal-fiche");

  // --- événements de la modale ---
  const stageSelect = $("#fiche-stage-select");
  if (stageSelect) $("#btn-move").addEventListener("click", async () => {
    await moveFiche(fiche.id, stageSelect.value);
    openFiche(fiche.id);
  });

  const ownerSel = $("#fiche-owner");
  if (ownerSel && !ownerSel.disabled) ownerSel.addEventListener("change", async () => {
    try {
      await api(`/api/fiches/${fiche.id}`, { method: "PATCH", body: { ownerId: ownerSel.value } });
      toast("Propriétaire mis à jour ✔", "ok");
      await loadBoard();
      openFiche(fiche.id);
    } catch (err) { toast(err.message, "error"); }
  });

  if (anyEditable) $("#fiche-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const values = {};
    for (const fd of state.workflow.fields) {
      const input = e.target.elements[fd.key];
      if (!input || input.disabled) continue;
      if (fd.type === "checkbox") values[fd.key] = input.checked;
      else values[fd.key] = input.value;
    }
    try {
      await api(`/api/fiches/${fiche.id}`, { method: "PATCH", body: { values } });
      toast("Fiche enregistrée ✔", "ok");
      await loadBoard();
      openFiche(fiche.id);
    } catch (err) { toast(err.message, "error"); }
  });

  $$("#task-list .task-item").forEach((row) => {
    const id = row.dataset.taskId;
    const cb = $('[data-role="task-status"]', row);
    if (cb && !cb.disabled) cb.addEventListener("change", async () => {
      try { await api(`/api/tasks/${id}`, { method: "PATCH", body: { status: cb.checked ? "done" : "todo" } }); await loadBoard(); openFiche(fiche.id); }
      catch (err) { toast(err.message, "error"); }
    });
    const sel = $('[data-role="task-assign"]', row);
    if (sel && !sel.disabled) sel.addEventListener("change", async () => {
      try { await api(`/api/tasks/${id}`, { method: "PATCH", body: { assignedTo: sel.value || null } }); await loadBoard(); openFiche(fiche.id); }
      catch (err) { toast(err.message, "error"); }
    });
    const due = $('[data-role="task-due"]', row);
    if (due && !due.disabled) due.addEventListener("change", async () => {
      try { await api(`/api/tasks/${id}`, { method: "PATCH", body: { dueDate: due.value || null } }); await loadBoard(); openFiche(fiche.id); }
      catch (err) { toast(err.message, "error"); }
    });
    const del = $('[data-role="task-del"]', row);
    if (del) del.addEventListener("click", async () => {
      try { await api(`/api/tasks/${id}`, { method: "DELETE" }); await loadBoard(); openFiche(fiche.id); }
      catch (err) { toast(err.message, "error"); }
    });
  });

  const btnInterest = $("#btn-interest");
  if (btnInterest) btnInterest.addEventListener("click", async () => {
    const mineNow = (fiche.interests || []).includes(state.me.user.id);
    try {
      await api(`/api/fiches/${fiche.id}/interest`, { method: "POST", body: { interested: !mineNow } });
      await loadBoard();
      openFiche(fiche.id);
    } catch (err) { toast(err.message, "error"); }
  });

  const btnAddTask = $("#btn-add-task");
  if (btnAddTask) btnAddTask.addEventListener("click", async () => {
    const title = $("#new-task-title").value.trim();
    if (!title) return toast("Le titre de la tâche est obligatoire.", "error");
    try {
      await api(`/api/fiches/${fiche.id}/tasks`, {
        method: "POST",
        body: { title, assignedTo: $("#new-task-assign").value || null, dueDate: $("#new-task-due").value || null },
      });
      await loadBoard(); openFiche(fiche.id);
    } catch (err) { toast(err.message, "error"); }
  });

  const btnAddComment = $("#btn-add-comment");
  if (btnAddComment) btnAddComment.addEventListener("click", async () => {
    const text = $("#new-comment-text").value.trim();
    if (!text) return toast("Le commentaire ne peut pas être vide.", "error");
    try {
      await api(`/api/fiches/${fiche.id}/comments`, { method: "POST", body: { text } });
      await loadBoard(); openFiche(fiche.id);
    } catch (err) { toast(err.message, "error"); }
  });

  $$("#comment-list [data-comment-del]").forEach((b) => b.addEventListener("click", async () => {
    try { await api(`/api/comments/${b.dataset.commentDel}`, { method: "DELETE" }); await loadBoard(); openFiche(fiche.id); }
    catch (err) { toast(err.message, "error"); }
  }));
}

// ---------------------------------------------------------------- modale nouvelle fiche
function openNewFicheModal() {
  const body = $("#new-fiche-body");
  const fieldsHtml = fieldsHtmlBySection(null, (fd) => !canEditField(fd));
  body.innerHTML = `
    <form id="new-fiche-form">
      <div class="form-grid">${fieldsHtml}</div>
      <p class="muted mt-8">La fiche sera créée dans la première étape du workflow :
        <strong>${esc(state.workflow.stages[0]?.name || "")}</strong></p>
      <div class="mt-16"><button type="submit" class="btn btn-primary btn-block">Créer la fiche</button></div>
    </form>`;
  show("#modal-new");
  $("#new-fiche-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const values = {};
    for (const fd of state.workflow.fields) {
      const input = e.target.elements[fd.key];
      if (!input || input.disabled) continue;
      if (fd.type === "checkbox") values[fd.key] = input.checked;
      else if (input.value !== "") values[fd.key] = input.value;
    }
    try {
      const { fiche } = await api("/api/fiches", { method: "POST", body: { values } });
      hide("#modal-new");
      toast("Fiche créée ✔", "ok");
      await loadBoard();
      openFiche(fiche.id);
    } catch (err) { toast(err.message, "error"); }
  });
}

