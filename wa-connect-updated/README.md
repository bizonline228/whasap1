# WA Connect — version de test avec WhatsApp personnel

Cette version ajoute une connexion expérimentale à un compte WhatsApp personnel au moyen de Baileys, une bibliothèque communautaire non officielle qui utilise le protocole WhatsApp Web.

## Avertissement important

- Baileys n'est ni développé ni approuvé par WhatsApp/Meta. Son utilisation peut entraîner une déconnexion ou une restriction du compte. Le fonctionnement n'est jamais garanti.
- Utilise uniquement le deuxième numéro réservé aux essais, pas ton compte principal.
- Ne partage jamais le QR code, le dossier `whatsapp-auth`, ni son contenu. Ce dossier contient les identifiants permettant de réutiliser la session.
- Cette version est mono-utilisateur. Elle n'est pas prête pour être ouverte au public ni pour gérer plusieurs comptes.
- L'historique complet des conversations n'est pas garanti. La synchronisation dépend de ce que WhatsApp transmet à l'appareil lié.
- Les messages multimédias, appels, statuts et certaines fonctionnalités de groupe ne sont pas intégrés dans cette première version. Les messages texte sont pris en charge.
- Le QR code doit être scanné depuis le compte WhatsApp du deuxième numéro : WhatsApp > Appareils connectés > Connecter un appareil.

## Architecture

- Interface PWA : `public/`
- API Node.js / Express : `server.js`
- Base SQLite : `DATA_DIR/wa-connect.sqlite`
- Session WhatsApp : `DATA_DIR/whatsapp-auth/`
- Connexion WhatsApp : `@whiskeysockets/baileys` v7
- QR code : `qrcode`

La version 7 de Baileys est ESM-only. Le projet est donc passé en modules ES (`"type": "module"`) et utilise Node.js 22.

## Installation locale

1. Installer Node.js 22.
2. Copier `.env.example` vers `.env`.
3. Définir un mot de passe long dans `APP_PASSWORD`.
4. Exécuter `npm install`.
5. Exécuter `npm start`.
6. Ouvrir `http://localhost:3000`.
7. Se connecter avec `APP_PASSWORD`.
8. Cliquer sur **Connecter WhatsApp**.
9. Avec le téléphone qui utilise le deuxième numéro, ouvrir WhatsApp > Appareils connectés > Connecter un appareil et scanner le QR affiché dans WA Connect.

Les fichiers de session sont écrits dans `DATA_DIR/whatsapp-auth/`. Ne supprime pas ce dossier tant que tu souhaites conserver l'association.

## Déploiement Render

**Ne scanne pas le QR code sur Render Free.** Le disque local d'un service Free n'est pas persistant : la session WhatsApp pourrait être perdue au redémarrage ou au redéploiement.

Pour une session durable :
1. Utiliser un service Render payant compatible avec un disque persistant.
2. Attacher un disque au service, monté sur `/var/data`.
3. Définir `DATA_DIR=/var/data`.
4. Définir `APP_PASSWORD` avec un secret fort dans les variables d'environnement Render.
5. Déployer avec Node.js 22.
6. Vérifier `/api/health`, puis se connecter à l'interface et scanner le QR avec le deuxième compte.

Le fichier `render.yaml` fournit un exemple Starter avec un disque de 1 Go. Les tarifs Render et les conditions d'éligibilité des disques peuvent changer ; vérifie le coût affiché dans ton tableau de bord avant de valider.

## API ajoutée

Toutes les routes ci-dessous, sauf `/api/health`, exigent le jeton de connexion de l'application.

- `POST /api/whatsapp/connect` : démarre la connexion et prépare le QR code.
- `GET /api/status` : renvoie l'état et le QR code temporaire.
- `POST /api/whatsapp/disconnect` : déconnecte le compte et efface la session locale enregistrée sur le serveur.
- `GET /api/conversations` : liste les conversations enregistrées.
- `GET /api/messages/:id` : lit les messages d'une conversation.
- `POST /api/messages/:id` : envoie un message texte via WhatsApp lorsque le compte est connecté.
- `POST /api/demo` : ajoute un message de démonstration local, sans WhatsApp.

## Limites de sécurité à traiter avant une utilisation réelle

Cette version reste une base de test mono-utilisateur. Avant toute utilisation sensible, il faut notamment ajouter une limitation persistante des tentatives de connexion, des sessions sécurisées et expirantes, une protection CSRF adaptée, une sauvegarde chiffrée et testée, une politique de conservation des messages et une protection renforcée des identifiants WhatsApp au repos. Ne publie pas cette application comme un service multi-utilisateur.
