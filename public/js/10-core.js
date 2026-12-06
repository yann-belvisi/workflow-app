/* Module 10-core — État global, utilitaires DOM, client API, toasts, aide droits. */
"use strict";
/* Application de workflow — interface Kanban (vanilla JS) */
"use strict";

const state = {
  me: null,            // { user, group, permissions }
  workflow: null,      // { stages, fields }
  fiches: [],
  users: [],
  notifs: [],
  unread: 0,
};

// ---------------------------------------------------------------- utilitaires
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

async function api(path, { method = "GET", body } = {}) {
  const res = await fetch(path, {
    method,
    headers: body !== undefined ? { "Content-Type": "application/json" } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let data = {};
  try { data = await res.json(); } catch (e) { /* réponse vide */ }
  if (!res.ok) {
    const err = new Error(data.error || `Erreur HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

let toastTimer = null;
function toast(message, kind = "") {
  const el = $("#toast");
  el.textContent = message;
  el.className = `toast ${kind}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add("hidden"), 4200);
}

function show(id) { $(id).classList.remove("hidden"); }
function hide(id) { $(id).classList.add("hidden"); }
function fmtDate(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric" });
}
function fmtDateTime(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

// ---------------------------------------------------------------- droits (miroir du serveur)
function can(perm) { return !!(state.me?.permissions?.admin || state.me?.permissions?.[perm]); }
function canEditField(field) {
  if (can("admin")) return true;
  const rn = state.me?.user?.groupName;
  const eb = field.editableBy || [];
  return eb.includes("*") || eb.includes(rn);
}
function stageById(id) { return state.workflow.stages.find((s) => s.id === id); }
function fieldByKey(key) { return state.workflow.fields.find((f) => f.key === key); }
function userById(id) { return state.users.find((u) => u.id === id); }
