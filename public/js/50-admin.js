/* Module 50-admin — Administration : utilisateurs, groupes, définition du workflow. */
"use strict";
// ---------------------------------------------------------------- administration
$$(".tab").forEach((t) => t.addEventListener("click", () => {
  $$(".tab").forEach((x) => x.classList.remove("active"));
  t.classList.add("active");
  ["users", "groups", "workflow"].forEach((id) =>
    $("#tab-" + id).classList.toggle("hidden", id !== t.dataset.tab));
}));

async function openAdmin() {
  hide("#view-board"); show("#view-admin");
  await renderAdminUsers();
  await renderAdminGroups();
  await renderAdminWorkflow();
}

// --- onglet utilisateurs ---
async function renderAdminUsers() {
  const panel = $("#tab-users");
  let data;
  try { data = await api("/api/admin/users"); }
  catch (err) { panel.innerHTML = `<p class="error">${esc(err.message)}</p>`; return; }
  const { users, groups } = data;
  state.users = users;
  const groupOptions = groups.map((r) => `<option value="${r.id}">${esc(r.label)}</option>`).join("");
  panel.innerHTML = `
    <h3>Utilisateurs</h3>
    <table class="admin-table">
      <thead><tr><th>Identifiant</th><th>Nom affiché</th><th>Rôle</th><th>Nouveau mot de passe</th><th>Actions</th></tr></thead>
      <tbody>
        ${users.map((u) => `
          <tr data-user-id="${u.id}">
            <td><strong>${esc(u.username)}</strong></td>
            <td><input type="text" data-f="displayName" value="${esc(u.displayName)}" /></td>
            <td><select data-f="groupId">${groups.map((r) => `<option value="${r.id}" ${r.id === u.groupId ? "selected" : ""}>${esc(r.label)}</option>`).join("")}</select></td>
            <td><input type="password" data-f="password" placeholder="(inchangé)" /></td>
            <td class="row-actions">
              <button class="btn btn-sm btn-primary" data-act="save">Enregistrer</button>
              <button class="btn btn-sm btn-danger" data-act="del" ${u.id === state.me.user.id ? "disabled" : ""}>Supprimer</button>
            </td>
          </tr>`).join("")}
      </tbody>
    </table>
    <div class="panel-card mt-16">
      <h4>Créer un utilisateur</h4>
      <div class="flex" style="flex-wrap: wrap;">
        <input type="text" id="nu-username" placeholder="identifiant" style="padding:8px 10px;border:1px solid var(--line);border-radius:8px;" />
        <input type="text" id="nu-display" placeholder="nom affiché" style="padding:8px 10px;border:1px solid var(--line);border-radius:8px;" />
        <input type="password" id="nu-password" placeholder="mot de passe" style="padding:8px 10px;border:1px solid var(--line);border-radius:8px;" />
        <select id="nu-group" style="padding:8px 10px;border:1px solid var(--line);border-radius:8px;">${groupOptions}</select>
        <button class="btn btn-primary" id="nu-create">Créer</button>
      </div>
    </div>`;

  $$("#tab-users tr[data-user-id]").forEach((tr) => {
    const id = tr.dataset.userId;
    $('[data-act="save"]', tr).addEventListener("click", async () => {
      const body = {
        displayName: $('[data-f="displayName"]', tr).value,
        groupId: $('[data-f="groupId"]', tr).value,
      };
      const pw = $('[data-f="password"]', tr).value;
      if (pw) body.password = pw;
      try { await api(`/api/admin/users/${id}`, { method: "PATCH", body }); toast("Utilisateur enregistré ✔", "ok"); renderAdminUsers(); }
      catch (err) { toast(err.message, "error"); }
    });
    $('[data-act="del"]', tr).addEventListener("click", async () => {
      if (!confirm("Supprimer cet utilisateur ?")) return;
      try { await api(`/api/admin/users/${id}`, { method: "DELETE" }); toast("Utilisateur supprimé ✔", "ok"); renderAdminUsers(); }
      catch (err) { toast(err.message, "error"); }
    });
  });

  $("#nu-create").addEventListener("click", async () => {
    try {
      await api("/api/admin/users", { method: "POST", body: {
        username: $("#nu-username").value, displayName: $("#nu-display").value,
        password: $("#nu-password").value, groupId: $("#nu-group").value } });
      toast("Utilisateur créé ✔", "ok"); renderAdminUsers();
    } catch (err) { toast(err.message, "error"); }
  });
}

