const express = require('express');
const router = express.Router();
const auth = require('../middleware/auth');
const livreurCtrl = require('../controller/livreurcontroller');
const livreurOnly = require('../middleware/livreuronly');

// Route des livreurs pour récupérer les colis prêts au ramassage.
// GET /livreur/pret-pour-ramassage
// Protégée par `auth` puis `livreurOnly` pour limiter l'accès aux livreurs
router.get('/pret-pour-ramassage', auth, livreurOnly, livreurCtrl.getColisPretsPourRamassage);

// Route pour les livreurs : récupérer l'historique des commandes livrées ou échouées
// GET /livreur/historique
// Protégée par `auth` puis `livreurOnly` pour limiter l'accès aux livreurs
router.get('/historique', auth, livreurOnly, livreurCtrl.getLivreurHistory);

module.exports = router;


