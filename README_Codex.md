# Portail Classes Multi Etablissements

Cette version transforme l'outil en portail HTTP multi-etablissements. Plusieurs etablissements peuvent utiliser le meme hebergement en meme temps, a condition d'utiliser des codes de session distincts.

La synchronisation ne depend pas de WebSocket : elle utilise une API HTTP classique avec rafraichissement regulier, plus adaptee a un hebergement mutualise type o2switch/cPanel.

## Lancement local

```bash
SESSION_ENCRYPTION_KEY=$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))") PORT=3000 npm start
```

Puis ouvrir `http://localhost:3000`.

Chaque etablissement doit utiliser son propre code de session, par exemple `college-centre-2026` ou `lycee-nord-2026`. Les donnees, sauvegardes, verrous, commentaires et historiques sont separes par code de session.

## Deploiement o2switch

- Installer les dependances avec `npm install --omit=dev`.
- Definir une variable d'environnement `SESSION_ENCRYPTION_KEY` de 64 caracteres hexadecimaux.
- Optionnel : definir `SESSION_TTL_HOURS` pour choisir la duree maximale d'une session serveur connectee. Par defaut : `8`.
- Si l'application Node o2switch/Passenger attend le mot-cle `passenger`, definir `PORT=passenger`.
- Utiliser HTTPS.

## Comptes

Les codes par defaut restent compatibles avec l'ancienne version :

- Guru : `guru`
- Lecteur : `lecteur`
- 6e : `sixieme`
- 5e : `cinquieme`
- 4e : `quatrieme`
- 3e : `troisieme`

Ils doivent etre changes tout de suite depuis l'onglet `Versions`, section Guru. Les nouveaux codes sont stockes sous forme de hash PBKDF2.

Les nouveaux codes doivent contenir au moins 8 caracteres, avec au moins une lettre et un chiffre, et ne peuvent pas reprendre les codes par defaut.

## Configuration etablissement

Le Guru peut parametrer dans l'onglet `Versions` :

- le nom de l'etablissement ;
- la ville et l'academie ;
- l'annee scolaire ;
- les niveaux actifs ;
- les options usuelles de l'etablissement.

Ces informations personnalisent l'interface, les modeles Excel vierges et les noms de fichiers exportes.

## Sauvegardes

- Chaque niveau possede une revision serveur.
- Un enregistrement refuse d'ecraser une revision plus recente.
- Les 50 derniers etats par niveau sont conserves dans l'historique.
- Une sauvegarde temporelle est creee dans `sessions/backups` environ toutes les 10 minutes.
- Un indicateur visible signale l'etat de sauvegarde : en cours, sauvegarde ou erreur.
- L'onglet `Accueil` resume le role, le niveau, le statut et la derniere sauvegarde.
- L'onglet `Versions` permet d'enregistrer une sauvegarde nommee sur le serveur, visible depuis un autre poste connecte a la meme session.
- Le serveur cree aussi des sauvegardes automatiques horodatees, au maximum toutes les 5 minutes par niveau actif.
- Le Guru peut restaurer une sauvegarde serveur nommee en un clic. L'etat remplace est conserve dans l'historique du niveau.
- Le Guru dispose d'un onglet `Supervision` pour suivre les niveaux, valider un niveau termine ou le rouvrir.
- Le tableau de bord Guru affiche un signal par niveau : feu vert, alerte ou risque.
- Le Guru peut saisir des notes privees par niveau, visibles uniquement depuis son profil.
- Un niveau marque comme termine passe en lecture seule pour l'enseignant responsable jusqu'a reouverture par le Guru.
- Une checklist s'affiche avant de transmettre un niveau au Guru.
- Le profil Lecteur peut consulter tous les niveaux sans pouvoir modifier, commenter, sauvegarder ni administrer.
- Le Guru peut consulter et exporter dans `Supervision` le journal d'activite de la session pour la journee en cours.
- Le Guru peut exporter une sauvegarde serveur complete sans les mots de passe.
- Le Guru peut generer un export final direction en Excel avec synthese, revue et feuilles par niveau.
- Le Guru peut deconnecter les autres utilisateurs et liberer leurs verrous.
- Le Guru peut utiliser `Tout effacer` pour purger la session de son etablissement : fichier serveur, sauvegardes automatiques, connexions actives et lignes de journal associees au code de session.
- Guru et responsable du niveau peuvent echanger des commentaires rattaches au niveau.
- Le mode revue Guru signale automatiquement les points a verifier avant validation : absence de repartition, eleves non affectes, effectifs desequilibres, parite, comportements concentres et options concentrees.
- Une confirmation specifique s'affiche avant validation Guru si des alertes restent presentes.
- Les cartes eleves disposent de trois densites d'affichage et d'une fiche detail au clic.
- La vue de resultats contient une visualisation rapide de l'equilibre par classe : parite et profils signales.
- L'onglet `Versions` permet de comparer deux versions locales : effectifs, deplacements, ajouts et suppressions.

## Import Excel enrichi

Le fichier eleves peut contenir des colonnes facultatives pour eviter la ressaisie dans l'onglet `Comportement` :

- `Comportement` : valeurs reconnues, par exemple `neutre`, `a surveiller`, `perturbateur`, `0`, `1`, `2`, `jaune`, `orange`, `rouge`.
- `Profil pedagogique` : `autonome`, `fragile`, `moteur`, `besoin de cadre`.
- `Sensible` ou `Prioritaire` : `oui`, `x`, `1`, `vrai`.
- `Note interne` : texte court conserve dans la fiche eleve.

Les accents et variantes simples de noms de colonnes sont acceptes.

Apres import, un rapport de controle signale les feuilles ignorees, les eleves sans sexe ou sans classe d'origine, les options reconnues et les options non reconnues.

## Options personnalisées

L'application reconnait maintenant aussi des options frequentes comme `Section sportive`, `Bilangue`, `Theatre`, `Euro anglais`, `LCE` et `Classe orchestre`.

Dans `Repartition > Parametrer l'affectation > Contraintes fortes`, il est aussi possible d'ajouter une option propre a l'etablissement. Elle devient alors disponible pour les contraintes fortes et pour la definition manuelle des classes du niveau.

## Confidentialite

- Les donnees eleves restent sur le serveur qui heberge l'application.
- Les cookies de session sont `HttpOnly`.
- Les mots de passe ne sont plus conserves dans `localStorage`.
- Le chiffrement disque necessite `SESSION_ENCRYPTION_KEY`.
- Les routes publiques vers `sessions` et `logs` sont bloquees par le serveur Express.
- Les tentatives de connexion ratees sont limitees par adresse IP et code de session.
- Les actions sensibles utilisent un jeton CSRF en plus du cookie de session.
- Le serveur ajoute des en-tetes HTTP de securite de base (`nosniff`, `same-origin`, restrictions permissions).
- L'ecran se verrouille apres 30 minutes d'inactivite en mode connecte et masque les donnees eleves.
