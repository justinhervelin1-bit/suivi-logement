# Suivi logement

Application web de suivi de recherche de logement en location (secteurs Rombas et Thionville).
Site statique, sans serveur : il s'héberge tel quel sur GitHub Pages.

## Ce que fait l'appli

- Une fiche par annonce : ville, loyer, surface, chambres, baignoire, extérieur, cuisine, score sur 10, lien.
- Suivi : avis (NOUVEAU, TOP, OK, A VOIR, BOF), étape (à contacter, mail envoyé, réponse reçue, visite prévue, visité, dossier déposé, plus disponible), dates de contact et de visite, commentaires.
- « NOK » dans Mon avis : confirmation Oui / Non, puis suppression définitive. L'annonce est mémorisée et ne revient pas au prochain import.
- Import Excel : le classeur « Recherche logement » (onglet Annonces), l'export du tableau de veille ou une sauvegarde de l'appli. Les annonces connues sont mises à jour sans toucher au suivi, les nouvelles ajoutées, les doublons et les annonces supprimées ignorés.
- Suppression des doublons (même ville, même surface, même loyer), ajout manuel, export Excel complet.
- Compteurs cliquables, filtres, tri, alerte « À relancer » après 3 jours sans réponse à un mail.
- Installable sur téléphone (« Ajouter à l'écran d'accueil ») et utilisable hors ligne.

## Mise en ligne sur GitHub Pages

1. Crée un dépôt (par exemple `suivi-logement`) et dépose-y tout le contenu de ce dossier, à la racine.
2. Dans le dépôt : Settings > Pages > Source « Deploy from a branch », branche `main`, dossier `/ (root)`.
3. L'appli est disponible à `https://<ton-compte>.github.io/suivi-logement/`.

## Où sont les données

- Tout ce que tu saisis est enregistré dans le navigateur de l'appareil (stockage local). Rien n'est envoyé à GitHub.
- `data/annonces.json` contient les 36 annonces de départ, avec tes avis du 15/12/2026, et la liste des 44 annonces notées NOK pour qu'un import ne les fasse pas revenir. Il ne sert qu'à la toute première ouverture sur un appareil.
- Un dépôt GitHub Pages gratuit est public : ce fichier de départ est donc lisible par tous. Il ne contient que des annonces publiques et tes avis, aucun commentaire ni contact. Ne dépose pas d'export Excel dans le dépôt.
- Pense à « Exporter en Excel » de temps en temps : c'est ta sauvegarde, et « Importer un Excel » sait la relire.

## Synchronisation avec la feuille Google

Sans ce réglage, chaque appareil garde ses propres données. Pour les stocker dans une feuille commune :

1. Crée une feuille Google vide, puis Extensions > Apps Script.
2. Remplace le contenu par celui de `apps-script/Code.gs`.
3. Paramètres du projet (roue dentée) > Propriétés du script > Ajouter une propriété : nom `MOT_DE_PASSE`, valeur le mot de passe de ton choix.
4. Déployer > Nouveau déploiement > Application web. Exécuter en tant que : Moi. Qui a accès : Tout le monde. Copie l'adresse qui finit par `/exec`.
5. Dans l'appli, bouton « Synchronisation » : colle l'adresse et le mot de passe. À faire une fois sur chaque appareil.

Ensuite la synchronisation est automatique : à l'ouverture, au retour sur l'appli et quelques secondes après chaque modification. La fusion se fait annonce par annonce : la dernière modification gagne, et une suppression vaut pour tous les appareils.

Le mot de passe protège la feuille : sans lui, l'adresse ne renvoie rien. Il est rangé dans les propriétés du script côté Google et n'apparaît nulle part dans le dépôt GitHub. Pour le changer : modifie la propriété `MOT_DE_PASSE`, puis ressaisis-le dans l'appli sur chaque appareil (aucun redéploiement nécessaire).

## Mettre à jour les annonces avec la veille quotidienne

La veille remplit le tableau en ligne. Télécharge ce tableau en Excel, puis « Importer un Excel » dans l'appli : seules les nouveautés sont ajoutées.

Le pas-à-pas complet de la mise en ligne est dans le document « Mode opératoire de déploiement de l'appli Suivi logement ».

## Fichiers

| Fichier | Rôle |
|---|---|
| `index.html` | Page et styles |
| `app.js` | Toute la logique (affichage, suivi, import, export, synchronisation) |
| `data/annonces.json` | Annonces de départ |
| `vendor/xlsx.full.min.js` | Lecture et écriture Excel (SheetJS 0.18.5, licence Apache 2.0) |
| `sw.js`, `manifest.webmanifest`, `icons/` | Installation sur téléphone et mode hors ligne |
| `apps-script/Code.gs` | Script de synchronisation à coller dans une feuille Google |

Le score : baignoire confirmée 3 (à confirmer 1,5), maison 2, 70 m² et plus 2 (65 à 70 m² : 1), extérieur 2, cuisine équipée 1, grande salle de bains cochée 1, meublé −1. Il se règle dans la fonction `score` de `app.js`.