// --- onglet groupes ---
const PERM_LABELS = {
  admin: "Administrateur (tous les droits)",
  canCreateFiche: "Créer des fiches",
  canChangeStatus: "Changer le statut des fiches (drag & drop)",
  canManageTasks: "Gérer les tâches (créer, assigner, supprimer)",
  canComment: "Commenter les fiches",
  canDeleteFiche: "Supprimer des fiches",
  canManageUsers: "Gérer utilisateurs et groupes",
  canEditWorkflow: "Modifier la définition du workflow",
};

async function renderAdminGroups() {
  const panel = $("#tab-groups");
  let data;
  try { data = await api("/api/admin/groups"); }
  catch (err) { panel.innerHTML = `<p class="error">${esc(err.message)}</p>`; return; }
  const { groups, usage } = data;
  panel.innerHTML = `
    <h3>Groupes &amp; habilitations</h3>
    <p class="muted">Les habilitations définissent ce que chaque groupe peut faire. En plus, chaque champ du workflow déclare
    quels groupes peuvent le modifier (<code>editableBy</code>).</p>
    ${groups.map((r) => `
      <div class="panel-card" data-role-id="${r.id}">
        <h4>${esc(r.label)} <span class="muted">(@${esc(r.name)}) — ${usage[r.id] || 0} utilisateur(s)</span></h4>
        <div class="flex" style="margin-bottom:10px;">
          <input type="text" data-f="label" value="${esc(r.label)}" style="padding:7px 9px;border:1px solid var(--line);border-radius:7px;" />
          <button class="btn btn-sm btn-primary" data-act="save">Enregistrer</button>
          <button class="btn btn-sm btn-danger" data-act="del" ${r.name === "admin" || (usage[r.id] || 0) > 0 ? "disabled" : ""}>Supprimer</button>
        </div>
        <div class="perm-grid">
          ${Object.entries(PERM_LABELS).map(([k, label]) => `
            <label><input type="checkbox" data-perm="${k}" ${r.permissions[k] ? "checked" : ""} /> ${esc(label)}</label>`).join("")}
        </div>
      </div>`).join("")}
    <div class="panel-card">
      <h4>Créer un rôle</h4>
      <div class="flex">
        <input type="text" id="nr-name" placeholder="nom (ex: comptable)" style="padding:8px 10px;border:1px solid var(--line);border-radius:8px;" />
        <input type="text" id="nr-label" placeholder="libellé" style="padding:8px 10px;border:1px solid var(--line);border-radius:8px;" />
        <button class="btn btn-primary" id="nr-create">Créer le rôle</button>
      </div>
    </div>`;

  $$("#tab-groups .panel-card[data-role-id]").forEach((card) => {
    const id = card.dataset.groupId;
    $('[data-act="save"]', card).addEventListener("click", async () => {
      const permissions = {};
      $$("[data-perm]", card).forEach((cb) => { permissions[cb.dataset.perm] = cb.checked; });
      try {
        await api(`/api/admin/groups/${id}`, { method: "PATCH", body: { label: $('[data-f="label"]', card).value, permissions } });
        toast("Rôle enregistré ✔", "ok");
      } catch (err) { toast(err.message, "error"); }
    });
    $('[data-act="del"]', card).addEventListener("click", async () => {
      if (!confirm("Supprimer ce rôle ?")) return;
      try { await api(`/api/admin/groups/${id}`, { method: "DELETE" }); toast("Groupe supprimé ✔", "ok"); renderAdminGroups(); }
      catch (err) { toast(err.message, "error"); }
    });
  });

  $("#nr-create").addEventListener("click", async () => {
    try {
      await api("/api/admin/groups", { method: "POST", body: { name: $("#nr-name").value, label: $("#nr-label").value, permissions: {} } });
      toast("Groupe créé ✔", "ok"); renderAdminGroups();
    } catch (err) { toast(err.message, "error"); }
  });
}

