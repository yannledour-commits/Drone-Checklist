// Jeu de checklists par défaut.
// Chaque item : id stable, libellé, aide facultative, bloquant ou non,
// et condition d'affichage facultative (voir rules.js > applies).
//
// Conditions reconnues dans `when` :
//   minMassG / maxMassG : masse du drone en grammes
//   subcats             : sous-catégories effectives concernées (ex. ['A3'])
//   battery             : batterie montée ('standard' ou 'plus')
//   classLost           : true si la classe C0 est perdue (batterie Plus)
//   transport           : modes de déplacement concernés (['voiture', 'velo', 'pied'])
//   cold / wet          : froid (moins de 8 °C) ou pluie probable d'après la météo
//
// Ces contenus réglementaires doivent être revérifiés régulièrement
// (sources dans le document de conception).

export const LINKS = {
  geoportail: 'https://www.geoportail.gouv.fr/donnees/restrictions-uas-categorie-ouverte-et-aeromodelisme',
  alphatango: 'https://alphatango.aviation-civile.gouv.fr/',
  sia: 'https://www.sia.aviation-civile.gouv.fr/',
  fox: 'https://fox-alphatango.aviation-civile.gouv.fr/',
  ministere: 'https://www.ecologie.gouv.fr/politiques-publiques/exploitation-drones-categorie-ouverte',
};

export const PHASES = [
  { id: 'prep', label: 'Préparation', short: 'Préparation', when: 'Chez soi, la veille' },
  { id: 'site', label: 'Avant décollage', short: 'Sur site', when: 'Sur le terrain' },
  { id: 'flight', label: 'En vol', short: 'Vol', when: 'Pendant le vol' },
  { id: 'closing', label: 'Clôture de la sortie', short: 'Clôture', when: 'Au retour' },
];

export const TRANSPORTS = [
  { id: 'voiture', label: 'Voiture' },
  { id: 'velo', label: 'Vélo' },
  { id: 'pied', label: 'À pied' },
];

