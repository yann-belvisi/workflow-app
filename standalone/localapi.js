/* ============================================================================
 * Couche "API locale" — remplace le serveur Python + SQLite.
 * Toute la persistance se fait dans localStorage (une seule page HTML).
 * Les routes, les codes d'erreur et les règles de droits reproduisent
 * fidèlement le backend (app/api.py + app/models.py).
 * Note : le hash de mot de passe est simplifié (démo 100 % locale, hors ligne).
 * ==========================================================================*/
"use strict";

const LS_DB = "workflowApp.v1.db";
const LS_SESS = "workflowApp.v1.session";
let DB = null;
/* localStorage peut être indisponible (file:// selon navigateur) : on sécurise */
const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* mode sans stockage */ } },
  del: (k) => { try { localStorage.removeItem(k); } catch (e) { /* idem */ } },
};

class ApiErr extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function nowIso() { return new Date().toISOString(); }
function newId(prefix) {
  return prefix + "-" + Math.random().toString(16).slice(2, 10) + Date.now().toString(16).slice(-4);
}
/* hash salé simplifié (cyrb53 x2) — suffisant pour une démo locale mono-fichier */
function randHex(n) {
  let s = "";
  for (let i = 0; i < n; i++) s += Math.floor(Math.random() * 256).toString(16).padStart(2, "0");
  return s;
}
function cyrb53(str, seed = 0) {
  let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, "0") + (h1 >>> 0).toString(16).padStart(8, "0");
}
function hashPassword(password, salt) {
  salt = salt || randHex(16);
  return salt + "$" + cyrb53(salt + "::" + password, 1) + cyrb53(password + "::" + salt, 2);
}
function verifyPassword(password, stored) {
  const [salt, digest] = String(stored || "").split("$");
  if (!salt || !digest) return false;
  return hashPassword(password, salt) === stored;
}

function defaultNotifs() { return { comment: true, task_assigned: true, status_change: true, email: false }; }

function seedDB() {
  const s = window.__SEED__;
  DB = {
    groups: JSON.parse(JSON.stringify(s.groups)),
    workflow: JSON.parse(JSON.stringify(s.workflow)),
    users: s.demoUsers.map((u) => ({
      id: u.id, username: u.username, displayName: u.displayName, groupId: u.groupId,
      passwordHash: hashPassword(u.password),
      email: u.username + "@example.com",
      notifications: defaultNotifs(),
      createdAt: nowIso(),
    })),
    fiches: [], tasks: [], comments: [], notifications: [], sessions: {},
  };
  saveDB();
}
let dbReady = false;
function normalizeDB() {
  DB.users = DB.users || [];
  for (const u of DB.users) {
    if (!u.passwordHash && u.seedPassword) { u.passwordHash = hashPassword(u.seedPassword); delete u.seedPassword; }
    u.notifications = u.notifications || defaultNotifs();
  }
  DB.fiches = DB.fiches || [];
  DB.tasks = DB.tasks || [];
  DB.comments = DB.comments || [];
  DB.notifications = DB.notifications || [];
  DB.sessions = DB.sessions || {};
}
async function loadDB() {
  if (dbReady) return;
  dbReady = true;
  // 1) le fichier data.json à côté de la page (quand servie en http/https)
  if (location.protocol.startsWith("http") && typeof fetch === "function") {
    try {
      const res = await fetch("data.json", { cache: "no-store" });
      if (res.ok) { DB = JSON.parse(await res.text()); normalizeDB(); saveDB(); return; }
    } catch (e) { /* repli localStorage */ }
  }
  // 2) cache localStorage (mode file:// ou fichier absent)
  const raw = store.get(LS_DB);
  if (raw) { DB = JSON.parse(raw); normalizeDB(); return; }
  // 3) données de départ
  seedDB();
}
function saveDB() {
  store.set(LS_DB, JSON.stringify(DB));
  // si un fichier JSON est ouvert (standalone/jsonfile.js), on y réécrit aussi
  if (typeof window.__jsonFileWrite === "function") window.__jsonFileWrite();
}

/* ------------------------------- modèles ---------------------------------- */
const findGroup = (id) => DB.groups.find((g) => g.id === id) || null;
const findUser = (id) => DB.users.find((u) => u.id === id) || null;

