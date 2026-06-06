# Portail Classes Multi Etablissements

Portail collaboratif HTTP pour la confection des classes, concu pour plusieurs etablissements heberges sur une meme application.

Chaque etablissement utilise son propre code de session. Les donnees, sauvegardes, verrous, commentaires et journaux sont separes par session.

## Lancement local

```bash
npm install
SESSION_ENCRYPTION_KEY=$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))") PORT=3000 npm start
```

Puis ouvrir `http://localhost:3000`.

## Deploiement

- definir `SESSION_ENCRYPTION_KEY` avec 64 caracteres hexadecimaux ;
- utiliser HTTPS ;
- changer immediatement les codes par defaut depuis le compte Guru ;
- ne jamais versionner `sessions/`, `logs/`, `.env` ou `node_modules/`.

Voir aussi `README_Codex.md` pour le detail fonctionnel.
