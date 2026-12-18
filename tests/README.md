# Tests de stabilité

Ils vérifient automatiquement, avec de fausses données, que :
- deux personnes peuvent saisir en même temps sans s'écraser ;
- il n'y a pas d'enregistrement en boucle ;
- la session se renouvelle seule et survit au rechargement de la page ;
- une coupure Internet affiche une alerte puis s'enregistre au retour ;
- les exports Excel fonctionnent.

GitHub les rejoue à chaque modification (onglet **Actions** du dépôt). En local :

```
node tests/unit-changes.js
python3 tests/e2e/run_tests.py
```
