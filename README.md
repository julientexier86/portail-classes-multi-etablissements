# Portail Classes Multi Etablissements — dépôt archivé

> **Ce dépôt n'est plus maintenu.** Le mode multi-établissements fait désormais partie de [confection-des-classes-gencay](https://github.com/julientexier86/confection-des-classes-gencay) : définir `MULTI_ETABLISSEMENTS=1` sur le serveur.
>
> Ce dépôt garde des défauts de sécurité corrigés seulement dans l'outil fusionné :
> - codes d'accès par défaut, et création de session à la connexion ;
> - code du serveur publié en ligne ;
> - bouton « Tout effacer » en panne.
>
> Ne déployez plus cette version. Une installation existante doit être remplacée par l'outil fusionné. Les fichiers de `sessions/` restent lisibles, avec la même `SESSION_ENCRYPTION_KEY`.

---


![Node.js](https://img.shields.io/badge/Node.js-serveur-339933?logo=node.js&logoColor=white) ![Express](https://img.shields.io/badge/Express-backend-000000?logo=express&logoColor=white) ![Type](https://img.shields.io/badge/Type-portail%20collaboratif-7c3aed) ![Multi-établissements](https://img.shields.io/badge/Mode-multi--établissements-2563eb)

Application web collaborative pour confectionner les classes d'un ou plusieurs etablissements scolaires.

Le portail permet a un Guru de superviser la repartition pendant que plusieurs enseignants travaillent en meme temps, chacun sur son niveau. La synchronisation utilise une API HTTP classique, sans WebSocket, afin de rester compatible avec un hebergement mutualise de type o2switch/cPanel.

## Ce que fait l'application

- Importer une liste d'eleves depuis Excel.
- Importer ou saisir la structure des classes.
- Composer les classes par niveau.
- Equilibrer les effectifs, filles/garcons, accompagnements, options, comportements et profils pedagogiques.
- Gerer des contraintes relationnelles entre eleves.
- Signaler des eleves sensibles ou prioritaires.
- Travailler a plusieurs sur une meme session.
- Verrouiller un niveau pendant qu'un enseignant travaille.
- Sauvegarder automatiquement sur serveur.
- Garder des versions serveur et locales.
- Superviser, commenter, valider ou rouvrir un niveau.
- Exporter les resultats en Excel.
- Effacer completement les traces d'une session avec le bouton Guru `Tout effacer`.

## Organisation generale

Une meme installation du portail peut servir a plusieurs etablissements.

Chaque etablissement doit utiliser un `code de session` distinct, par exemple :

- `college-centre-2026`
- `college-jean-moulin-2026`
- `lycee-nord-2026`

Les donnees sont separees par code de session :

- eleves ;
- repartitions ;
- sauvegardes ;
- versions serveur ;
- commentaires ;
- verrous ;
- journaux lies a la session.

Le depot GitHub ne contient aucune donnee eleve. Les donnees apparaissent seulement sur le serveur ou l'application est installee.

## Roles disponibles

### Guru

Le Guru pilote la session.

Il peut :

- configurer l'etablissement ;
- changer les codes d'acces ;
- importer les fichiers ;
- voir tous les niveaux ;
- valider ou rouvrir un niveau ;
- deconnecter les autres utilisateurs ;
- exporter une sauvegarde serveur ;
- exporter le fichier final direction ;
- consulter le journal d'activite ;
- purger la session avec `Tout effacer`.

### Enseignant responsable d'un niveau

Un enseignant connecte avec le code de son niveau peut travailler sur ce niveau.

Exemples :

- `6e`
- `5e`
- `4e`
- `3e`

Il peut modifier son niveau, lancer la repartition, commenter, sauvegarder et transmettre au Guru.

### Lecteur

Le profil Lecteur peut consulter sans modifier.

Il sert par exemple a donner un acces a une direction, a un collegue observateur ou a une personne qui doit verifier sans risquer de modifier les donnees.

## Codes par defaut

Les codes initiaux sont :

| Role | Code par defaut |
| --- | --- |
| Guru | `guru` |
| Lecteur | `lecteur` |
| 6e | `sixieme` |
| 5e | `cinquieme` |
| 4e | `quatrieme` |
| 3e | `troisieme` |

Important : ces codes doivent etre changes immediatement par le Guru dans l'onglet `Versions`.

Les nouveaux codes doivent respecter ces regles :

- au moins 8 caracteres ;
- au moins une lettre ;
- au moins un chiffre ;
- ne pas reprendre un code par defaut.

## Mode d'emploi

### 1. Ouvrir le portail

Ouvrir l'adresse de l'application dans le navigateur.

En local, par exemple :

```text
http://localhost:3000
```

Sur un hebergement en ligne, utiliser l'adresse fournie par l'hebergeur ou le sous-domaine configure.

### 2. Se connecter

Renseigner :

- votre nom ;
- le code de session de l'etablissement ;
- le code d'acces correspondant au role.

Exemple :

- nom : `Mme Martin`
- session : `college-centre-2026`
- code : le code Guru ou le code du niveau

### 3. Configurer l'etablissement

Le Guru doit aller dans `Versions`, puis `Configuration de l'etablissement`.

Il peut renseigner :

- le nom de l'etablissement ;
- la ville ;
- l'academie ;
- l'annee scolaire ;
- les niveaux actifs ;
- les options usuelles.

Ces reglages personnalisent :

- l'interface ;
- les modeles Excel vierges ;
- les exports ;
- les options reconnues dans les fichiers.

### 4. Changer les codes d'acces

Toujours depuis `Versions`, le Guru doit changer les codes par defaut.

Ne pas diffuser la session aux enseignants tant que les codes par defaut sont actifs.

### 5. Importer les fichiers

Aller dans `Repartition`, puis `Importer les fichiers`.

Deux imports sont possibles :

- liste des eleves ;
- structure de l'etablissement.

La structure est facultative : elle peut aussi etre saisie manuellement.

### 6. Telecharger un modele vierge

Dans la zone d'import, utiliser les boutons de modele.

Le modele eleves contient notamment :

| Colonne | Contenu |
| --- | --- |
| A | Nom |
| B | Prenom |
| C | Nom Prenom |
| D | Ne(e) le |
| E | Sexe |
| F | Classe |
| G | Projet d'accompagnement |
| H | LV2 |
| I | Options |
| J | Chorale |
| K | CHAM |
| L | Latin |
| M | Comportement |
| N | Profil pedagogique |
| O | Sensible |

Les colonnes `Comportement`, `Profil pedagogique` et `Sensible` sont facultatives, mais elles permettent d'eviter une ressaisie dans l'application.

### 7. Importer une liste eleves incomplete

L'application accepte un fichier partiellement renseigne.

Les colonnes les plus importantes sont :

- nom ;
- prenom ;
- sexe ;
- classe d'origine.

Si certaines donnees manquent, l'application affiche un rapport d'import pour signaler les points a verifier.

### 8. Gerer les options propres a un etablissement

Le portail reconnait des options courantes :

- Allemand ;
- Espagnol ;
- Latin ;
- Grec ;
- CHAM ;
- Chorale ;
- Section sportive ;
- Bilangue ;
- Theatre ;
- Euro anglais ;
- LCE ;
- Classe orchestre.

Le Guru peut ajouter des options usuelles dans la configuration de l'etablissement.

Un enseignant peut aussi ajouter une option propre au niveau dans `Contraintes fortes`.

### 9. Saisir ou verifier les comportements

Aller dans l'onglet `Comportement`.

Pour chaque eleve, il est possible de renseigner :

- comportement ;
- profil pedagogique ;
- sensible ;
- note interne.

Les profils pedagogiques prevus sont :

- autonome ;
- fragile ;
- moteur ;
- besoin de cadre.

### 10. Ajouter des contraintes relationnelles

Dans la gestion des eleves d'un niveau, il est possible d'ajouter :

- eleves a separer ;
- eleves a regrouper.

Ces contraintes influencent le score de qualite de la repartition.

### 11. Parametrer l'affectation

Dans `Parametrer l'affectation`, l'utilisateur peut definir :

- le nombre de classes ;
- les noms des classes ;
- les options proposees par classe ;
- les contraintes fortes ;
- les capacites maximales ;
- les eleves ou classes geles ;
- les poids d'equilibrage.

### 12. Generer une repartition

Cliquer sur le bouton de generation.

L'application produit une repartition par classe, avec des indicateurs :

- effectif ;
- filles/garcons ;
- accompagnements ;
- comportement ;
- options ;
- profils signales ;
- score de qualite.

### 13. Corriger et simuler

Apres generation, il est possible de :

- deplacer manuellement des eleves ;
- relancer une generation ;
- utiliser le mode simulation ;
- geler certaines affectations ;
- consulter les suggestions de correction.

### 14. Transmettre au Guru

Quand le niveau est pret, l'enseignant peut le transmettre au Guru.

Une checklist aide a verifier les points importants avant transmission.

### 15. Valider ou rouvrir un niveau

Dans `Supervision`, le Guru peut :

- voir l'etat de chaque niveau ;
- lire les alertes ;
- ajouter une note privee ;
- valider un niveau ;
- rouvrir un niveau si une correction est necessaire.

### 16. Exporter

Exports disponibles :

- export Excel d'un ou plusieurs niveaux ;
- export final direction ;
- export serveur complet sans les mots de passe ;
- export du journal d'activite.

### 17. Sauvegarder

Le portail sauvegarde automatiquement sur serveur lorsque l'utilisateur est connecte.

Il existe aussi :

- des versions locales dans le navigateur ;
- des versions serveur nommees ;
- des sauvegardes automatiques cote serveur ;
- un export `.json` pour archive hors ligne.

### 18. Effacer les traces d'une session

Le Guru peut utiliser `Supervision > Tout effacer`.

Cette action demande :

1. une confirmation ;
2. le code de session ;
3. le mot `EFFACER`.

Elle supprime pour la session courante :

- le fichier serveur ;
- les sauvegardes automatiques ;
- les versions serveur ;
- les verrous ;
- les connexions actives ;
- les commentaires ;
- les lignes de journal associees au code de session.

Elle ne supprime pas les autres etablissements, car chaque etablissement possede son propre code de session.

## Donnees et securite

Mesures integrees :

- pas de WebSocket ;
- cookies de session `HttpOnly` ;
- mots de passe hashes en PBKDF2 ;
- jeton CSRF pour les actions sensibles ;
- limitation des tentatives de connexion ;
- routes `sessions/` et `logs/` bloquees ;
- chiffrement disque possible avec `SESSION_ENCRYPTION_KEY` ;
- verrouillage de l'ecran apres inactivite ;
- bouton Guru de purge de session.

Points importants :

- utiliser HTTPS ;
- changer les codes par defaut ;
- definir une vraie cle `SESSION_ENCRYPTION_KEY` ;
- ne jamais publier `sessions/`, `logs/` ou `.env` ;
- exporter les donnees avant purge si une archive est necessaire.

## Installation locale

Prerequis :

- Node.js 18 ou plus ;
- npm.

Installation :

```bash
git clone https://github.com/julientexier86/portail-classes-multi-etablissements.git
cd portail-classes-multi-etablissements
npm install
```

Creer une cle de chiffrement :

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Lancer :

```bash
SESSION_ENCRYPTION_KEY=COLLER_LA_CLE_ICI PORT=3000 npm start
```

Ouvrir :

```text
http://localhost:3000
```

## Installation chez o2switch / O2 avec cPanel

Les noms exacts des menus peuvent varier selon l'interface cPanel, mais le principe reste le meme.

### 1. Creer ou choisir l'URL

Choisir l'adresse qui servira au portail.

Exemples :

- `classes.mondomaine.fr`
- `mondomaine.fr/classes`
- un sous-domaine fourni par l'hebergeur

Si possible, preferer un sous-domaine dedie.

### 2. Preparer les fichiers

Depuis GitHub, recuperer le projet :

```bash
git clone https://github.com/julientexier86/portail-classes-multi-etablissements.git
```

Ou telecharger le ZIP depuis GitHub, puis le deposer/decompresser sur l'hebergement.

Ne pas envoyer :

- `node_modules/` ;
- `sessions/` ;
- `logs/` ;
- `.env`.

### 3. Creer l'application Node.js dans cPanel

Dans cPanel, ouvrir l'outil Node.js, souvent nomme :

- `Setup Node.js App` ;
- `Node.js Selector` ;
- `Application Node.js`.

Creer une nouvelle application avec :

- version Node.js : 18 ou plus ;
- mode : production ;
- dossier de l'application : le dossier du projet ;
- fichier de demarrage : `server.js`.

### 4. Installer les dependances

Depuis l'interface Node.js cPanel, utiliser le bouton d'installation des dependances si disponible.

Sinon, ouvrir le terminal cPanel dans le dossier du projet :

```bash
npm install --omit=dev
```

### 5. Generer la cle de chiffrement

Dans le terminal cPanel :

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Copier la valeur obtenue.

Elle doit faire 64 caracteres hexadecimaux.

Exemple de forme attendue :

```text
4f1c...64_caracteres_au_total...9a2b
```

Ne pas mettre cette cle dans GitHub.

### 6. Declarer les variables d'environnement

Dans la configuration de l'application Node.js, ajouter :

```text
SESSION_ENCRYPTION_KEY=la_cle_generee
SESSION_TTL_HOURS=8
NODE_ENV=production
```

Selon l'hebergement, il peut aussi falloir :

```text
PORT=passenger
```

Si l'application ne demarre pas avec `PORT=passenger`, supprimer cette variable et laisser cPanel gerer le port.

### 7. Demarrer ou redemarrer l'application

Dans cPanel :

- cliquer sur `Run NPM Install` si besoin ;
- cliquer sur `Restart` ;
- ouvrir l'URL publique.

La page de connexion du portail doit s'afficher.

### 8. Premiere connexion

Se connecter avec :

- nom : votre nom ;
- code de session : un code choisi pour l'etablissement ;
- code d'acces : `guru`.

Exemple :

```text
Session : college-centre-2026
Code : guru
```

Puis faire immediatement :

1. aller dans `Versions` ;
2. configurer l'etablissement ;
3. changer tous les codes par defaut ;
4. transmettre aux enseignants uniquement leur code de niveau.

### 9. Activer HTTPS

Dans cPanel, verifier que le domaine ou sous-domaine utilise un certificat SSL.

L'application doit etre utilisee en `https://`, pas en `http://`, pour un usage reel.

### 10. Verifier que les dossiers sensibles ne sont pas publics

Le serveur bloque les routes `/sessions` et `/logs`.

Verifier tout de meme dans le navigateur :

```text
https://votre-domaine.fr/sessions
https://votre-domaine.fr/logs
```

Les deux adresses doivent renvoyer une erreur ou `Not found`.

### 11. Sauvegarder cote hebergeur

Le portail cree ses donnees dans :

```text
sessions/
logs/
```

Ces dossiers ne doivent pas etre publics, mais ils doivent etre inclus dans les sauvegardes hebergeur si vous voulez pouvoir restaurer une session.

### 12. Mise a jour depuis GitHub

Si le projet a ete installe via Git :

```bash
git pull
npm install --omit=dev
```

Puis redemarrer l'application Node.js dans cPanel.

Avant une mise a jour importante, faire un export serveur depuis le compte Guru.

## Depannage

### La page ne s'ouvre pas

Verifier :

- l'application Node.js est demarree ;
- le fichier de demarrage est bien `server.js` ;
- les dependances sont installees ;
- la version Node.js est au moins 18.

### Erreur sur `SESSION_ENCRYPTION_KEY`

La cle doit contenir exactement 64 caracteres hexadecimaux.

Regenerer avec :

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### Les enseignants ne voient pas les memes donnees

Verifier qu'ils utilisent exactement le meme code de session.

Exemple :

- `college-centre-2026` et `college-centre-2025` sont deux sessions differentes ;
- `college centre 2026` sera normalise differemment ;
- mieux vaut n'utiliser que lettres, chiffres, tirets et underscores.

### Un enseignant ne peut pas modifier

Verifier :

- qu'il n'est pas connecte avec le profil Lecteur ;
- que son niveau n'a pas ete valide par le Guru ;
- qu'un autre utilisateur n'a pas verrouille le niveau ;
- que le Guru n'a pas besoin de rouvrir le niveau.

### L'import Excel ne reconnait pas tout

Verifier :

- les noms de feuilles ;
- les colonnes principales ;
- les valeurs de sexe ;
- les options propres a l'etablissement ;
- le rapport d'import affiche apres chargement.

### Il faut repartir de zero

Le Guru peut utiliser `Supervision > Tout effacer`.

Attention : faire un export serveur avant si les donnees doivent etre archivees.

## Structure du projet

```text
.
├── Outil_confection_classes copie.html
├── server.js
├── package.json
├── package-lock.json
├── README.md
├── README_Codex.md
├── .env.example
└── .gitignore
```

Au demarrage, le serveur cree si besoin :

```text
sessions/
sessions/backups/
logs/
```

Ces dossiers sont ignores par Git.

## Licence et responsabilite

Ce portail est un outil d'aide a la repartition. Les resultats doivent toujours etre relus et valides par l'etablissement.

Pour un usage reel avec des donnees eleves, l'etablissement reste responsable de son hebergement, de ses acces, de ses sauvegardes et de sa conformite avec les regles applicables aux donnees personnelles.
