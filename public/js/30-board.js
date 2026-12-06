/* Module 30-board — Tableau Kanban : chargement, rendu, drag & drop. */
"use strict";
// ---------------------------------------------------------------- tableau Kanban
async function loadBoard() {
  const { fiches } = await api("/api/fiches");
  state.fiches = fiches;
  renderBoard();
}

// Palette d'étapes (inspirée CIC : bleu, teal, ambre, violet, rouge, vert, ardoise)
const STAGE_COLORS = ["#0F228B", "#007A7A", "#B45309", "#6D28D9", "#DA291C", "#15803D", "#364A55"];

function renderBoard() {
  const board = $("#board");
  board.innerHTML = "";
  const draggable = can("canChangeStatus");
  state.workflow.stages.forEach((stage, si) => {
    const stageColor = STAGE_COLORS[si % STAGE_COLORS.length];
    const col = document.createElement("div");
    col.className = "column";
    col.dataset.stageId = stage.id;
    const fichesInStage = state.fiches.filter((f) => f.stageId === stage.id);
    col.innerHTML = `
      <div class="column-head">
        <span>${esc(stage.name)}</span>
        <span class="column-count">${fichesInStage.length}</span>
      </div>
      <div class="column-body">
        ${fichesInStage.length === 0 ? '<div class="column-empty">Déposez une fiche ici</div>' : ""}
      </div>`;
    $(".column-head", col).style.setProperty("--stage", stageColor);
    const body = $(".column-body", col);
    for (const f of fichesInStage) body.appendChild(renderCard(f, draggable, stageColor));

    // drag & drop
    body.addEventListener("dragover", (e) => {
      if (!draggable) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      col.classList.add("drag-over");
    });
    body.addEventListener("dragleave", () => col.classList.remove("drag-over"));
    body.addEventListener("drop", async (e) => {
      e.preventDefault();
      col.classList.remove("drag-over");
      const ficheId = e.dataTransfer.getData("text/fiche-id");
      if (!ficheId || ficheId === "") return;
      await moveFiche(ficheId, stage.id);
    });
    board.appendChild(col);
  });
}

function renderCard(f, draggable, stageColor) {
  const card = document.createElement("div");
  card.className = "card" + (draggable ? "" : " not-draggable");
  card.draggable = draggable;
  card.dataset.ficheId = f.id;
  if (stageColor) card.style.setProperty("--stage", stageColor);
  if (draggable) card.title = "Glissez-déposez pour changer d'étape";
  else card.title = "Seuls les utilisateurs habilités peuvent changer le statut";

  const badges = state.workflow.fields
    .filter((fd) => fd.showOnCard && fd.key !== "titre" && f.values[fd.key] != null && f.values[fd.key] !== "")
    .map((fd) => `<span class="badge ${fd.key === "priorite" ? "prio-" + esc(f.values[fd.key]) : ""}">${esc(f.values[fd.key])}</span>`)
    .join("");
  const c = f.counts || { tasks: 0, tasksDone: 0, comments: 0 };
  const interestBadge = f.interestCount ? `<span class="badge badge-interest" title="${f.interestCount} personne(s) intéressée(s)">🙋 ${f.interestCount}</span>` : "";
  const confBadge = f.values.confidentiel === "OUI" ? `<span class="badge badge-conf">CONFIDENTIEL</span>` : "";

  card.innerHTML = `
    <div class="card-title">${esc(f.values.titre || "(sans titre)")}</div>
    <div class="card-badges">${badges}${confBadge}${interestBadge}</div>
    <div class="card-meta">
      <span>👤 ${esc(f.ownerName || f.createdByName || "")}</span>
      <span>${c.tasks ? `✔ ${c.tasksDone}/${c.tasks}` : ""} ${c.comments ? `💬 ${c.comments}` : ""}</span>
    </div>`;
  card.addEventListener("click", () => openFiche(f.id));
  card.addEventListener("dragstart", (e) => {
    e.dataTransfer.setData("text/fiche-id", f.id);
    e.dataTransfer.effectAllowed = "move";
    card.classList.add("dragging");
  });
  card.addEventListener("dragend", () => card.classList.remove("dragging"));
  return card;
}

async function moveFiche(ficheId, stageId) {
  try {
    await api(`/api/fiches/${ficheId}/move`, { method: "POST", body: { stageId } });
    toast("Fiche déplacée ✔", "ok");
    await loadBoard();
  } catch (err) {
    toast(err.message, "error");
  }
}