function publicUser(u) {
  const g = findGroup(u.groupId);
  return {
    id: u.id, username: u.username, displayName: u.displayName, groupId: u.groupId,
    groupName: g ? g.name : null, groupLabel: g ? g.label : null, createdAt: u.createdAt,
    email: u.email || null, notifications: u.notifications || defaultNotifs(),
  };
}
const hasPerm = (user, perm) => {
  const g = findGroup(user.groupId);
  return !!(g && (g.permissions.admin || g.permissions[perm]));
};
const groupName = (user) => { const g = findGroup(user.groupId); return g ? g.name : null; };
function userCanEditField(user, field) {
  if (hasPerm(user, "admin")) return true;
  const eb = field.editableBy || [];
  return eb.includes("*") || eb.includes(groupName(user));
}
const requireUser = (u) => { if (!u) throw new ApiErr(401, "Authentification requise"); return u; };
function requirePerm(u, perm, label) {
  requireUser(u);
  if (!hasPerm(u, perm)) throw new ApiErr(403, `Habilitation insuffisante : « ${label} » est réservé aux groupes autorisés.`);
  return u;
}
const fieldMap = () => Object.fromEntries(DB.workflow.fields.map((f) => [f.key, f]));
const stageMap = () => Object.fromEntries(DB.workflow.stages.map((s) => [s.id, s]));

function coerceValue(field, value) {
  const t = field.type || "text";
  if (value === null || value === undefined) return null;
  if (t === "number") {
    const n = Number(value);
    if (Number.isNaN(n)) throw new ApiErr(400, `Le champ « ${field.label} » doit être un nombre.`);
    return n;
  }
  if (t === "checkbox") return !!value;
  if (t === "select") {
    if (value === "" ) return null;
    const opts = field.options || [];
    if (opts.length && !opts.includes(String(value)))
      throw new ApiErr(400, `Valeur invalide pour « ${field.label} ».`);
    return String(value);
  }
  return String(value);
}

function addHistory(fiche, user, action, extra = {}) {
  (fiche.history = fiche.history || []).push({ at: nowIso(), by: user.id, action, ...extra });
}
function ficheCounts() {
  const c = {};
  for (const t of DB.tasks) {
    const e = (c[t.ficheId] = c[t.ficheId] || { tasks: 0, tasksDone: 0, comments: 0 });
    e.tasks++; if (t.status === "done") e.tasksDone++;
  }
  for (const cm of DB.comments) {
    const e = (c[cm.ficheId] = c[cm.ficheId] || { tasks: 0, tasksDone: 0, comments: 0 });
    e.comments++;
  }
  return c;
}
function publicFiche(f) {
  const counts = ficheCounts()[f.id] || { tasks: 0, tasksDone: 0, comments: 0 };
  const creator = findUser(f.createdBy);
  const owner = findUser(f.ownerId);
  const interests = f.interests || [];
  return {
    ...f, counts,
    createdByName: creator ? creator.displayName : "?",
    ownerName: owner ? owner.displayName : (creator ? creator.displayName : "?"),
    interestCount: interests.length,
    interestNames: interests.map((id) => findUser(id)).filter(Boolean).map((u) => ({ id: u.id, name: u.displayName })),
  };
}
function publicTask(t) {
  const a = findUser(t.assignedTo), c = findUser(t.createdBy);
  return { ...t, assignedToName: a ? a.displayName : null, createdByName: c ? c.displayName : "?" };
}
function publicComment(c) {
  const a = findUser(c.authorId), g = a && findGroup(a.groupId);
  return { ...c, authorName: a ? a.displayName : "?", authorGroup: g ? g.label : "" };
}
function workflowPublic() {
  return {
    stages: [...DB.workflow.stages].sort((a, b) => (a.order || 0) - (b.order || 0)),
    fields: DB.workflow.fields,
  };
}

/* --------------------------- notifications (UI uniquement) ----------------- */
const NOTIF_TYPES = ["comment", "task_assigned", "status_change"];
function ficheStakeholders(fiche) {
  const set = new Set([fiche.createdBy, fiche.ownerId].filter(Boolean));
  for (const t of DB.tasks) if (t.ficheId === fiche.id && t.assignedTo) set.add(t.assignedTo);
  for (const c of DB.comments) if (c.ficheId === fiche.id) set.add(c.authorId);
  for (const uid of fiche.interests || []) set.add(uid);
  return [...set];
}
function queueNotifications(recipients, type, fiche, title, message, actorId) {
  for (const uid of recipients) {
    if (uid === actorId) continue;
    const u = findUser(uid);
    if (!u) continue;
    const prefs = u.notifications || defaultNotifs();
    if (prefs[type] === false) continue;
    DB.notifications.push({
      id: newId("n"), userId: uid, type, title, message,
      ficheId: fiche.id, read: false, createdAt: nowIso(),
    });
  }
}

