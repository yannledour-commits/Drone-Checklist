# Drone Checklist

Application web installable (PWA) pour préparer, vérifier, suivre et clôturer une sortie de vol drone, sans rien oublier et dans les règles de la catégorie ouverte (France, réglementation européenne).

Un seul code pour **PC Windows, iPhone et iPad**. Mode sombre. Fonctionne **hors ligne** une fois ouverte une première fois.

## Ce que fait la première version

| Étape | Contenu |
| --- | --- |
| Configuration | Profil pilote (n° exploitant AlphaTango, attestation A1/A3, assurance RC, dossier des justificatifs dans Dropbox), drone, batteries et cycles, items de checklist personnels. |
| 1. Préparation (chez soi, la veille) | Cinq étapes : **Lieu** (recherche d'une adresse précise, d'un monument ou d'une commune, point de décollage placé en touchant une carte photo aérienne ou plan avec les zones drones en couleur, ou GPS sur place ; altitude du sol, relief à 500 m et limite de hauteur conseillée, lien Géoportail « Restrictions drones » centré sur le lieu, itinéraire), **Météo** (prévision heure par heure : vent, rafales, vent à 120 m, pluie, température, lever et coucher du soleil), **Papiers**, **Matériel**, **Mission** et plans à tourner. |
| 2. Sur site | Quatre étapes : **Batterie** (« Quelle batterie est montée ? » : avec la batterie Plus, le Mini 5 Pro perd la classe C0 et la checklist ajoute les conditions A3, bloquantes), **Environnement** avec la météo mesurée maintenant, **Drone** et réglages, **Caméra**. |
| 3. En vol | Gros chrono, alerte sonore et vibration après N minutes, événements en un geste (vent fort, personne, signal faible, retour auto, plan tourné, note), journal horodaté, plusieurs vols par sortie, écran maintenu allumé. |
| 4. Clôture | Après vol (dont « tout le matériel est rentré »), puis bilan (vols, temps, alertes, plans), mise à jour des cycles de batterie, compte rendu exportable en PDF, carnet de vol. |

Chaque phase a sa couleur (bleu, orange, rouge, violet) et se découpe en **étapes courtes**, une page chacune, avec des onglets en haut qui montrent l'avancement (fait, en cours, bloquant). Chaque étape présente de **grosses tuiles à toucher** : grise = à faire, verte = fait (avec l'heure), hachurée = non applicable (en un geste ; motif demandé seulement pour un point bloquant), liseré rouge = bloquant. Le compteur de la phase reste fixé en haut, et des boutons Précédent / Suivant en bas mènent d'une étape à l'autre. Si un point bloquant se trouve dans une autre étape, le bouton de fin de phase y conduit directement.

**Liste de matériel adaptée**, rangée par familles (drone et pilotage, batteries et charge, cartes et rushes, image, transport et terrain) : on choisit voiture, vélo ou à pied (le choix est retenu). La liste ajoute alors ce qu'il faut : chargeur et câbles, prise allume-cigare 12 V, disque externe et ordinateur en voiture ; batterie externe, sac étanche, housse antichoc, eau et coupe-vent à vélo ; batterie externe, sac à dos, tapis de décollage, eau et coupe-vent à pied. Si la prévision annonce du froid (moins de 8 °C) ou de la pluie, elle ajoute batteries au chaud et gants, ou housse de pluie.

**Hauteur max de la zone** : au choix du lieu, l'app interroge la carte officielle des restrictions drones (DGAC, diffusée par l'IGN sur Géoportail) au point de décollage et dans un rayon de 500 m. Elle affiche les zones trouvées (« Vol interdit », « Hauteur maximale de vol de 30 m »…) et conseille la hauteur la plus basse entre la zone et le relief. Le point bloquant « Hauteur max de la zone vérifiée » rappelle de la contrôler, et sur site le bouton « Vérifier ici (GPS) » refait la vérification à la position réelle et indique l'écart avec le point prévu.

**Données externes** (gratuites, sans compte) : Open-Meteo pour la recherche de lieu, l'altitude et la météo ; IGN (Géoplateforme) pour le nom de la commune à partir du GPS et pour la carte des zones ; Géoportail pour la carte des restrictions ; fonds de carte IGN (photo aérienne, plan) avec Leaflet, inclus dans `vendor/leaflet` (licence BSD). Sans réseau, tout se saisit à la main et les données déjà chargées restent disponibles hors ligne. Le relief vient d'un modèle satellite : à confirmer sur place.

Règles transverses :

