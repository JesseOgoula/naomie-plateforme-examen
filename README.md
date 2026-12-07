# Plateforme d'Examen — Projet NAOMIE

Plateforme web d'évaluation progressive conçue selon la charte graphique des guides pédagogiques du **Projet NAOMIE** (bleu nuit `#0B2545`, typographie sobre Georgia / Segoe UI).

## Fonctionnement pédagogique
- **Organisation par thématiques** :
  1. *Comprendre le Web et son fonctionnement* (73 questions)
  2. *L'ordinateur de A à Z* (73 questions)
  3. *Diplôme, Certification & Cybersécurité* (73 questions)
  4. *Réseaux, Télécoms & Lexique Informatique* (73 questions — issu de `ressources/glossaire_fr.pdf` et `ressources/lexique-informatique.pdf`)
  5. *Les métiers de la tech et l'orientation en cybersécurité* (73 questions)
  6. *La veille technologique et cybersécurité* (73 questions)
- **3 niveaux progressifs avec déblocage séquentiel strict** (tirage aléatoire de **10 / 15 / 30 questions** selon le niveau parmi 15 / 22 / 36 en banque, reformulations aléatoires `promptVariants`, mélange aléatoire des options, formats QCU / QCM multi-réponses / Vrai-Faux) :
  - **Débutant** : débloqué par défaut (seuil de validation : **70 %**)
  - **Intermédiaire** : débloqué uniquement après validation du niveau Débutant de la même thématique (seuil : **75 %**)
  - **Avancé** : débloqué uniquement après validation du niveau Intermédiaire de la même thématique (seuil : **80 %**)
- **Examen blanc transversal (40 questions · 1 heure)** :
  - Débloqué uniquement lorsque l'apprenante a validé les niveaux **Débutant et Intermédiaire** de **toutes** les thématiques actives.
  - Répartit dynamiquement les 40 questions entre toutes les thématiques enregistrées dans `data/topics/index.json` (ex. 4 thèmes → 10 chacun ; 5 thèmes → 8 chacun ; 6 thèmes → 6 à 7 chacun).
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
