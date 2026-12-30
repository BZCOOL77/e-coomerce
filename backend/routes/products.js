const express = require('express');
const router = express.Router();
const productsctrl = require('../controller/products');
const auth = require('../middleware/auth');
const vendeurOnly = require('../middleware/vendeuronly');

//middleware pour la barre de recherche
router.get('/search', productsctrl.searchProducts);


// middleware pour récupérer les produits du vendeur connecté
router.get('/me', auth, productsctrl.getMyProducts);


// Middleware pour créer une nouvelle marchandise
router.post('/',auth,vendeurOnly, productsctrl.createProduct);





// Middleware pour envoyer toutes les marchandises au frontend
router.get( '/', productsctrl.getAllProducts);



// Middleware pour envoyer une seule marchandise au frontend et aussi
//pour preremplir les champs du formulaire de modification
router.get('/:id', productsctrl.getOneProduct);



//middleware pour modifier une marchandise
router.put('/:id',auth,vendeurOnly, productsctrl.updateProduct);

// Le vendeur propriétaire peut archiver ou restaurer son produit.
router.patch('/:id/archiver', auth, vendeurOnly, productsctrl.archiveProduct);
router.patch('/:id/restaurer', auth, vendeurOnly, productsctrl.restoreProduct);


//on exporte notres router
module.exports = router;