- Les items **bloquants** empêchent de passer à l'étape suivante tant qu'ils ne sont pas cochés ou marqués « N/A » avec un motif, repris dans le compte rendu (pour les autres points, « N/A » se fait en un geste).
- Les items liés aux drones de 800 g et plus (enregistrement du drone, signalement électronique) sont masqués pour le Mini 5 Pro et réapparaissent si la masse change.
- **Échéancier** : enregistrement d'exploitant AlphaTango, attestation A1/A3, assurance RC et échéances personnelles, avec leur statut (valide, bientôt, expirée). Alerte sur l'accueil 90 jours avant (45 pour l'assurance).
- **Alertes dans le calendrier** : « Ajouter à mon calendrier » crée un fichier `.ics` avec un événement par échéance et des alarmes avant, pour être prévenu même app fermée (iPhone, iPad, Outlook).
- Autres rappels sur l'accueil : firmware non vérifié depuis 30 jours, batteries très utilisées, absence de sauvegarde.

## Vols importés d'AirData

DJI ne donne pas d'accès public aux données de la radiocommande. AirData récupère les journaux de DJI Fly après chaque vol, et l'app importe ensuite ces vols :

1. Une fois : créer un compte sur app.airdata.com et activer la synchronisation automatique des journaux DJI Fly (compte DJI lié dans AirData).
2. Après la sortie : sur AirData, ouvrir le vol puis télécharger le **CSV** (lien sous la carte du vol). Sur iPad ou iPhone, l'enregistrer dans Fichiers.
3. Dans l'app : Clôture > Bilan, compte rendu ou Carnet de vol > « Importer des vols AirData ». On peut choisir plusieurs fichiers à la fois.

Chaque vol est rattaché à la sortie du même jour, la plus proche du décollage. Sinon, une sortie « Vol importé » est créée dans le carnet. L'app reprend la durée, la hauteur max (comparée à la limite conseillée de la sortie), la distance, la vitesse, la batterie, les photos et la vidéo, la trace et les messages. Les fichiers sont lus sur l'appareil, rien n'est envoyé.

Le CSV ne dit pas quelle batterie a volé (pas de numéro de série). Sous chaque vol importé, la liste « Batterie utilisée » l'indique : un cycle est ajouté à cette batterie, sauf si la sortie a déjà un journal de vol dans l'app (le cycle y est déjà compté à la clôture). Changer de batterie déplace le cycle.

## Ajouter ses propres items

En bas de chaque étape de checklist, « Ajouter un item à cette étape » ouvre un formulaire : libellé, famille où le ranger (ex. Préparation › Matériel › Image) ou nouvelle famille (ex. « Électronique et son »), et option bloquant. La liste complète se gère dans Réglages > Mes items de checklist.

## Synchronisation entre appareils (Dropbox)

Dans **Réglages > Synchronisation**, connectez Dropbox sur chaque appareil (iPad, iPhone, PC). Ensuite, les sorties, la flotte, le profil et les réglages restent identiques partout : l'app échange avec Dropbox à l'ouverture, au retour sur l'app, au retour du réseau, et quelques secondes après chaque modification.

- La connexion se fait directement depuis le navigateur (OAuth PKCE), sans serveur ni secret. L'app n'accède qu'à son propre dossier : Dropbox › Applications › (nom de l'app Dropbox), fichier `drone-checklist.json`.
- Fusion élément par élément (sortie, drone, batterie…) : si un seul appareil a modifié un élément, sa version gagne. Si les deux l'ont modifié, c'est la plus récente. Une suppression faite d'un côté est reportée.
- Le jeton d'accès reste sur l'appareil et n'apparaît jamais dans les sauvegardes. Hors ligne, l'app fonctionne normalement et rattrape au retour du réseau.

Une seule fois, il faut créer une « app » Dropbox sur https://www.dropbox.com/developers/apps : Scoped access, App folder, permissions `files.content.read` et `files.content.write`, et l'adresse de l'app en Redirect URI. Puis saisir son **App key** (pas l'App secret) dans les réglages, ou la mettre dans `DROPBOX_APP_KEY` (`js/sync.js`).

## Sauvegarde par fichier

Les données restent sur l'appareil (stockage du navigateur). Dans **Réglages > Sauvegarde** :

- **Exporter** crée un fichier `drone-checklist-sauvegarde-AAAA-MM-JJ.json`. Sur iPhone et iPad, la feuille de partage permet « Enregistrer dans Fichiers » puis le dossier Dropbox. Sur PC, déplacer le fichier téléchargé dans Dropbox.
- **Importer** une sauvegarde complète remplace les données de l'appareil, pour passer du PC à l'iPhone par exemple.
- **Importer** un fichier de profil (`"kind": "profil"`) met seulement à jour le profil pilote (numéros, dates de validité) sans toucher aux sorties ni à la flotte. Ce fichier personnel reste dans Dropbox, jamais dans ce dépôt public.

Les justificatifs officiels ne sont jamais copiés dans l'app : le profil indique seulement le dossier Dropbox où ils se trouvent.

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
js/geo.js               lieu, relief, météo : appels Open-Meteo et IGN, calculs testés
js/airdata.js           lecture des CSV AirData et rattachement aux sorties (testé)
js/sync.js              synchronisation Dropbox (connexion PKCE, fusion testée)
js/map.js               carte du point de décollage (Leaflet, fonds IGN, calque des zones drones)
js/store.js             stockage local, export et import de sauvegarde
js/ui.js                icônes, dialogues, formats de date
js/app.js               routeur et écrans
sw.js                   cache hors ligne (changer VERSION à chaque mise à jour)
tests/*.test.mjs        tests unitaires
```

Pour modifier une checklist par défaut, éditer `js/checklists.js`. Chaque item a un identifiant stable : ne pas le changer, sinon les coches des sorties existantes sont perdues.

## Avertissement

Le contenu réglementaire date de décembre 2026. Les règles évoluent : vérifier régulièrement sur [le site du ministère](https://www.ecologie.gouv.fr/politiques-publiques/exploitation-drones-categorie-ouverte). Cette app aide à ne rien oublier, elle ne remplace pas la responsabilité du télépilote.