/* ------------------------------- session ----------------------------------- */
function currentUser() {
  const token = store.get(LS_SESS);
  if (!token || !DB.sessions[token]) return null;
  return findUser(DB.sessions[token].userId);
}
function createSession(userId) {
  const token = randHex(32);
  DB.sessions[token] = { userId, createdAt: nowIso() };
  saveDB();
  store.set(LS_SESS, token);
  return token;
}
function dropSession() {
  const token = store.get(LS_SESS);
  if (token && DB.sessions[token]) { delete DB.sessions[token]; saveDB(); }
  store.del(LS_SESS);
}

/* ------------------------------ handlers ----------------------------------- */
const getFiche = (id) => { const f = DB.fiches.find((x) => x.id === id); if (!f) throw new ApiErr(404, "Fiche introuvable."); return f; };
const getTask = (id) => { const t = DB.tasks.find((x) => x.id === id); if (!t) throw new ApiErr(404, "Tâche introuvable."); return t; };

function reassignOrphanFiches() {
  const ids = new Set(DB.workflow.stages.map((s) => s.id));
  const stages = [...DB.workflow.stages].sort((a, b) => (a.order || 0) - (b.order || 0));
  const fallback = stages[0] && stages[0].id;
  for (const f of DB.fiches) {
    if (!ids.has(f.stageId) && fallback) {
      const old = f.stageId;
      f.stageId = fallback;
      f.updatedAt = nowIso();
      addHistory(f, { id: null }, "move", { frm: old, to: fallback, note: "étape supprimée du workflow" });
    }
  }
}

