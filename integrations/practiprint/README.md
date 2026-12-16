# PractiPrint — Mes Courses Téo

Le site GitHub Pages est statique. PractiPrint 2.7 / iPrint 2.6 attend un lien HTTPS vers un fichier PNG (documentation : https://imarov.com/practiprint-support/index_ios.php). Ce relais ne requiert pas de PHP ni de Firebase Storage. Il utilise Cloudflare Workers et Workers KV dans leurs limites gratuites.

## Déploiement (propriétaire du compte)

1. Dans https://dash.cloudflare.com/ ouvrir Workers & Pages et créer un Worker sur le forfait Free, par exemple `mes-courses-teo-print`.
2. Remplacer son code par `worker.mjs` de ce dossier et déployer.
3. Créer un espace KV, puis ajouter un binding KV nommé exactement `PRINT_JOBS` au Worker. Ajouter une variable d'environnement `FIREBASE_WEB_API_KEY` contenant la clé Web publique déjà configurée dans `app/firebase.ts`. Ne pas ajouter de clé de compte de service.
4. Redéployer le Worker. Copier son URL HTTPS (origine seule, sans chemin) dans `public/practiprint-config.json` à la place de la chaîne vide. Commit sur main pour déclencher GitHub Pages.
5. Depuis Safari, ouvrir une inspection de test non confidentielle, choisir Imprimer avec PractiPrint, puis Ouvrir PractiPrint. Vérifier le ticket 58 mm. Les impressions Android/Bluefy, AirPrint et le partage restent disponibles.

## Confidentialité et limites

- La création exige une session Firebase valide du projet et l'origine du site Mes Courses Téo. Aucun token Firebase n'est placé dans l'URL PractiPrint. Le relais vérifie les sessions auprès de Google Identity Toolkit.
- Le fichier PNG est limité à 2 Mio et à la largeur 384/576 pixels. Chaque lien est aléatoire, non listable, utilisable par quiconque le possède pendant 10 minutes. Ne pas partager ce lien.
- Ne pas activer la journalisation des données de requête (URL complète, en-têtes, corps). Le relais n'écrit pas ces données dans des logs.
- KV expire les données après 600 secondes; la disponibilité peut varier temporairement selon le lieu d'accès. Le lien peut être recréé.
- Le bouton exige deux actions afin que l'ouverture du lien applicatif soit déclenchée par un véritable geste utilisateur dans Safari. Il ne confirme pas la sortie papier.
- Ne pas configurer une URL de relais appartenant à un tiers non fiable : l'image du rapport et un jeton de session sont envoyés à cette origine.
- Aucun changement de forfait Firebase ni de règles Firestore n'est nécessaire.
