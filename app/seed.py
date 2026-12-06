"""Données de démonstration + définitions par défaut (groupes officiels, workflow CAL)."""
import os

from .state import DB, now_iso
from .security import hash_password
from .models import default_notifications

# ---------------------------------------------------------------------------
# Données de démonstration
# ---------------------------------------------------------------------------

ALL_PERMS = ["canCreateFiche", "canChangeStatus", "canManageTasks",
             "canComment", "canDeleteFiche", "canManageUsers", "canEditWorkflow"]


def default_workflow():
    """Définition centrale du workflow : étapes (processus CAL) + fiche « Déclaration du besoin par l'entité ».
    Chaque champ peut porter une « section » (titre de groupe affiché dans l'interface)."""
    stages = [
        {"id": "s-entree", "name": "Entrée", "order": 0, "next": None},
        {"id": "s-comite-selection", "name": "Comité Sélection", "order": 1, "next": None},
        {"id": "s-comite-cal", "name": "Comité CAL", "order": 2, "next": None},
        {"id": "s-comite-cal-plus", "name": "Comité CAL Plus", "order": 3, "next": None},
        {"id": "s-comex", "name": "Comex", "order": 4, "next": None},
        {"id": "s-valid", "name": "Validé", "order": 5, "next": None},
        {"id": "s-non", "name": "Non", "order": 6, "next": None},
    ]
    fields = []

    def _f(key, label, type="text", section=None, options=None, default=None,
           required=False, show=False, editable=("Correspondant", "Référent", "Sponsor", "Comité Sélection")):
        d = {"key": key, "label": label, "type": type, "required": required,
             "editableBy": list(editable), "showOnCard": show,
             "options": options or [], "default": default, "section": section or None}
        fields.append(d)

    LEVIERS = ["Gain de temps", "Réduction des erreurs", "Gain de productivité",
               "Amélioration de la qualité", "Conformité réglementaire",
               "Expérience utilisateur", "Autre"]
    # --- Identification ---
    _f("titre", "Nom de la demande du cas d'usage", required=True, show=True,
       section="Identification", editable=("Correspondant", "Référent", "Sponsor", "Comité Sélection"))
    _f("idDemande", "ID de la demande", show=True, section="Identification",
       editable=("Correspondant", "Référent", "Sponsor", "Comité Sélection"))
    _f("idCAL", "ID de la CAL (sur 3 caractères)", default="CIB", section="Identification",
       editable=("Correspondant", "Référent", "Sponsor", "Comité Sélection"))
    _f("confidentiel", "Confidentiel", type="select", options=["OUI", "NON"], default="NON",
       show=True, section="Identification", editable=("Correspondant", "Référent", "Sponsor", "Comité Sélection"))
    _f("codeEquipe", "Code interne équipe Transverse", section="Identification",
       editable=("Correspondant", "Référent", "Sponsor", "Comité Sélection"))
    # --- Description du besoin ou de la problématique ---
    _f("descriptionBesoin", "Description du besoin ou de la problématique "
       "(pourquoi ce besoin, en quoi le cas d'usage est pertinent pour le métier, quel est l'objet)",
       type="textarea", required=True, section="Description du besoin ou de la problématique")
    _f("referents", "Référents", type="textarea", editable=(),  # réservé à l'admin
       default="Référent IA métiers : Yann BELVISI\n"
               "Référent IA CF/OCRF : Stéphane GARCIA / Laurianne LESSALLE\n"
               "Référent MoE : L. THEVENET / S. LECLERCQ / O. NOSETTI",
       section="Description du besoin ou de la problématique")
    # --- Process actuel ---
    _f("processActuel", "Process actuel (pas à pas : qui fait quoi, quand, combien de temps à chaque étape)",
       type="textarea", section="Process actuel")
    # --- Documents, fichiers, informations en entrée ---
    _f("documentsEntree", "Documents, fichiers, informations en entrée (typologie de fichiers, taille)",
       type="textarea", section="Documents, fichiers, informations en entrée")
    _f("volumesActuels", "Volumes et périmètres actuels (opérations, documents, utilisateurs, entités)",
       type="textarea", section="Documents, fichiers, informations en entrée")
    # --- Attendu cible ---
    _f("attenduCible", "Attendu cible (informations restituées, destinataires, format : texte/mail/document, "
       "longueur, langue, tableau, résultat de calcul, fichiers vers d'autres applications...)",
       type="textarea", section="Attendu cible")
    _f("volumesCibles", "Volumes et périmètres cibles (opérations, documents, utilisateurs, entités)",
       type="textarea", section="Attendu cible")
    # --- Impact ---
    _f("impact", "Impact (services/utilisateurs concernés et nombre de personnes impactées)",
       type="textarea", section="Impact", editable=("Correspondant", "Référent", "Sponsor", "Comité Sélection"))
    _f("questionnaireRIA", "Résultat du questionnaire RIA", section="Impact", editable=("Correspondant", "Référent", "Sponsor", "Comité Sélection"))
    _f("categorie", "Catégorie du cas d'usage", type="select", show=True,
       options=["Automatisation", "Analyse de données", "Assistant conversationnel",
                "Document intelligent (OCR)", "Prédiction", "Autre"],
       default="Autre", section="Impact", editable=("Correspondant", "Référent", "Sponsor", "Comité Sélection"))
    _f("planStrategique", "Demande stratégique (Plan Stratégique)", type="select",
       options=["OUI", "NON"], default="NON", section="Impact", editable=("Correspondant", "Référent", "Sponsor", "Comité Sélection"))
    _f("impactCompetences", "Impact sur les compétences", type="select",
       options=["Faible", "Moyen", "Fort"], default="Faible", section="Impact", editable=("Correspondant", "Référent", "Sponsor", "Comité Sélection"))
    # --- Objectifs d'amélioration (3 lignes : levier / indicateur / valeurs actuelle et cible) ---
    for i in (1, 2, 3):
        _f(f"levier{i}", f"Levier de bénéfice n°{i}", type="select", options=LEVIERS,
           section="Objectifs d'amélioration")
        _f(f"indicateur{i}", f"Indicateur de succès n°{i}", section="Objectifs d'amélioration")
        _f(f"valeurActuelle{i}", f"Valeur de référence actuelle n°{i}", section="Objectifs d'amélioration")
        _f(f"valeurCible{i}", f"Valeur de référence cible n°{i}", section="Objectifs d'amélioration")

    # --- Approche technique : analyse CAL (réservée à Référent / Sponsor / Comité Sélection / admin) ---
    TECH = ("Référent", "Sponsor", "Comité Sélection")
    SEC_TECH = "Approche technique : analyse CAL"
    IMPACT3 = ["Faible", "Moyen", "Fort"]
    _f("typologieProjet", "Typologie de projet", type="select",
       options=["Assistant IA", "Automatisation (RPA)", "Analyse de données", "Portail / application",
                "Intégration de données", "Autre"],
       section=SEC_TECH, editable=TECH)
    _f("commentaireSolution", "Commentaire sur la solution", type="textarea", section=SEC_TECH, editable=TECH)
    _f("nbCombinaisons", "Combinaison d'assistants/solutions — nombre de combinaisons", type="number",
       section=SEC_TECH, editable=TECH)
    _f("tailleProjet", "Taille globale du projet (tee-shirt : jours/homme)", type="select",
       options=["XS", "S", "M", "L", "XL", "XXL"], section=SEC_TECH, editable=TECH)
    _f("impactMOE", "Impact MoE", type="select", options=IMPACT3, section=SEC_TECH, editable=TECH)
    _f("participationMetier", "Participation du métier/MoA au développement", type="select", options=IMPACT3,
       section=SEC_TECH, editable=TECH)
    _f("gainsQualitatifs", "Gains qualitatifs estimés", type="textarea", section=SEC_TECH, editable=TECH)
    _f("gainsQuantitatifs", "Gains quantitatifs estimés", type="textarea", section=SEC_TECH, editable=TECH)
    _f("solutionEtagere", "Solution sur étagère", type="select", options=["OUI", "NON"],
       section=SEC_TECH, editable=TECH)
    _f("potentielDemultiplication", "Potentiel de démultiplication", type="select", options=IMPACT3,
       section=SEC_TECH, editable=TECH)
    _f("coutExploitation", "Estimation du coût d'exploitation / coût de RUN", type="select",
       options=["< 5 k€/an", "5-20 k€/an", "20-50 k€/an", "> 50 k€/an"], section=SEC_TECH, editable=TECH)
    _f("equipeDomaineCF", "Équipe/Domaine CF/OCRF concernée", type="text", section=SEC_TECH, editable=TECH)
    _f("niveauROI", "Estimation ROI par la CAL (niveau de ROI)", type="select",
       options=["< 1 an", "1-2 ans", "2-3 ans", "> 3 ans", "Non calculable"], section=SEC_TECH, editable=TECH)
    _f("avisROI", "Avis ROI de la CAL (motivation)", type="textarea", section=SEC_TECH, editable=TECH)
    for x, label in (("MOE", "MOE"), ("CFOCRF", "CF/OCRF"), ("Metier", "Métier")):
        _f(f"avisTechnique{x}", f"1er avis technique {label} — facteurs de complexité et de faisabilité",
           type="textarea", section=SEC_TECH, editable=TECH)
        _f(f"capaciteEngagement{x}", f"Capacité d'engagement {label} (point de vue MoE/MoA, contraintes de disponibilité)",
           type="textarea", section=SEC_TECH, editable=TECH)
        _f(f"vuPar{x}", f"Vu par — PersoID {label} réviseur", type="text", section=SEC_TECH, editable=TECH)
        _f(f"equipeDomaine{x}", f"Équipe/Domaine {label} réviseur", type="text", section=SEC_TECH, editable=TECH)
    _f("avisCAL", "Avis de la CAL (résumé du « pitch » du cas d'usage servant à l'entité et au Comité de priorisation)",
       type="textarea", section=SEC_TECH, editable=TECH)
    return stages, fields


