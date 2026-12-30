const Thing = require('../models/Thing');// Importer le modèle de données pour les produits
const logger = require('../utilitaire/logger');
const { PROJECTION_VENDEUR_PUBLIC, serialiserVendeurPublic } = require('../utilitaire/vendeurpublic');
const {
  createProductSchema,
  updateProductSchema,
  getOneProductParamsSchema,
  getAllProductsQuerySchema,
  searchProductsQuerySchema
} = require('../zodeschema/produits');



// Middleware pour créer une nouvelle marchandise
exports.createProduct = (req, res) => {
  const validation = createProductSchema.safeParse(req.body);

  if (!validation.success) {
    return res.status(400).json({
      error: validation.error.issues[0].message,
      details: validation.error.issues.map(issue => ({
        champ: issue.path.join("."),
        message: issue.message
      }))
    });
  }
  
    const thing = new Thing({
        ...validation.data,
        vendeurId: req.auth.userId // Associer le vendeurId à l'utilisateur authentifié qui crée le produit
    });
    thing.save()
        .then(() => res.status(201).json({ message: 'Objet enregistré !' }))
        .catch(error => {
            logger.error('produits', 'creer_produit', 'Échec de la sauvegarde du nouveau produit.', {
                vendeurId: req.auth?.userId
            }, error);
            return res.status(500).json({ error: 'Impossible d’enregistrer le produit.' });
        });
};

// Middleware pour envoyer une seule marchandise au frontend et aussi
//pour preremplir les champs du formulaire de modification
exports.getOneProduct = async (req, res,) => {
    try {
        // Valider l'ID de l'URL avant de l'utiliser dans une requête MongoDB.
        const validation = getOneProductParamsSchema.safeParse(req.params);

        if (!validation.success) {
            return res.status(400).json({
                message: validation.error.issues[0].message
            });
        }

        const { id } = validation.data;

        // 2. Recherche du produit + sélection précise des infos vendeur
        const thing = await Thing.findById(id).populate('vendeurId', PROJECTION_VENDEUR_PUBLIC);

        // 3. Vérification si le produit existe
        if (!thing || thing.estArchive === true) {
            return res.status(404).json({ message: 'Produit non trouvé !' });
        }

        // 4. Succès
        const produit = thing.toObject();
        if (produit.vendeurId) {
            produit.vendeurId = serialiserVendeurPublic(produit.vendeurId);
        }
        return res.status(200).json(produit);

    } catch (error) {
        logger.error('produits', 'recuperer_produit', 'Échec de la récupération du produit demandé.', {
            produitId: req.params?.id
        }, error);
        return res.status(500).json({ error: 'Erreur serveur lors de la récupération du produit.' });
    }
};

// MIDDLEWARE POUR ENVOYER TOUTES LES MARCHANDISES AU FRONTEND (avec filtres optionnels)
exports.getAllProducts = (req, res) => {
    // Valider les filtres avant de les utiliser dans la requête MongoDB.
    const validation = getAllProductsQuerySchema.safeParse(req.query);

    if (!validation.success) {
        return res.status(400).json({
            error: validation.error.issues[0].message,
            details: validation.error.issues.map(issue => ({
                champ: issue.path.join("."),
                message: issue.message
            }))
        });
    }

    const { vendeurId, categorie } = validation.data;

    // Construire le filtre uniquement avec les valeurs validées.
    const conditionDeRecherche = { estArchive: { $ne: true } };

    if (vendeurId) {
        conditionDeRecherche.vendeurId = vendeurId;
    }

    // La catégorie est normalisée par le schéma, donc aucune regex n'est nécessaire.
    if (categorie) {
        conditionDeRecherche.categorie = categorie;
    }

    // Exécuter la recherche avec les filtres validés.
    Thing.find(conditionDeRecherche)
        .then((things) => res.status(200).json(things))
        .catch((error) => {
            logger.error('produits', 'recuperer_catalogue', 'Échec de la récupération du catalogue produit.', {
                vendeurId,
                categorie
            }, error);
            return res.status(500).json({ error: 'Impossible de récupérer les produits.' });
        });
};

// Middleware pour modifier une marchandise
exports.updateProduct = async (req, res, next) => {
  // Valider l'identifiant de la route avant de l'utiliser dans la requête.
  const paramsValidation = getOneProductParamsSchema.safeParse(req.params);
  if (!paramsValidation.success) {
    return res.status(400).json({
      message: paramsValidation.error.issues[0].message
    });
  }

  // Ne conserver que les champs produit autorisés et valider leurs valeurs.
  const bodyValidation = updateProductSchema.safeParse(req.body);
  if (!bodyValidation.success) {
    return res.status(400).json({
      error: bodyValidation.error.issues[0].message,
      details: bodyValidation.error.issues.map(issue => ({
        champ: issue.path.join("."),
        message: issue.message
      }))
    });
  }

  const productData = bodyValidation.data;

  try {
    // Limiter la mise à jour au produit appartenant au vendeur connecté et valider les champs.
    const result = await Thing.updateOne(
      {
        _id: paramsValidation.data.id,
        vendeurId: req.auth.userId,
        estArchive: { $ne: true }
      },
      { $set: productData },
      { runValidators: true }
    );

    // Répondre 404 si le produit n’existe pas ou appartient à un autre vendeur.
    if (result.matchedCount === 0) {
      return res.status(404).json({ message: 'Produit non trouvé !' });
    }

    return res.status(200).json({ message: 'Objet mis à jour !' });
  } catch (error) {
    logger.error('produits', 'modifier_produit', 'Échec de la mise à jour du produit.', {
      produitId: paramsValidation.data.id,
      vendeurId: req.auth?.userId
    }, error);
    return res.status(500).json({ error: 'Impossible de mettre à jour le produit.' });
  }
};