// Chaque phase est découpée en étapes (une page par étape).
// `panel` ajoute un bloc d'outils à l'étape (lieu, météo, matériel, mission…).
// Conditions supplémentaires : transport (['voiture', …]), cold (froid prévu), wet (pluie probable).
export const CHECKLISTS = {
  prep: [
    {
      id: 'place',
      title: 'Lieu',
      panel: 'place',
      items: [
        { id: 'prep.geoportail', label: 'Carte des restrictions Géoportail consultée', help: 'Zones interdites ou à hauteur limitée autour du lieu.', link: 'geoportail', blocking: true },
        { id: 'prep.zone', label: 'Hauteur max de la zone vérifiée', help: 'Relevée automatiquement sur la carte officielle (DGAC / IGN) : voir l’encadré « Zone réglementaire » ci-dessus.', blocking: true },
        { id: 'prep.agglo', label: 'Hors agglomération (espace public), ZICAD et parc national', help: 'Le vol dans l’espace public en agglomération est interdit en catégorie ouverte.', blocking: true },
        { id: 'prep.sia', label: 'Pas de restriction temporaire (SIA) ce jour-là', help: 'Manifestations, déplacements officiels, feux…', link: 'sia' },
        { id: 'prep.aerodrome', label: 'Distance aux aérodromes et hélistations vérifiée' },
        { id: 'prep.relief', label: 'Relief étudié et limite de hauteur adaptée', help: 'Les 120 m se comptent depuis le sol sous le drone.' },
        { id: 'prep.owner', label: 'Accord du propriétaire du terrain', help: 'Si terrain privé.' },
      ],
    },
    {
      id: 'weather',
      title: 'Météo',
      panel: 'weather',
      items: [
        { id: 'prep.wind', label: 'Vent et rafales compatibles avec le drone', help: 'Mini 5 Pro : résistance au vent de 10,7 m/s, soit environ 38 km/h.', blocking: true },
        { id: 'prep.rain', label: 'Pas de pluie ni de brouillard prévus' },
        { id: 'prep.cold', label: 'Température notée (autonomie réduite par froid)' },
        { id: 'prep.night', label: 'Retour au sol avant le coucher du soleil prévu', help: 'Vol de nuit interdit sans dérogation (à demander 30 jours avant).', blocking: true },
      ],
    },
    {
      id: 'admin',
      title: 'Papiers',
      items: [
        { id: 'prep.operator', label: 'Numéro d’exploitant AlphaTango apposé sur le drone', link: 'alphatango', blocking: true },
        { id: 'prep.insurance', label: 'Assurance responsabilité civile valide', blocking: true },
        { id: 'prep.docs-phone', label: 'Attestation et relevé exploitant accessibles sur le téléphone', help: 'Dans Dropbox, disponibles hors ligne.' },
        { id: 'prep.registration', label: 'Drone enregistré sur AlphaTango (800 g et plus)', when: { minMassG: 800 }, blocking: true },
        { id: 'prep.remoteid', label: 'Signalement électronique configuré (800 g et plus)', when: { minMassG: 800 }, blocking: true },
        { id: 'prep.training-plus', label: 'Formation en ligne A1/A3 obtenue (batterie Plus prévue)', help: 'Avec la batterie Plus, le Mini 5 Pro perd sa classe C0.', link: 'fox', when: { battery: 'plus' }, blocking: true },
      ],
    },
    {
      id: 'gear',
      title: 'Matériel',
      panel: 'gear',
      items: [
        { id: 'gear.drone', label: 'Drone dans sa housse, protection de nacelle en place' },
        { id: 'gear.rc', label: 'Radiocommande' },
        { id: 'prep.batteries', label: 'Batteries chargées', blocking: true },
        { id: 'prep.sd', label: 'Cartes SD vides et formatées', blocking: true },
        { id: 'gear.sd-spare', label: 'Carte SD de rechange' },
        { id: 'prep.rc', label: 'Radiocommande et téléphone chargés' },
        { id: 'gear.cable-rc', label: 'Câble radiocommande ↔ téléphone' },
        { id: 'prep.props', label: 'Hélices de rechange et tournevis' },
        { id: 'prep.nd', label: 'Filtres ND et chiffon optique' },
        { id: 'prep.firmware', label: 'Firmware drone et radiocommande à jour' },
        { id: 'gear.charger', label: 'Chargeur, hub de charge et câbles USB-C', when: { transport: ['voiture'] } },
        { id: 'gear.12v', label: 'Prise allume-cigare ou convertisseur 12 V', when: { transport: ['voiture'] } },
        { id: 'gear.ssd', label: 'Disque externe et câble pour copier les rushes', when: { transport: ['voiture'] } },
        { id: 'gear.laptop', label: 'Ordinateur portable', when: { transport: ['voiture'] } },
        { id: 'gear.pad', label: 'Tapis de décollage', when: { transport: ['voiture', 'pied'] } },
        { id: 'gear.powerbank', label: 'Batterie externe et câble de charge', when: { transport: ['velo', 'pied'] } },
        { id: 'gear.bag', label: 'Sac à dos ou sacoche étanche', when: { transport: ['velo', 'pied'] } },
        { id: 'gear.shock', label: 'Housse antichoc rigide (vibrations)', when: { transport: ['velo'] } },
        { id: 'gear.water', label: 'Eau et coupe-vent', when: { transport: ['pied', 'velo'] } },
        { id: 'gear.sunshade', label: 'Pare-soleil pour l’écran' },
        { id: 'gear.cold', label: 'Batteries au chaud (poche intérieure) et gants', help: 'Froid prévu : autonomie réduite.', when: { cold: true } },
        { id: 'gear.rain', label: 'Housse de pluie pour le sac', help: 'Pluie probable.', when: { wet: true } },
      ],
    },
    {
      id: 'mission',
      title: 'Mission',
      panel: 'mission',
      items: [],
    },
  ],

  site: [
    {
      id: 'battery',
      title: 'Batterie',
      panel: 'battery',
      items: [],
    },
    {
      id: 'environment',
      title: 'Environnement',
      panel: 'now',
      items: [
        { id: 'site.crowd', label: 'Aucun rassemblement de personnes', blocking: true },
        { id: 'site.informed', label: 'Personnes présentes informées de la caméra' },
        { id: 'site.obstacles', label: 'Obstacles et lignes électriques repérés' },
        { id: 'site.zones', label: 'Zones de décollage, d’atterrissage et de repli choisies' },
        { id: 'site.a3-people', label: 'Aucune personne non impliquée survolée', help: 'Conditions A3 : batterie Plus montée.', when: { classLost: true }, blocking: true },
        { id: 'site.a3-150m', label: 'À plus de 150 m des zones résidentielles, commerciales, industrielles ou récréatives', help: 'Conditions A3 : batterie Plus montée.', when: { classLost: true }, blocking: true },
      ],
    },
    {
      id: 'drone',
      title: 'Drone et réglages',
      items: [
        { id: 'site.inspect', label: 'Hélices, bras, protection de nacelle retirée', blocking: true },
        { id: 'site.battery-lock', label: 'Batterie bien verrouillée' },
        { id: 'site.sensors', label: 'Capteurs et objectif propres' },
        { id: 'site.gps', label: 'GPS verrouillé, point de départ enregistré', blocking: true },
        { id: 'site.rth', label: 'Retour auto réglé au-dessus des obstacles, perte de signal = retour', blocking: true },
        { id: 'site.height', label: 'Limite de hauteur réglée dans DJI Fly (valeur conseillée en préparation)', help: '120 m au plus, moins selon la zone et le relief.', blocking: true },
        { id: 'site.remoteid', label: 'Signalement électronique actif', when: { minMassG: 800 }, blocking: true },
      ],
    },
    {
      id: 'camera',
      title: 'Caméra',
      items: [
        { id: 'site.camera', label: 'Résolution, cadence, obturation et profil couleur', help: 'Réglages prévus en préparation.' },
        { id: 'site.nd', label: 'Filtre ND adapté à la lumière' },
        { id: 'site.space', label: 'Espace libre sur la carte SD' },
      ],
    },
  ],

  closing: [
    {
      id: 'after',
      title: 'Après le vol',
      items: [
        { id: 'close.rushes', label: 'Rushes copiés sur deux supports', help: 'Avant de formater les cartes.', blocking: true },
        { id: 'close.inspect', label: 'Drone inspecté, aucun dégât' },
        { id: 'close.storage', label: 'Batteries ramenées vers 60 % pour le stockage' },
        { id: 'close.gear-back', label: 'Tout le matériel est rangé (rien oublié sur place)' },
        { id: 'close.incident', label: 'Incident grave signalé aux autorités', help: 'Seulement si un incident grave a eu lieu.' },
        { id: 'close.image', label: 'Droit à l’image vérifié avant publication' },
      ],
    },
    {
      id: 'summary',
      title: 'Bilan',
      panel: 'summary',
      items: [],
    },
  ],
};

// Événements rapides pendant le vol.
export const EVENT_TYPES = [
  { id: 'wind', label: 'Vent fort', icon: 'wind', alert: true },
  { id: 'person', label: 'Personne', icon: 'person', alert: true },
  { id: 'signal', label: 'Signal faible', icon: 'signal', alert: true },
  { id: 'rth', label: 'Retour auto', icon: 'arrowUp', alert: true },
  { id: 'shot', label: 'Plan tourné', icon: 'camera' },
  { id: 'note', label: 'Note', icon: 'pen' },
];

export const FLIGHT_REMINDERS = ['120 m maximum', 'Garder la vue directe'];
