# Drone Checklist

Application web installable (PWA) pour préparer, vérifier, suivre et clôturer une sortie de vol drone, sans rien oublier et dans les règles de la catégorie ouverte (France, réglementation européenne).

Un seul code pour **PC Windows, iPhone et iPad**. Mode sombre. Fonctionne **hors ligne** une fois ouverte une première fois.

## Ce que fait la première version

| Étape | Contenu |
| --- | --- |
| Configuration | Profil pilote (n° exploitant AlphaTango, attestation A1/A3, assurance RC, dossier des justificatifs dans Dropbox), drone, batteries et cycles, items de checklist personnels. |
| 1. Préparation | Mission et plans à tourner, lieu et légalité (Géoportail, agglomération, ZICAD, SIA, coucher du soleil), papiers, météo saisie à la main avec alerte au-delà de 38 km/h, matériel. |
| 2. Sur site | Commence par **« Quelle batterie est montée ? »** : avec la batterie Plus, le Mini 5 Pro perd la classe C0 et la checklist ajoute les conditions A3 (bloquantes). Environnement, drone et réglages, caméra. |
| 3. En vol | Gros chrono, alerte sonore et vibration après N minutes, événements en un geste (vent fort, personne, signal faible, retour auto, plan tourné, note), journal horodaté, plusieurs vols par sortie, écran maintenu allumé. |
| 4. Clôture | Bilan (vols, temps, alertes, plans), checklist après vol, mise à jour automatique des cycles de batterie, compte rendu exportable en PDF, carnet de vol. |

Chaque phase se présente comme une page de **grosses tuiles à toucher** : grise = à faire, verte = fait (avec l'heure), hachurée = non applicable avec motif, liseré rouge = bloquant. Un compteur fixé en haut affiche en temps réel le nombre de points faits, restants et bloquants, et le bouton « Reste à faire » masque ce qui est déjà réglé. Sur téléphone, la barre d'onglets est masquée sur ces pages pour laisser toute la place aux tuiles.

Règles transverses :

- Les items **bloquants** empêchent de passer à l'étape suivante tant qu'ils ne sont pas cochés ou justifiés (« N/A » avec motif, repris dans le compte rendu).
- Les items liés aux drones de 800 g et plus (enregistrement du drone, signalement électronique) sont masqués pour le Mini 5 Pro et réapparaissent si la masse change.
- **Échéancier** : enregistrement d'exploitant AlphaTango, attestation A1/A3, assurance RC et échéances personnelles, avec leur statut (valide, bientôt, expirée). Alerte sur l'accueil 90 jours avant (45 pour l'assurance).
- **Alertes dans le calendrier** : « Ajouter à mon calendrier » crée un fichier `.ics` avec un événement par échéance et des alarmes avant, pour être prévenu même app fermée (iPhone, iPad, Outlook).
- Autres rappels sur l'accueil : firmware non vérifié depuis 30 jours, batteries très utilisées, absence de sauvegarde.

## Sauvegarde (Dropbox)

Les données restent sur l'appareil (stockage du navigateur). Dans **Réglages > Sauvegarde** :

- **Exporter** crée un fichier `drone-checklist-sauvegarde-AAAA-MM-JJ.json`. Sur iPhone et iPad, la feuille de partage permet « Enregistrer dans Fichiers » puis le dossier Dropbox. Sur PC, déplacer le fichier téléchargé dans Dropbox.
- **Importer** une sauvegarde complète remplace les données de l'appareil, pour passer du PC à l'iPhone par exemple.
- **Importer** un fichier de profil (`"kind": "profil"`) met seulement à jour le profil pilote (numéros, dates de validité) sans toucher aux sorties ni à la flotte. Ce fichier personnel reste dans Dropbox, jamais dans ce dépôt public.

Pas de synchronisation automatique dans cette version. Les justificatifs officiels ne sont jamais copiés dans l'app : le profil indique seulement le dossier Dropbox où ils se trouvent.

## Essayer en local

Aucune dépendance à installer, pas de compilation.

```bash
npm start            # sert le dossier sur http://localhost:8080
npm test             # tests de la logique métier (Node 18 ou plus)
```

Ou n'importe quel serveur statique (`python -m http.server`). Ouvrir directement `index.html` depuis le disque ne fonctionne pas (modules JavaScript).

## Installer sur l'iPhone, l'iPad ou le PC

Il faut que l'app soit servie en HTTPS. Le dépôt la publie sur GitHub Pages à chaque mise à jour de `main` (workflow `.github/workflows/pages.yml`), une fois ce réglage fait une seule fois :

1. GitHub Pages sur un dépôt privé demande un abonnement payant (GitHub Pro). Sinon, rendre le dépôt public (Settings > General > Danger Zone > Change visibility). Les données de vol ne sont jamais dans le dépôt : elles restent sur vos appareils.
2. Settings > Pages > Build and deployment > Source : choisir **GitHub Actions**.
3. Fusionner la pull request (ou relancer le workflow dans l'onglet Actions). L'adresse sera `https://yannledour-commits.github.io/Drone-Checklist/`.

Ensuite :

- **iPhone / iPad** : ouvrir l'adresse dans Safari, bouton Partager, « Sur l'écran d'accueil ».
- **PC Windows** : ouvrir l'adresse dans Edge ou Chrome, icône « Installer l'application » dans la barre d'adresse.

## Organisation du code

```
index.html              structure, navigation (barre du bas sur téléphone, menu latéral sur PC)
css/app.css             thème sombre, mise en page, impression PDF
js/checklists.js        contenu des checklists par défaut (items, bloquants, conditions)
js/rules.js             logique pure : conditions, progression, rappels, bilan (testée)
js/store.js             stockage local, export et import de sauvegarde
js/ui.js                icônes, dialogues, formats de date
js/app.js               routeur et écrans
sw.js                   cache hors ligne (changer VERSION à chaque mise à jour)
tests/rules.test.mjs    tests unitaires
```

Pour modifier une checklist par défaut, éditer `js/checklists.js`. Chaque item a un identifiant stable : ne pas le changer, sinon les coches des sorties existantes sont perdues.

## Avertissement

Le contenu réglementaire date de décembre 2026. Les règles évoluent : vérifier régulièrement sur [le site du ministère](https://www.ecologie.gouv.fr/politiques-publiques/exploitation-drones-categorie-ouverte). Cette app aide à ne rien oublier, elle ne remplace pas la responsabilité du télépilote.