function hLogin(body) {
  const username = (body.username || "").trim().toLowerCase();
  const u = DB.users.find((x) => x.username === username);
  if (!u || !verifyPassword(body.password || "", u.passwordHash)) throw new ApiErr(401, "Identifiants invalides.");
  createSession(u.id);
  const g = findGroup(u.groupId);
  return { user: publicUser(u), group: g, permissions: g.permissions, workflow: workflowPublic(), users: DB.users.map(publicUser) };
}
function hMe(user) {
  requireUser(user);
  const g = findGroup(user.groupId);
  return { user: publicUser(user), group: g, permissions: g.permissions, workflow: workflowPublic(), users: DB.users.map(publicUser) };
}
function hProfile(body, user) {
  requireUser(user);
  if ("username" in body) {
    const nu = (body.username || "").trim().toLowerCase();
    if (!/^[a-z0-9_.-]{3,32}$/.test(nu)) throw new ApiErr(400, "Nom d'utilisateur invalide (3-32 car. : lettres, chiffres, _ . -).");
    if (DB.users.some((x) => x.username === nu && x.id !== user.id)) throw new ApiErr(409, "Ce nom d'utilisateur est déjà pris.");
    user.username = nu;
  }
  if ("email" in body) {
    const em = (body.email || "").trim();
    if (em && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) throw new ApiErr(400, "Adresse e-mail invalide.");
    user.email = em || null;
  }
  if ("notifications" in body) {
    const prefs = user.notifications = user.notifications || defaultNotifs();
    for (const k of [...NOTIF_TYPES, "email"]) if (k in (body.notifications || {})) prefs[k] = !!body.notifications[k];
  }
  saveDB();
  return { user: publicUser(user) };
}
function hNotifs(user) {
  requireUser(user);
  const ns = DB.notifications.filter((n) => n.userId === user.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return { notifications: ns.slice(0, 200), unread: ns.filter((n) => !n.read).length };
}
function hNotifsRead(body, user) {
  requireUser(user);
  const nid = (body || {}).id;
  for (const n of DB.notifications) if (n.userId === user.id && (nid == null || n.id === nid)) n.read = true;
  saveDB();
  return { ok: true };
}
function hListFiches(user) { requireUser(user); return { fiches: DB.fiches.map(publicFiche) }; }
function hCreateFiche(body, user) {
  requirePerm(user, "canCreateFiche", "Créer une fiche");
  const fields = fieldMap();
  const values = {};
  const forbidden = [];
  for (const [k, v] of Object.entries(body.values || {})) {
    const f = fields[k];
    if (!f) throw new ApiErr(400, `Champ inconnu : « ${k} ».`);
    if (!userCanEditField(user, f)) forbidden.push(f.label);
    else values[k] = coerceValue(f, v);
  }
  if (forbidden.length) throw new ApiErr(403, "Vous ne pouvez pas renseigner : " + forbidden.join(", ") + ".");
  for (const f of DB.workflow.fields) {
    if (f.required && !values[f.key]) throw new ApiErr(400, `Le champ « ${f.label} » est obligatoire.`);
    if (!(f.key in values) && f.default != null) values[f.key] = f.default;
  }
  const stages = [...DB.workflow.stages].sort((a, b) => (a.order || 0) - (b.order || 0));
  if (!stages.length) throw new ApiErr(400, "Aucun étape n'est définie dans le workflow.");
  let ownerId = user.id;
  if (body.ownerId) {
    if (body.ownerId !== user.id && !hasPerm(user, "admin")) throw new ApiErr(403, "Seul l'admin peut attribuer une fiche à un autre utilisateur à la création.");
    if (!findUser(body.ownerId)) throw new ApiErr(400, "Propriétaire inconnu.");
    ownerId = body.ownerId;
  }
  const fiche = { id: newId("f"), stageId: stages[0].id, values, createdBy: user.id, ownerId, createdAt: nowIso(), updatedAt: nowIso(), history: [], interests: [] };
  addHistory(fiche, user, "create", { to: fiche.stageId });
  DB.fiches.push(fiche);
  saveDB();
  return { fiche: publicFiche(fiche) };
}
function hGetFiche(id, user) {
  requireUser(user);
  const f = getFiche(id);
  const tasks = DB.tasks.filter((t) => t.ficheId === id).map(publicTask).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const comments = DB.comments.filter((c) => c.ficheId === id).map(publicComment).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return { fiche: publicFiche(f), tasks, comments };
}
function hUpdateFiche(id, body, user) {
  requireUser(user);
  const fiche = getFiche(id);
  const fields = fieldMap();
  const forbidden = [], updates = {};
  for (const [k, v] of Object.entries(body.values || {})) {
    const f = fields[k];
    if (!f) throw new ApiErr(400, `Champ inconnu : « ${k} ».`);
    if (!userCanEditField(user, f)) forbidden.push(f.label);
    else updates[k] = coerceValue(f, v);
  }
  if (forbidden.length) throw new ApiErr(403, "Modification non autorisée de : " + forbidden.join(", ") + ".");
  let ownerChange = null;
  if ("ownerId" in body) {
    if (!(hasPerm(user, "admin") || fiche.ownerId === user.id)) throw new ApiErr(403, "Seul l'admin ou le propriétaire actuel peut transférer la fiche.");
    const no = body.ownerId || null;
    if (no && !findUser(no)) throw new ApiErr(400, "Propriétaire inconnu.");
    ownerChange = no || fiche.createdBy;
    if (ownerChange === fiche.ownerId) ownerChange = null;
  }
  if (!Object.keys(updates).length && ownerChange === null) throw new ApiErr(400, "Aucun champ à mettre à jour.");
  if (Object.keys(updates).length) {
    Object.assign(fiche.values, updates);
    addHistory(fiche, user, "update", { fields: Object.keys(updates) });
  }
  if (ownerChange !== null) {
    const old = fiche.ownerId;
    fiche.ownerId = ownerChange;
    addHistory(fiche, user, "owner", { frm: old, to: ownerChange });
  }
  fiche.updatedAt = nowIso();
  saveDB();
  return { fiche: publicFiche(fiche) };
}
function hMoveFiche(id, body, user) {
  requirePerm(user, "canChangeStatus", "Changer le statut de la fiche");
  const fiche = getFiche(id);
  const target = body.stageId;
  const stages = stageMap();
  if (!(target in stages)) throw new ApiErr(400, "Étape inconnue.");
  if (target === fiche.stageId) return { fiche: publicFiche(fiche) };
  const current = stages[fiche.stageId];
  const allowed = current ? current.next : null; // next null = toutes transitions
  if (allowed !== null && allowed !== undefined && !allowed.includes(target))
    throw new ApiErr(403, `Transition « ${current.name} → ${stages[target].name} » non autorisée par le workflow.`);
  const old = fiche.stageId;
  fiche.stageId = target;
  fiche.updatedAt = nowIso();
  addHistory(fiche, user, "move", { frm: old, to: target });
  const titre = fiche.values.titre || "(sans titre)";
  queueNotifications(ficheStakeholders(fiche), "status_change", fiche,
    `Changement de statut : « ${titre} »`,
    `${user.displayName} a déplacé « ${titre} » de « ${(stages[old] || {}).name || old} » vers « ${stages[target].name} »`,
    user.id);
  saveDB();
  return { fiche: publicFiche(fiche) };
}
function hInterest(id, body, user) {
  requireUser(user);
  const fiche = getFiche(id);
  const interested = !!(body || {}).interested;
  const lst = fiche.interests = fiche.interests || [];
  if (interested && !lst.includes(user.id)) { lst.push(user.id); addHistory(fiche, user, "interest"); }
  else if (!interested && lst.includes(user.id)) { lst.splice(lst.indexOf(user.id), 1); addHistory(fiche, user, "uninterest"); }
  fiche.updatedAt = nowIso();
  saveDB();
  return { fiche: publicFiche(fiche) };
}
function hDeleteFiche(id, user) {
  requirePerm(user, "canDeleteFiche", "Supprimer une fiche");
  const f = getFiche(id);
  DB.fiches = DB.fiches.filter((x) => x.id !== f.id);
  DB.tasks = DB.tasks.filter((t) => t.ficheId !== f.id);
  DB.comments = DB.comments.filter((c) => c.ficheId !== f.id);
  saveDB();
  return { ok: true };
}
function hCreateTask(fid, body, user) {
  requirePerm(user, "canManageTasks", "Gérer les tâches");
  const fiche = getFiche(fid);
  const title = (body.title || "").trim();
  if (!title) throw new ApiErr(400, "Le titre de la tâche est obligatoire.");
  const assigned = body.assignedTo;
  if (assigned && !findUser(assigned)) throw new ApiErr(400, "Utilisateur assigné inconnu.");
  const task = { id: newId("t"), ficheId: fiche.id, title, assignedTo: assigned || null, status: "todo", dueDate: body.dueDate || null, createdBy: user.id, createdAt: nowIso() };
  DB.tasks.push(task);
  fiche.updatedAt = nowIso();
  if (assigned && assigned !== user.id) {
    const titre = fiche.values.titre || "(sans titre)";
    queueNotifications([assigned], "task_assigned", fiche, `Nouvelle tâche sur « ${titre} »`, `${user.displayName} vous a assigné la tâche « ${title} » sur la fiche « ${titre} »`, user.id);
  }
  saveDB();
  return { task: publicTask(task) };
}
function hUpdateTask(id, body, user) {
  requireUser(user);
  const task = getTask(id);
  const all = hasPerm(user, "canManageTasks");
  const isAssignee = task.assignedTo === user.id;
  if (!(all || isAssignee)) throw new ApiErr(403, "Vous ne pouvez pas modifier cette tâche.");
  if (!all && Object.keys(body).some((k) => k !== "status")) throw new ApiErr(403, "En tant qu'assigné, vous ne pouvez modifier que le statut de la tâche.");
  const oldAssignee = task.assignedTo;
  if (all) {
    if ("title" in body) task.title = String(body.title).trim() || task.title;
    if ("assignedTo" in body) {
      if (body.assignedTo && !findUser(body.assignedTo)) throw new ApiErr(400, "Utilisateur assigné inconnu.");
      task.assignedTo = body.assignedTo || null;
    }
    if ("dueDate" in body) task.dueDate = body.dueDate || null;
  }
  if ("status" in body) {
    if (!["todo", "done"].includes(body.status)) throw new ApiErr(400, "Statut invalide (todo|done).");
    task.status = body.status;
  }
  const na = task.assignedTo;
  if (na && na !== oldAssignee && na !== user.id) {
    const fiche = DB.fiches.find((f) => f.id === task.ficheId);
    if (fiche) {
      const titre = fiche.values.titre || "(sans titre)";
      queueNotifications([na], "task_assigned", fiche, `Tâche réassignée sur « ${titre} »`, `${user.displayName} vous a assigné la tâche « ${task.title} » sur la fiche « ${titre} »`, user.id);
    }
  }
  saveDB();
  return { task: publicTask(task) };
}
function hDeleteTask(id, user) {
  requirePerm(user, "canManageTasks", "Gérer les tâches");
  const t = getTask(id);
  DB.tasks = DB.tasks.filter((x) => x.id !== t.id);
  saveDB();
  return { ok: true };
}
function hCreateComment(fid, body, user) {
  requirePerm(user, "canComment", "Commenter une fiche");
  const fiche = getFiche(fid);
  const text = (body.text || "").trim();
  if (!text) throw new ApiErr(400, "Le commentaire ne peut pas être vide.");
  const comment = { id: newId("c"), ficheId: fiche.id, authorId: user.id, text, createdAt: nowIso() };
  DB.comments.push(comment);
  fiche.updatedAt = nowIso();
  const titre = fiche.values.titre || "(sans titre)";
  queueNotifications(ficheStakeholders(fiche), "comment", fiche, `Nouveau commentaire sur « ${titre} »`, `${user.displayName} a commenté « ${titre} » : « ${text.slice(0, 140)} »`, user.id);
  saveDB();
  return { comment: publicComment(comment) };
}
function hDeleteComment(id, user) {
  requireUser(user);
  const c = DB.comments.find((x) => x.id === id);
  if (!c) throw new ApiErr(404, "Commentaire introuvable.");
  if (c.authorId !== user.id && !hasPerm(user, "admin")) throw new ApiErr(403, "Vous ne pouvez supprimer que vos propres commentaires.");
  DB.comments = DB.comments.filter((x) => x.id !== c.id);
  saveDB();
  return { ok: true };
}
function hListUsers(user) {
  requirePerm(user, "canManageUsers", "Gérer les utilisateurs");
  return { users: DB.users.map(publicUser), groups: DB.groups };
}
function hCreateUser(body, user) {
  requirePerm(user, "canManageUsers", "Gérer les utilisateurs");
  const username = (body.username || "").trim().toLowerCase();
  const password = body.password || "";
  const display = (body.displayName || "").trim() || username;
  const gid = body.groupId;
  if (!/^[a-z0-9_.-]{3,32}$/.test(username)) throw new ApiErr(400, "Nom d'utilisateur invalide (3-32 car. : lettres, chiffres, _ . -).");
  if (password.length < 4) throw new ApiErr(400, "Le mot de passe doit faire au moins 4 caractères.");
  if (!gid) throw new ApiErr(400, "Chaque utilisateur doit être rattaché à un groupe.");
  if (!findGroup(gid)) throw new ApiErr(400, "Groupe inconnu.");
  if (DB.users.some((u) => u.username === username)) throw new ApiErr(409, "Ce nom d'utilisateur existe déjà.");
  const u = { id: newId("u"), username, displayName: display, groupId: gid, passwordHash: hashPassword(password), email: null, notifications: defaultNotifs(), createdAt: nowIso() };
  DB.users.push(u);
  saveDB();
  return { user: publicUser(u) };
}
function hUpdateUser(id, body, user) {
  requirePerm(user, "canManageUsers", "Gérer les utilisateurs");
  const t = findUser(id);
  if (!t) throw new ApiErr(404, "Utilisateur introuvable.");
  if ("displayName" in body) t.displayName = (body.displayName || "").trim() || t.displayName;
  if ("groupId" in body) {
    if (!findGroup(body.groupId)) throw new ApiErr(400, "Groupe inconnu.");
    t.groupId = body.groupId;
  }
  if (body.password) {
    if (body.password.length < 4) throw new ApiErr(400, "Le mot de passe doit faire au moins 4 caractères.");
    t.passwordHash = hashPassword(body.password);
  }
  saveDB();
  return { user: publicUser(t) };
}
function hDeleteUser(id, user) {
  requirePerm(user, "canManageUsers", "Gérer les utilisateurs");
  const t = findUser(id);
  if (!t) throw new ApiErr(404, "Utilisateur introuvable.");
  if (t.id === user.id) throw new ApiErr(400, "Vous ne pouvez pas supprimer votre propre compte.");
  DB.users = DB.users.filter((u) => u.id !== t.id);
  for (const [tok, s] of Object.entries(DB.sessions)) if (s.userId === t.id) delete DB.sessions[tok];
  saveDB();
  return { ok: true };
}
function hListGroups(user) {
  requirePerm(user, "canManageUsers", "Gérer les groupes");
  const usage = {};
  for (const g of DB.groups) usage[g.id] = DB.users.filter((u) => u.groupId === g.id).length;
  return { groups: DB.groups, usage };
}
function validateGroupPayload(body, existing) {
  const name = (body.name || "").trim().toLowerCase();
  const label = (body.label || "").trim() || name;
  if (!existing && !/^[a-z0-9_-]{2,32}$/.test(name)) throw new ApiErr(400, "Nom de rôle invalide (2-32 car. : lettres, chiffres, _ -).");
  if (!existing && DB.groups.some((g) => g.name === name)) throw new ApiErr(409, "Ce rôle existe déjà.");
  const perms = {};
  for (const p of window.__SEED__.allPerms) perms[p] = !!((body.permissions || {})[p]);
  perms.admin = !!((body.permissions || {}).admin);
  return { name, label, perms };
}
function hCreateGroup(body, user) {
  requirePerm(user, "canManageUsers", "Gérer les groupes");
  const { name, label, perms } = validateGroupPayload(body, null);
  const g = { id: newId("group"), name, label, permissions: perms };
  DB.groups.push(g);
  saveDB();
  return { group: g };
}
function hUpdateGroup(id, body, user) {
  requirePerm(user, "canManageUsers", "Gérer les groupes");
  const g = findGroup(id);
  if (!g) throw new ApiErr(404, "Rôle introuvable.");
  if ("label" in body) g.label = (body.label || "").trim() || g.label;
  if ("permissions" in body) for (const p of [...window.__SEED__.allPerms, "admin"]) if (p in body.permissions) g.permissions[p] = !!body.permissions[p];
  saveDB();
  return { group: g };
}
function hDeleteGroup(id, user) {
  requirePerm(user, "canManageUsers", "Gérer les groupes");
  const g = findGroup(id);
  if (!g) throw new ApiErr(404, "Rôle introuvable.");
  if (g.name === "admin") throw new ApiErr(400, "Le rôle admin ne peut pas être supprimé.");
  if (DB.users.some((u) => u.groupId === g.id)) throw new ApiErr(409, "Ce rôle est encore attribué à des utilisateurs.");
  DB.groups = DB.groups.filter((x) => x.id !== g.id);
  saveDB();
  return { ok: true };
}
function hGetWorkflowAdmin(user) {
  requirePerm(user, "canEditWorkflow", "Modifier le workflow");
  return { workflow: workflowPublic(), groups: DB.groups };
}
function hPutWorkflow(body, user) {
  requirePerm(user, "canEditWorkflow", "Modifier le workflow");
  const wf = body.workflow || {};
  const stages = wf.stages || [], fields = wf.fields || [];
  if (!stages.length) throw new ApiErr(400, "Le workflow doit contenir au moins une étape.");
  if (!fields.length) throw new ApiErr(400, "Le workflow doit contenir au moins un champ.");
  const sids = stages.map((s) => s.id);
  if (new Set(sids).size !== sids.length) throw new ApiErr(400, "Identifiants d'étapes en double.");
  const names = stages.map((s) => s.name);
  if (new Set(names).size !== names.length) throw new ApiErr(400, "Noms d'étapes en double.");
  for (const s of stages) for (const nx of s.next || []) if (!sids.includes(nx)) throw new ApiErr(400, `Transition vers une étape inconnue : ${nx}`);
  const gnames = new Set([...DB.groups.map((g) => g.name), "*"]);
  const keys = fields.map((f) => f.key);
  if (new Set(keys).size !== keys.length) throw new ApiErr(400, "Clés de champs en double.");
  for (const f of fields) {
    if (!/^[a-zA-Z0-9_]{2,40}$/.test(f.key || "")) throw new ApiErr(400, `Clé de champ invalide : ${f.key}`);
    if (!["text", "textarea", "number", "select", "date", "checkbox"].includes(f.type)) throw new ApiErr(400, `Type de champ invalide pour « ${f.key} ».`);
    if (f.type === "select" && !(f.options || []).length) throw new ApiErr(400, `Le champ select « ${f.key} » doit avoir des options.`);
    for (const r of f.editableBy || []) if (!gnames.has(r)) throw new ApiErr(400, `Groupe inconnu dans editableBy de « ${f.key} » : ${r}`);
  }
  const newStages = stages.map((s, i) => ({ id: s.id, name: s.name, order: parseInt(s.order != null ? s.order : i, 10) || 0, next: s.next == null ? null : [...s.next] }));
  const newFields = fields.map((f) => ({
    key: f.key, label: f.label || f.key, type: f.type, required: !!f.required,
    editableBy: f.editableBy || [], showOnCard: !!f.showOnCard, options: f.options || [],
    default: f.default != null ? f.default : null, section: f.section || null,
  }));
  DB.workflow = { stages: newStages, fields: newFields };
  reassignOrphanFiches();
  saveDB();
  return { workflow: workflowPublic() };
}

/* ------------------------------ dispatch ----------------------------------- */
async function localApi(path, { method = "GET", body } = {}) {
  await loadDB();
  const user = currentUser();
  const m = (re) => { const r = path.match(re); return r && r[1]; };
  let out;
  if (method === "POST" && path === "/api/login") out = hLogin(body || {});
  else if (method === "POST" && path === "/api/logout") { dropSession(); out = { ok: true }; }
  else if (method === "GET" && path === "/api/me") out = hMe(user);
  else if (method === "PATCH" && path === "/api/profile") out = hProfile(body || {}, user);
  else if (method === "GET" && path === "/api/notifications") out = hNotifs(user);
  else if (method === "POST" && path === "/api/notifications/read") out = hNotifsRead(body, user);
  else if (method === "GET" && path === "/api/fiches") out = hListFiches(user);
  else if (method === "POST" && path === "/api/fiches") out = hCreateFiche(body || {}, user);
  else if (method === "GET" && m(/^\/api\/fiches\/([^/]+)$/)) out = hGetFiche(m(/^\/api\/fiches\/([^/]+)$/), user);
  else if (method === "PATCH" && m(/^\/api\/fiches\/([^/]+)$/)) out = hUpdateFiche(m(/^\/api\/fiches\/([^/]+)$/), body || {}, user);
  else if (method === "DELETE" && m(/^\/api\/fiches\/([^/]+)$/)) out = hDeleteFiche(m(/^\/api\/fiches\/([^/]+)$/), user);
  else if (method === "POST" && m(/^\/api\/fiches\/([^/]+)\/move$/)) out = hMoveFiche(m(/^\/api\/fiches\/([^/]+)\/move$/), body || {}, user);
  else if (method === "POST" && m(/^\/api\/fiches\/([^/]+)\/interest$/)) out = hInterest(m(/^\/api\/fiches\/([^/]+)\/interest$/), body || {}, user);
  else if (method === "POST" && m(/^\/api\/fiches\/([^/]+)\/tasks$/)) out = hCreateTask(m(/^\/api\/fiches\/([^/]+)\/tasks$/), body || {}, user);
  else if (method === "PATCH" && m(/^\/api\/tasks\/([^/]+)$/)) out = hUpdateTask(m(/^\/api\/tasks\/([^/]+)$/), body || {}, user);
  else if (method === "DELETE" && m(/^\/api\/tasks\/([^/]+)$/)) out = hDeleteTask(m(/^\/api\/tasks\/([^/]+)$/), user);
  else if (method === "POST" && m(/^\/api\/fiches\/([^/]+)\/comments$/)) out = hCreateComment(m(/^\/api\/fiches\/([^/]+)\/comments$/), body || {}, user);
  else if (method === "DELETE" && m(/^\/api\/comments\/([^/]+)$/)) out = hDeleteComment(m(/^\/api\/comments\/([^/]+)$/), user);
  else if (method === "GET" && path === "/api/admin/users") out = hListUsers(user);
  else if (method === "POST" && path === "/api/admin/users") out = hCreateUser(body || {}, user);
  else if (method === "PATCH" && m(/^\/api\/admin\/users\/([^/]+)$/)) out = hUpdateUser(m(/^\/api\/admin\/users\/([^/]+)$/), body || {}, user);
  else if (method === "DELETE" && m(/^\/api\/admin\/users\/([^/]+)$/)) out = hDeleteUser(m(/^\/api\/admin\/users\/([^/]+)$/), user);
  else if (method === "GET" && path === "/api/admin/groups") out = hListGroups(user);
  else if (method === "POST" && path === "/api/admin/groups") out = hCreateGroup(body || {}, user);
  else if (method === "PATCH" && m(/^\/api\/admin\/groups\/([^/]+)$/)) out = hUpdateGroup(m(/^\/api\/admin\/groups\/([^/]+)$/), body || {}, user);
  else if (method === "DELETE" && m(/^\/api\/admin\/groups\/([^/]+)$/)) out = hDeleteGroup(m(/^\/api\/admin\/groups\/([^/]+)$/), user);
  else if (method === "GET" && path === "/api/admin/workflow") out = hGetWorkflowAdmin(user);
  else if (method === "PUT" && path === "/api/admin/workflow") out = hPutWorkflow(body || {}, user);
  else throw new ApiErr(404, "Route introuvable.");
  return out;
}
