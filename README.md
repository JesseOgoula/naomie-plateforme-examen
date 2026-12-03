# Plateforme d'Examen — Projet NAOMIE

Plateforme web d'évaluation progressive conçue selon la charte graphique des guides pédagogiques du **Projet NAOMIE** (bleu nuit `#0B2545`, typographie sobre Georgia / Segoe UI).

## Fonctionnement pédagogique
- **Organisation par thématiques** :
  1. *Comprendre le Web et son fonctionnement*
  2. *L'ordinateur de A à Z*
  3. *Diplôme, Certification & Cybersécurité*
  4. *Réseaux, Télécoms & Lexique Informatique* (issu de `ressources/glossaire_fr.pdf` et `ressources/lexique-informatique.pdf`)
- **3 niveaux progressifs avec déblocage séquentiel strict** :
  - **Débutant** : débloqué par défaut (seuil de validation : **70 %**)
  - **Intermédiaire** : débloqué uniquement après validation du niveau Débutant de la même thématique (seuil : **75 %**)
  - **Avancé** : débloqué uniquement après validation du niveau Intermédiaire de la même thématique (seuil : **80 %**)
- **Correction détaillée** : chaque soumission affiche le score, le statut de déblocage et l'explication pédagogique de chaque question.
- **Portabilité** : sauvegarde locale automatique (`localStorage`) + export/import JSON.

## Ajouter une nouvelle thématique dans le futur
1. Créer un fichier `data/topics/<id-thematique>.json` en suivant la structure des fichiers existants (`id`, `title`, `shortTitle`, `badge`, `description`, `sourceRef`, `levels.debutant`, `levels.intermediaire`, `levels.avance`).
2. Ajouter l'entrée correspondante dans `data/topics/index.json` :
   ```json
   {
     "id": "nouvelle-thematique",
     "file": "./data/topics/nouvelle-thematique.json",
     "order": 5
   }
   ```
3. Pousser sur GitHub : Vercel redéploie automatiquement la plateforme avec la nouvelle thématique.
