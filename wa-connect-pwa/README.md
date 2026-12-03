# WA Connect PWA

PWA de démonstration avec Express, SQLite et déploiement Render.

## Limite fonctionnelle importante

Cette version **ne se connecte pas à un compte WhatsApp personnel** et ne reçoit ni n'envoie de vrais messages WhatsApp. Les messages de démonstration sont stockés localement dans SQLite. WhatsApp ne fournit pas d'API publique permettant à une PWA tierce de lire les conversations d'un compte personnel. Les bibliothèques non officielles d'association WhatsApp Web peuvent enfreindre les conditions de WhatsApp et exposer le compte à une déconnexion ou suspension. Aucun contournement n'est inclus.

Pour une intégration réelle, il faudra utiliser la WhatsApp Business Platform officielle avec un compte professionnel et son webhook, ce qui implique un autre modèle de compte.

## Lancer en local

1. Installer Node.js 20 ou supérieur.
2. Copier `.env.example` vers `.env` et définir `APP_PASSWORD` avec un secret long.
3. `npm install`
4. `npm start`
5. Ouvrir `http://localhost:3000`

## Déployer sur Render

1. Pousser le projet dans un dépôt GitHub.
2. Dans Render, créer un Web Service depuis ce dépôt.
3. Choisir Node, Build `npm install`, Start `npm start`.
4. Ajouter un disque persistant monté sur `/var/data`.
5. Définir `DATA_DIR=/var/data`, `NODE_ENV=production` et `APP_PASSWORD` comme variable secrète.
6. Choisir un plan payant compatible avec les disques persistants. Le fichier `render.yaml` donne un exemple Starter + disque de 1 Go ; le coût du disque est en supplément.
7. Déployer puis ouvrir l'URL HTTPS.
8. Sur iPhone 5s avec iOS 12 : ouvrir l'URL dans Safari puis Partager > Sur l'écran d'accueil. Certaines fonctions PWA modernes ne sont pas disponibles sur iOS 12.

## Sécurité et production

- Remplacer le mécanisme de session en mémoire par des sessions persistantes sécurisées, expirantes et protégées contre les attaques CSRF avant toute exposition multi-utilisateur.
- Ajouter limitation de tentatives de connexion, journalisation minimale et sauvegardes SQLite.
- Ne jamais stocker de QR de session ou secrets WhatsApp dans les journaux.
- SQLite sur Render nécessite un disque persistant ; sans disque, les données peuvent disparaître au redéploiement.
- Cette version est un prototype mono-utilisateur, pas un service prêt pour des données sensibles ou une publication publique.
