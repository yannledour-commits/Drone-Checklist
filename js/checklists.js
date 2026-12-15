// Jeu de checklists par défaut.
// Chaque item : id stable, libellé, aide facultative, bloquant ou non,
// et condition d'affichage facultative (voir rules.js > applies).
//
// Conditions reconnues dans `when` :
//   minMassG / maxMassG : masse du drone en grammes
//   subcats             : sous-catégories effectives concernées (ex. ['A3'])
//   battery             : batterie montée ('standard' ou 'plus')
//   classLost           : true si la classe C0 est perdue (batterie Plus)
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
  { id: 'prep', label: 'Préparation', short: 'Préparation' },
  { id: 'site', label: 'Avant décollage', short: 'Sur site' },
  { id: 'flight', label: 'En vol', short: 'Vol' },
  { id: 'closing', label: 'Clôture de la sortie', short: 'Clôture' },
];

export const CHECKLISTS = {
  prep: [
    {
      id: 'legal',
      title: 'Lieu et légalité',
      items: [
        { id: 'prep.geoportail', label: 'Carte des restrictions Géoportail consultée', help: 'Zones interdites ou à hauteur limitée autour du lieu.', link: 'geoportail', blocking: true },
        { id: 'prep.agglo', label: 'Hors agglomération (espace public), ZICAD et parc national', help: 'Le vol dans l’espace public en agglomération est interdit en catégorie ouverte.', blocking: true },
        { id: 'prep.sia', label: 'Pas de restriction temporaire (SIA) ce jour-là', help: 'Manifestations, déplacements officiels, feux…', link: 'sia' },
        { id: 'prep.aerodrome', label: 'Distance aux aérodromes et hélistations vérifiée' },
        { id: 'prep.owner', label: 'Accord du propriétaire du terrain', help: 'Si terrain privé.' },
        { id: 'prep.night', label: 'Retour au sol avant le coucher du soleil prévu', help: 'Vol de nuit interdit sans dérogation (à demander 30 jours avant).', blocking: true },
      ],
    },
    {
      id: 'admin',
      title: 'Papiers et pilote',
      items: [
        { id: 'prep.operator', label: 'Numéro d’exploitant AlphaTango apposé sur le drone', link: 'alphatango', blocking: true },
        { id: 'prep.insurance', label: 'Assurance responsabilité civile valide', blocking: true },
        { id: 'prep.registration', label: 'Drone enregistré sur AlphaTango (800 g et plus)', when: { minMassG: 800 }, blocking: true },
        { id: 'prep.remoteid', label: 'Signalement électronique configuré (800 g et plus)', when: { minMassG: 800 }, blocking: true },
        { id: 'prep.training-plus', label: 'Formation en ligne A1/A3 obtenue (batterie Plus prévue)', help: 'Avec la batterie Plus, le Mini 5 Pro perd sa classe C0.', link: 'fox', when: { battery: 'plus' }, blocking: true },
      ],
    },
    {
      id: 'weather',
      title: 'Météo',
      weather: true,
      items: [
        { id: 'prep.wind', label: 'Vent et rafales compatibles avec le drone', help: 'Mini 5 Pro : résistance au vent de 10,7 m/s, soit environ 38 km/h.', blocking: true },
        { id: 'prep.rain', label: 'Pas de pluie ni de brouillard prévus' },
        { id: 'prep.cold', label: 'Température notée (autonomie réduite par froid)' },
      ],
    },
    {
      id: 'gear',
      title: 'Matériel',
      items: [
        { id: 'prep.batteries', label: 'Batteries chargées', blocking: true },
        { id: 'prep.sd', label: 'Cartes SD vides et formatées', blocking: true },
        { id: 'prep.rc', label: 'Radiocommande et téléphone chargés' },
        { id: 'prep.firmware', label: 'Firmware drone et radiocommande à jour' },
        { id: 'prep.props', label: 'Hélices de rechange et tournevis' },
        { id: 'prep.nd', label: 'Filtres ND et chiffon optique' },
      ],
    },
  ],

  site: [
    {
      id: 'environment',
      title: 'Environnement',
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
        { id: 'site.height', label: 'Limite de hauteur à 120 m', blocking: true },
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
        { id: 'close.incident', label: 'Incident grave signalé aux autorités', help: 'Seulement si un incident grave a eu lieu.' },
        { id: 'close.image', label: 'Droit à l’image vérifié avant publication' },
      ],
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