// --- onglet workflow (définition centralisée) ---
// Gestion des lignes d'étapes : chaque ligne a un index (data-stage-idx) et ses
// transitions sont des cases à cocher indexées par data-target-idx, ce qui permet
// d'ajouter/supprimer des étapes à la volée sans perdre les liens.
function wfStageRows() { return $$("#wf-stages .wf-stage-row"); }
function wfRowIdx(row) { return parseInt(row.dataset.stageIdx, 10); }
function wfSyncNext(row) {
  row._next = new Set($$('[data-sf="next"]:checked', row).map((cb) => parseInt(cb.dataset.targetIdx, 10)));
}
// Reconstruit le groupe de cases "transitions →" de chaque ligne à partir de la
// liste courante des étapes (les libellés suivent les renommages).
function wfRenderNextGroups() {
  const rows = wfStageRows();
  rows.forEach(wfSyncNext);
  const idxs = rows.map(wfRowIdx);
  for (const row of rows) {
    const i = wfRowIdx(row);
    const group = $(".wf-next-group", row);
    if (!group) continue;
    group.innerHTML = idxs.filter((j) => j !== i).map((j) => {
      const target = rows.find((r) => wfRowIdx(r) === j);
      const name = ($('[data-sf="name"]', target) || {}).value || ("Étape " + (j + 1));
      const checked = row._next.has(j) ? "checked" : "";
      return `<label class="muted"><input type="checkbox" data-sf="next" data-target-idx="${j}" ${checked} /> ${esc(name)}</label>`;
    }).join("");
  }
}