def official_groups():
    """Les 5 groupes officiels de l'application (chaque utilisateur est rattaché à l'un d'eux)."""
    base = {"admin": False, "canCreateFiche": True, "canChangeStatus": False, "canManageTasks": True,
            "canComment": True, "canDeleteFiche": False, "canManageUsers": False, "canEditWorkflow": False}
    tech = dict(base, canChangeStatus=True)
    return [
        {"id": "g-admin", "name": "admin", "label": "Admin",
         "permissions": {p: True for p in ALL_PERMS} | {"admin": True}},
        {"id": "g-correspondant", "name": "Correspondant", "label": "Correspondant", "permissions": dict(base)},
        {"id": "g-referent", "name": "Référent", "label": "Référent", "permissions": dict(tech)},
        {"id": "g-sponsor", "name": "Sponsor", "label": "Sponsor", "permissions": dict(tech)},
        {"id": "g-comite", "name": "Comité Sélection", "label": "Comité Sélection", "permissions": dict(tech)},
    ]


def seed():
    # En production : surcharger via variables d'environnement (voir docker-compose.yml)
    admin_username = (os.environ.get("ADMIN_USERNAME") or "admin").strip().lower() or "admin"
    admin_password = os.environ.get("ADMIN_PASSWORD") or "admin123"
    seed_demo = os.environ.get("SEED_DEMO", "1").lower() not in ("0", "false", "no")
    # Groupes officiels : Correspondant (champs « Déclaration du besoin » uniquement),
    # Référent / Sponsor / Comité Sélection (+ partie « Approche technique » et changement de statut),
    # admin (tous droits).
    groups = official_groups()
    users = [
        {"id": "u-admin", "username": admin_username, "displayName": "Administrateur",
         "groupId": "g-admin", "passwordHash": hash_password(admin_password), "createdAt": now_iso(),
         "email": "admin@example.com", "notifications": default_notifications()},
    ]
    if seed_demo:
        users += [
            {"id": "u-claire", "username": "claire", "displayName": "Claire Martin",
             "groupId": "g-correspondant", "passwordHash": hash_password("claire123"), "createdAt": now_iso(),
             "email": "claire@example.com", "notifications": default_notifications()},
            {"id": "u-marc", "username": "marc", "displayName": "Marc Dubois",
             "groupId": "g-comite", "passwordHash": hash_password("marc123"), "createdAt": now_iso(),
             "email": "marc@example.com", "notifications": default_notifications()},
        ]
    stages, fields = default_workflow()
    workflow = {"stages": stages, "fields": fields}
    fiches = [
        {"id": "f-demo1", "stageId": "s-comite-cal",
         "values": {"titre": "Automatiser le rapprochement des factures fournisseurs",
                    "idDemande": "DEM-2026-014", "idCAL": "CIB", "confidentiel": "NON",
                    "codeEquipe": "TRV-IA-07",
                    "descriptionBesoin": "Les factures fournisseurs sont rapprochées manuellement dans Excel : "
                                         "perte de temps et erreurs de saisie récurrentes.",
                    "processActuel": "1) Réception mail facture (J+0) 2) Saisie manuelle dans Excel (30 min/facture) "
                                    "3) Contrôle manuel 4) Validation comptable.",
                    "documentsEntree": "Factures PDF reçues par mail (~200/mois, ~500 Ko chacune).",
                    "volumesActuels": "200 factures/mois, 1 ETP à 50%, équipe Comptabilité (5 personnes).",
                    "attenduCible": "Tableau Excel alimenté automatiquement + mail de synthèse au responsable.",
                    "volumesCibles": "Même volumétrie, 0 saisie manuelle.",
                    "categorie": "Automatisation", "impactCompetences": "Moyen",
                    "levier1": "Gain de temps", "indicateur1": "Temps de traitement par facture",
                    "valeurActuelle1": "30 min", "valeurCible1": "2 min"},
         "createdBy": "u-claire", "createdAt": now_iso(), "updatedAt": now_iso(),
         "history": [{"at": now_iso(), "by": "u-claire", "action": "create", "to": "s-entree"},
                     {"at": now_iso(), "by": "u-marc", "action": "move", "from": "s-entree", "to": "s-comite-cal"}]},
        {"id": "f-demo2", "stageId": "s-entree",
         "values": {"titre": "Assistant de réponse aux tickets support internes",
                    "idDemande": "DEM-2026-021", "idCAL": "CIB", "confidentiel": "OUI",
                    "descriptionBesoin": "Les tickets support internes sont traités un par un ; "
                                         "proposer des réponses rédigées automatiquement.",
                    "categorie": "Assistant conversationnel"},
         "createdBy": "u-claire", "createdAt": now_iso(), "updatedAt": now_iso(),
         "history": [{"at": now_iso(), "by": "u-claire", "action": "create", "to": "s-entree"}]},
        {"id": "f-demo3", "stageId": "s-valid",
         "values": {"titre": "Extraction OCR des pièces justificatives RH",
                    "idDemande": "DEM-2025-098", "idCAL": "CIB", "confidentiel": "OUI",
                    "descriptionBesoin": "Les PJ RH (mutuelle, RIB...) sont archivées papier ; "
                                         "les extraire automatiquement dans le SIRH.",
                    "categorie": "Document intelligent (OCR)", "planStrategique": "OUI",
                    "questionnaireRIA": " conforme", "impactCompetences": "Faible"},
         "createdBy": "u-claire", "createdAt": now_iso(), "updatedAt": now_iso(),
         "history": [{"at": now_iso(), "by": "u-claire", "action": "create", "to": "s-entree"},
                     {"at": now_iso(), "by": "u-marc", "action": "move", "from": "s-comite-cal", "to": "s-valid"}]},
    ]
    tasks = [
        {"id": "t-demo1", "ficheId": "f-demo1", "title": "Reproduire le bug en local",
         "assignedTo": "u-claire", "status": "done", "dueDate": "2026-11-25",
         "createdBy": "u-claire", "createdAt": now_iso()},
        {"id": "t-demo2", "ficheId": "f-demo1", "title": "Revoir le correctif proposé",
         "assignedTo": "u-marc", "status": "todo", "dueDate": "2026-11-30",
         "createdBy": "u-claire", "createdAt": now_iso()},
        {"id": "t-demo3", "ficheId": "f-demo2", "title": "Chiffrer le développement",
         "assignedTo": "u-claire", "status": "todo", "dueDate": "2026-12-10",
         "createdBy": "u-claire", "createdAt": now_iso()},
    ]
    comments = [
        {"id": "c-demo1", "ficheId": "f-demo1", "authorId": "u-marc",
         "text": "Bug confirmé, je prends la revue du correctif.", "createdAt": now_iso()},
        {"id": "c-demo2", "ficheId": "f-demo1", "authorId": "u-claire",
         "text": "Correctif poussé sur la branche fix/login-timeout.", "createdAt": now_iso()},
    ]
    if not seed_demo:
        fiches, tasks, comments = [], [], []
    DB.update({"groups": groups, "users": users, "workflow": workflow,
               "fiches": fiches, "tasks": tasks, "comments": comments,
               "notifications": [], "sessions": {}})