// Archive un produit sans supprimer sa fiche ni ses références historiques.
exports.archiveProduct = async (req, res) => {
  // Réutiliser le schéma "getOneProductParamsSchema" commun aux routes produit qui reçoivent un identifiant.
  const validation = getOneProductParamsSchema.safeParse(req.params);
  if (!validation.success) {
    return res.status(400).json({
      message: validation.error.issues[0].message
    });
  }

  try {
    // Archive uniquement la fiche appartenant au vendeur, sans détruire ses références historiques.
    const filtreArchive = {
      _id: validation.data.id,
      vendeurId: req.auth.userId,
      estArchive: { $ne: true }
    };
    const result = await Thing.updateOne(filtreArchive, {
      $set: {
        estArchive: true,
        archiveLe: new Date()
      }
    });

    if (result.matchedCount === 0) {
      // Une nouvelle demande d'archivage est idempotente pour le propriétaire du produit.
      const produitDuVendeur = await Thing.exists({
        _id: validation.data.id,
        vendeurId: req.auth.userId
      });
      if (!produitDuVendeur) {
        return res.status(404).json({ message: 'Produit non trouvé !' });
      }
      return res.status(200).json({ message: 'Ce produit est déjà archivé.' });
    }

    return res.status(200).json({ message: 'Produit archivé. Il reste conservé dans vos archives.' });
  } catch (error) {
    logger.error('produits', 'archiver_produit', 'Échec de l’archivage du produit.', {
      produitId: validation.data.id,
      vendeurId: req.auth?.userId
    }, error);
    return res.status(500).json({ error: 'Impossible d’archiver le produit.' });
  }
};

// Restaure une fiche archivée uniquement pour son vendeur propriétaire.
exports.restoreProduct = async (req, res) => {
  const validation = getOneProductParamsSchema.safeParse(req.params);
  if (!validation.success) {
    return res.status(400).json({
      message: validation.error.issues[0].message
    });
  }

  try {
    const result = await Thing.updateOne(
      {
        _id: validation.data.id,
        vendeurId: req.auth.userId,
        estArchive: true
      },
      {
        $set: {
          estArchive: false,
          archiveLe: null
        }
      }
    );

    if (result.matchedCount === 0) {
      const produitDuVendeur = await Thing.exists({
        _id: validation.data.id,
        vendeurId: req.auth.userId
      });
      if (!produitDuVendeur) {
        return res.status(404).json({ message: 'Produit non trouvé !' });
      }
      return res.status(409).json({ error: 'Ce produit n’est pas archivé.' });
    }

    return res.status(200).json({ message: 'Produit restauré et de nouveau visible dans le catalogue.' });
  } catch (error) {
    logger.error('produits', 'restaurer_produit', 'Échec de la restauration du produit archivé.', {
      produitId: validation.data.id,
      vendeurId: req.auth?.userId
    }, error);
    return res.status(500).json({ error: 'Impossible de restaurer le produit.' });
  }
};

// Middleware pour la barre de recherche
exports.searchProducts = async (req, res) => {
    // Valider et normaliser le terme avant de lancer la recherche.
    const validation = searchProductsQuerySchema.safeParse(req.query);
    if (!validation.success) {
        return res.status(400).json({
            error: validation.error.issues[0].message,
            details: validation.error.issues.map(issue => ({
                champ: issue.path.join("."),
                message: issue.message
            }))
        });
    }

    try {
        // Échapper les caractères spéciaux pour que q soit recherché comme du texte.
        const query = validation.data.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const produits = await Thing.find({
            estArchive: { $ne: true },
            nom: { $regex: query, $options: 'i' }
        });
        res.json(produits);
    } catch (err) {
        logger.error('produits', 'rechercher_produits', 'Échec de la recherche dans le catalogue produit.', {
            termeRecherchePresent: Boolean(validation.data.q)
        }, err);
        res.status(500).json({ error: 'Impossible de rechercher les produits pour le moment.' });
    }
};


// Pour ne récupérer que MES produits (la boutique du vendeur)
exports.getMyProducts = (req, res, next) => {
    // On ne cherche que les produits correspondants à l'ID du token
    Thing.find({ vendeurId: req.auth.userId }) 
        .then(products => res.status(200).json(products))
        .catch(error => {
            logger.error('produits', 'recuperer_produits_vendeur', 'Échec de la récupération des produits du vendeur.', {
                vendeurId: req.auth?.userId
            }, error);
            return res.status(500).json({ error: 'Impossible de récupérer les produits du vendeur.' });
        });
};



//on exporte nos fonctions de contrôle pour les produits
module.exports = {
  createProduct: exports.createProduct,
  getOneProduct: exports.getOneProduct,
  getAllProducts: exports.getAllProducts,
  updateProduct: exports.updateProduct,
  getProductForEdit: exports.getProductForEdit,
  archiveProduct: exports.archiveProduct,
  restoreProduct: exports.restoreProduct,
  searchProducts: exports.searchProducts,
  getMyProducts: exports.getMyProducts

}; 