async function renderAdminWorkflow() {
  const panel = $("#tab-workflow");
  let data;
  try { data = await api("/api/admin/workflow"); }
  catch (err) { panel.innerHTML = `<p class="error">${esc(err.message)}</p>`; return; }
  const { workflow, groups } = data;
  const groupNames = groups.map((r) => r.name);

  const stagesHtml = workflow.stages.map((s, i) => `
    <div class="wf-stage-row" data-stage-idx="${i}">
      <input type="text" data-sf="name" value="${esc(s.name)}" style="width:160px;" />
      <input type="number" data-sf="order" value="${s.order}" style="width:60px;" title="ordre" />
      <span class="muted">transitions →</span>
      <div class="wf-next-group"></div>
      <button class="btn btn-sm btn-danger" data-act="del-stage">✕</button>
    </div>`).join("");

  const fieldsHtml = workflow.fields.map((f, i) => `
    <div class="panel-card wf-field-row" data-field-idx="${i}" style="display:block;">
      <div class="flex" style="flex-wrap:wrap;">
        <input type="text" data-ff="key" value="${esc(f.key)}" style="width:130px;" ${f.key === "titre" ? "disabled" : ""} />
        <input type="text" data-ff="label" value="${esc(f.label)}" style="width:150px;" placeholder="libellé" />
        <input type="text" data-ff="section" value="${esc(f.section || "")}" style="width:140px;" placeholder="section (groupe)" />
        <select data-ff="type">
          ${["text", "textarea", "number", "select", "date", "checkbox"].map((t) => `<option ${f.type === t ? "selected" : ""}>${t}</option>`).join("")}
        </select>
        <input type="text" data-ff="options" value="${esc((f.options || []).join(", "))}" placeholder="options (séparées par ,)" style="width:170px;" />
        <label class="muted"><input type="checkbox" data-ff="required" ${f.required ? "checked" : ""} /> requis</label>
        <label class="muted"><input type="checkbox" data-ff="showOnCard" ${f.showOnCard ? "checked" : ""} /> sur la carte</label>
        <button class="btn btn-sm btn-danger" data-act="del-field">✕</button>
      </div>
      <div class="editable-by mt-8">Modifiable par :
        <label><input type="checkbox" data-ff="eb" value="*" ${(f.editableBy || []).includes("*") ? "checked" : ""} /> tous</label>
        ${groupNames.map((rn) => `<label><input type="checkbox" data-ff="eb" value="${esc(rn)}" ${(f.editableBy || []).includes(rn) ? "checked" : ""} /> ${esc(rn)}</label>`).join("")}
      </div>
    </div>`).join("");

  panel.innerHTML = `
    <h3>Définition centralisée du workflow</h3>
    <p class="muted">Cette définition (étapes, transitions autorisées, champs de la fiche et rôles autorisés à les modifier)
    s'applique à toutes les fiches de l'application.</p>
    <div class="section-title"><span>Étapes du workflow</span></div>
    <div id="wf-stages">${stagesHtml}</div>
    <button class="btn btn-sm" id="wf-add-stage">＋ Ajouter une étape</button>
    <div class="section-title mt-16"><span>Champs de la fiche</span></div>
    <div id="wf-fields">${fieldsHtml}</div>
    <button class="btn btn-sm" id="wf-add-field">＋ Ajouter un champ</button>
    <div class="mt-16"><button class="btn btn-primary" id="wf-save">💾 Enregistrer le workflow</button></div>`;

  // initialise les cases de transition à partir du workflow courant
  // (next absent/null = toutes les transitions autorisées -> tout cocher)
  const idToIdx = {};
  workflow.stages.forEach((s, i) => { idToIdx[s.id] = i; });
  wfStageRows().forEach((row) => {
    const s = workflow.stages[wfRowIdx(row)];
    if (!s) return;
    const i = wfRowIdx(row);
    const targets = (s.next === null || s.next === undefined)
      ? workflow.stages.map((_, j) => j).filter((j) => j !== i)
      : (s.next || []).map((id) => idToIdx[id]).filter((x) => x !== undefined);
    const group = $(".wf-next-group", row);
    group.innerHTML = workflow.stages.map((t, j) => {
      if (j === i) return "";
      const checked = targets.includes(j) ? "checked" : "";
      return `<label class="muted"><input type="checkbox" data-sf="next" data-target-idx="${j}" ${checked} /> ${esc(t.name)}</label>`;
    }).join("");
  });
  wfRenderNextGroups();

  // gestion des étapes
  const stagesBox = $("#wf-stages");
  stagesBox.addEventListener("click", (e) => {
    const btn = e.target.closest('[data-act="del-stage"]');
    if (btn) { btn.closest(".wf-stage-row").remove(); wfRenderNextGroups(); }
  });
  // renommer une étape met à jour les libellés des cases de transition
  stagesBox.addEventListener("input", (e) => {
    if (e.target.matches('[data-sf="name"]')) wfRenderNextGroups();
  });
  $("#wf-add-stage").addEventListener("click", () => {
    wfRenderNextGroups(); // fige l'état courant des cases dans le DOM
    const rows = wfStageRows();
    const newIdx = rows.length ? Math.max(...rows.map(wfRowIdx)) + 1 : 0;
    const div = document.createElement("div");
    div.className = "wf-stage-row";
    div.dataset.stageIdx = newIdx;
    div.innerHTML = `
      <input type="text" data-sf="name" style="width:160px;" value="Nouvelle étape" />
      <input type="number" data-sf="order" value="${newIdx}" style="width:60px;" />
      <span class="muted">transitions →</span>
      <div class="wf-next-group"></div>
      <button class="btn btn-sm btn-danger" data-act="del-stage">✕</button>`;
    stagesBox.appendChild(div);
    // PAR DÉFAUT : toutes les étapes existantes sont des transitions possibles de la nouvelle étape
    const newGroup = $(".wf-next-group", div);
    newGroup.innerHTML = rows.map((r) => {
      const j = wfRowIdx(r);
      const name = $('[data-sf="name"]', r).value || ("Étape " + (j + 1));
      return `<label class="muted"><input type="checkbox" data-sf="next" data-target-idx="${j}" checked /> ${esc(name)}</label>`;
    }).join("");
    // et la nouvelle étape est proposée (cochée) comme cible dans chaque étape existante
    for (const row of rows) {
      const g = $(".wf-next-group", row);
      const name = $('[data-sf="name"]', div).value;
      g.insertAdjacentHTML("beforeend",
        `<label class="muted"><input type="checkbox" data-sf="next" data-target-idx="${newIdx}" checked /> ${esc(name)}</label>`);
    }
    wfRenderNextGroups();
  });

  // gestion des champs
  const fieldsBox = $("#wf-fields");
  fieldsBox.addEventListener("click", (e) => {
    const btn = e.target.closest('[data-act="del-field"]');
    if (btn) btn.closest(".wf-field-row").remove();
  });
  $("#wf-add-field").addEventListener("click", () => {
    const div = document.createElement("div");
    div.className = "panel-card wf-field-row";
    div.style.display = "block";
    div.innerHTML = `
      <div class="flex" style="flex-wrap:wrap;">
        <input type="text" data-ff="key" placeholder="clé (ex: remarque)" style="width:130px;" />
        <input type="text" data-ff="label" placeholder="libellé" style="width:150px;" />
        <input type="text" data-ff="section" placeholder="section (groupe)" style="width:140px;" />
        <select data-ff="type"><option>text</option><option>textarea</option><option>number</option><option>select</option><option>date</option><option>checkbox</option></select>
        <input type="text" data-ff="options" placeholder="options (séparées par ,)" style="width:170px;" />
        <label class="muted"><input type="checkbox" data-ff="required" /> requis</label>
        <label class="muted"><input type="checkbox" data-ff="showOnCard" /> sur la carte</label>
        <button class="btn btn-sm btn-danger" data-act="del-field">✕</button>
      </div>
      <div class="editable-by mt-8">Modifiable par :
        <label><input type="checkbox" data-ff="eb" value="*" /> tous</label>
        ${groupNames.map((rn) => `<label><input type="checkbox" data-ff="eb" value="${esc(rn)}" checked /> ${esc(rn)}</label>`).join("")}
      </div>`;
    fieldsBox.appendChild(div);
  });

  $("#wf-save").addEventListener("click", async () => {
    // id généré à partir du nom (sans doublon) ; index de ligne -> id pour résoudre les transitions
    const rows = $$("#wf-stages .wf-stage-row");
    const idxToId = {};
    const seen = new Set();
    for (const row of rows) {
      const raw = (row.querySelector('[data-sf="name"]').value || "").trim().toLowerCase();
      const base = "s-" + (raw.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "etape");
      let id = base, n = 2;
      while (seen.has(id)) { id = base + "-" + n++; }
      seen.add(id);
      idxToId[parseInt(row.dataset.stageIdx, 10)] = id;
    }
    const stages = rows.map((row) => ({
      id: idxToId[parseInt(row.dataset.stageIdx, 10)],
      name: row.querySelector('[data-sf="name"]').value,
      order: parseInt(row.querySelector('[data-sf="order"]').value || "0", 10),
      next: $$('[data-sf="next"]:checked', row)
        .map((c) => idxToId[parseInt(c.dataset.targetIdx, 10)])
        .filter(Boolean),
    }));

    const fields = $$("#wf-fields .wf-field-row").map((row) => {
      const key = row.querySelector('[data-ff="key"]').value.trim();
      return {
        key,
        label: row.querySelector('[data-ff="label"]').value.trim() || key,
        section: (row.querySelector('[data-ff="section"]').value.trim() || null),
        type: row.querySelector('[data-ff="type"]').value,
        options: row.querySelector('[data-ff="options"]').value.split(",").map((s) => s.trim()).filter(Boolean),
        required: row.querySelector('[data-ff="required"]').checked,
        showOnCard: row.querySelector('[data-ff="showOnCard"]').checked,
        editableBy: $$('[data-ff="eb"]:checked', row).map((c) => c.value),
      };
    }).filter((f) => f.key);

    try {
      const res = await api("/api/admin/workflow", { method: "PUT", body: { workflow: { stages, fields } } });
      state.workflow = res.workflow;
      toast("Workflow enregistré ✔", "ok");
      await loadBoard();
    } catch (err) { toast(err.message, "error"); }
  });
}

