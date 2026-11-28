# 0xTRAIL — version web (privée)

> developed by **0x3** · t.me/data0x3

Outil d'enquête on-chain qui tourne **entièrement dans le navigateur**. Il n'a pas de serveur : il lit directement les explorateurs publics (Blockscout, mempool.space, TronGrid).
Le site publié est **chiffré** : `docs/index.html` contient une page de connexion et l'application chiffrée en AES-256-GCM, avec une clé dérivée du mot de passe (PBKDF2-SHA256, 310 000 itérations). Sans le mot de passe, on ne voit que des données illisibles.

## Structure
```
src/        code source lisible (app.html, app.css, app.js, engine.js, logo)
tools/      build.mjs : assemble + chiffre → docs/index.html
docs/       site publié (seul dossier à mettre en ligne)
tests/      tests hors-ligne du moteur (node tests/engine.test.js)
```

## Modifier puis republier
```
node tests/engine.test.js
node tools/build.mjs "TON_MOT_DE_PASSE"
git add -A && git commit -m "maj" && git push
```
Pour changer le mot de passe, relance le build avec le nouveau : l'ancien ne marchera plus.
Le mot de passe n'est **jamais** écrit dans le dépôt.

## Mise en ligne
Le dépôt est privé. Deux options :

**A. GitHub Pages** (nécessite GitHub Pro pour un dépôt privé)
Settings → Pages → Source : *Deploy from a branch* → `main` / `/docs` → Save.

**B. Netlify ou Vercel (gratuit, accepte les dépôts privés)**
- Netlify : *Add new site → Import from GitHub* → choisir `0xtrail` → publish directory `docs` (déjà dans `netlify.toml`) → Deploy.
- Vercel : *Add New → Project* → importer `0xtrail` → Output Directory `docs` (déjà dans `vercel.json`) → Deploy.

## Fonctions
- **Accueil** : recherche rapide, accès direct aux trois actions principales, historique.
- **Enquête** : la *Synthèse* regroupe un résumé en texte, le score de risque expliqué, les alertes, les faits clés (premier financement, dépôts et retraits sur exchanges, plus grosses entrées et sorties, actifs, rythme) et les prochaines étapes suggérées. Les onglets suivants donnent les transferts, les contreparties, l'activité (heures et fuseau probable) et les tokens.
- **Graphe** : interactif, à la souris ou au doigt (pincer pour zoomer), avec notes, export PNG et rapport imprimable en PDF.
- **Traçage** : automatique et chronologique jusqu'aux exchanges, mixers et bridges.
- **Dossiers, Surveillance, Labels**, plus la **sauvegarde** complète en JSON dans Paramètres.
- **Guide** : la méthode d'enquête expliquée pas à pas, avec un glossaire.
- Responsive : sur téléphone, une barre d'onglets apparaît en bas.

Les données (dossiers, labels, surveillance) sont stockées dans le navigateur de chaque appareil. Utilise *Exporter tout* pour les sauvegarder ou les transférer.

## Usage
Pour comprendre et documenter des flux publics. L'outil ne relie pas d'adresse à une identité réelle. Publier des informations personnelles sur quelqu'un peut être illégal (art. 223-1-1 du code pénal).
