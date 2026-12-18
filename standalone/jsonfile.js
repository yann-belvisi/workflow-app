/* ============================================================================
 * Fichier JSON externe (data.json) pour la version autonome.
 *  - Au chargement : la page tente de lire "data.json" à côté d'elle (http/https).
 *  - Boutons (topbar) : 📂 Ouvrir un JSON · 💾 Enregistrer dans data.json
 *    (écriture directe via l'API File System Access, Chrome/Edge) · ⬇ Exporter.
 *  - Toute modification est aussi écrite dans le fichier si un handle est ouvert.
 * ==========================================================================*/
"use strict";
(function () {
  let handle = null;               // FileSystemFileHandle (écriture directe)
  let chain = Promise.resolve();   // sérialise les écritures dans le fichier

  // appelé par saveDB() (localapi.js) à chaque modification
  window.__jsonFileWrite = function () {
    if (!handle || typeof DB === "undefined" || !DB) return;
    const text = JSON.stringify(DB, null, 1);
    chain = chain.then(async () => {
      try {
        const w = await handle.createWritable();
        await w.write(text);
        await w.close();
        toast("✔ data.json enregistré sur le disque", "ok");
      } catch (e) {
        toast("Écriture dans le fichier impossible : " + (e && e.message), "err");
      }
    });
  };

  // importe un JSON (texte) comme nouvelle base, puis recharge la page
  window.__jsonImportText = function (text) {
    DB = JSON.parse(text);
    normalizeDB();
    saveDB();               // synchronise localStorage (+ fichier si handle ouvert)
    location.reload();
  };

  const JSON_TYPE = [{ description: "JSON", accept: { "application/json": [".json"] } }];

  async function openJson() {
    if (window.showOpenFilePicker) {
      try {
        const [h] = await window.showOpenFilePicker({ types: JSON_TYPE, multiple: false });
        const f = await h.getFile();
        window.__jsonImportText(await f.text());
        return;
      } catch (e) { if (e && e.name === "AbortError") return; /* repli input */ }
    }
    fileInput.click();
  }

  async function saveAs() {
    if (window.showSaveFilePicker) {
      try {
        handle = await window.showSaveFilePicker({ suggestedName: "data.json", types: JSON_TYPE });
        window.__jsonFileWrite();
        toast("✔ data.json ouvert en écriture : sauvegardes auto dans le fichier", "ok");
        return;
      } catch (e) { if (e && e.name === "AbortError") return; }
    }
    exportJson();
  }

  function exportJson() {
    const blob = new Blob([JSON.stringify(DB, null, 1)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "data.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    toast("✔ data.json exporté (téléchargement)", "ok");
  }

  const fileInput = document.createElement("input");
  fileInput.type = "file";
  fileInput.accept = ".json,application/json";
  fileInput.id = "import-json";
  fileInput.className = "hidden";
  fileInput.addEventListener("change", async () => {
    const f = fileInput.files && fileInput.files[0];
    if (f) window.__jsonImportText(await f.text());
    fileInput.value = "";
  });
  document.body.appendChild(fileInput);

  function addBtn(id, label, title, onClick) {
    const b = document.createElement("button");
    b.id = id;
    b.className = "btn btn-ghost";
    b.title = title;
    b.textContent = label;
    b.addEventListener("click", onClick);
    return b;
  }

  const right = document.querySelector(".topbar-right");
  if (right) {
    const logout = document.querySelector("#btn-logout");
    const bOpen = addBtn("btn-json-open", "📂 Ouvrir JSON", "Ouvrir un fichier data.json depuis le disque", openJson);
    const bSave = addBtn("btn-json-save", "💾 data.json", "Enregistrer dans data.json (écriture directe si navigateur compatible, sinon export)", saveAs);
    const bExport = addBtn("btn-json-export", "⬇ Exporter", "Télécharger la base actuelle en data.json", exportJson);
    right.insertBefore(bExport, logout);
    right.insertBefore(bSave, bExport);
    right.insertBefore(bOpen, bSave);
  }

  // indication sur l'écran de connexion
  const hint = document.querySelector(".login-hint");
  if (hint) {
    hint.textContent += " · Données : fichier data.json à côté de cette page (ou localStorage en file://)";
  }
})();
