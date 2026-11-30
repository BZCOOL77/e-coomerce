const Thing = require('../models/Thing');// Importer le modèle de données pour les produits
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
        .catch(error =>// On log l'erreur et on envoie UNE SEULE réponse d'erreur
            console.error("ERREUR MONGOOSE :", error) || res.status(400).json({ error: error.message || error })
        );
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
        const thing = await Thing.findById(id).populate('vendeurId', 'nom prenom boutique');

        // 3. Vérification si le produit existe
        if (!thing) {
            return res.status(404).json({ message: 'Produit non trouvé !' });
        }

        // 4. Succès
        return res.status(200).json(thing);

    } catch (error) {
        return res.status(500).json({ error: error.message || 'Erreur serveur lors de la récupération du produit.' });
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
    const conditionDeRecherche = {};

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
        .catch((error) => res.status(400).json({ error }));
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
      { _id: paramsValidation.data.id, vendeurId: req.auth.userId },
      { $set: productData },
      { runValidators: true }
    );

    // Répondre 404 si le produit n’existe pas ou appartient à un autre vendeur.
    if (result.matchedCount === 0) {
      return res.status(404).json({ message: 'Produit non trouvé !' });
    }

    return res.status(200).json({ message: 'Objet mis à jour !' });
  } catch (error) {
    // Signaler explicitement une erreur survenue pendant la mise à jour.
    return res.status(400).json({ error: error.message || error });
  }
};




// Middleware pour supprimer un produit
exports.deleteProduct = async (req, res, next) => {
  // Réutiliser le schéma "getOneProductParamsSchema" commun aux routes produit qui reçoivent un identifiant.
  const validation = getOneProductParamsSchema.safeParse(req.params);
  if (!validation.success) {
    return res.status(400).json({
      message: validation.error.issues[0].message
    });
  }

  try {
    // Ne supprimer que le produit appartenant au vendeur connecté.
    const result = await Thing.deleteOne({
      _id: validation.data.id,
      vendeurId: req.auth.userId
    });

    // Répondre 404 si le produit n’existe pas ou appartient à un autre vendeur.
    if (result.deletedCount === 0) {//deletedCount est une propriété de l'objet result qui indique combien de documents ont été supprimés. Si aucun document n'a été supprimé, cela signifie que le produit n'existait pas ou n'appartenait pas au vendeur connecté.
      return res.status(404).json({ message: 'Produit non trouvé !' });
    }

    return res.status(200).json({ message: 'Objet supprimé ! 🗑️' });
  } catch (error) {
    // Signaler explicitement une erreur survenue pendant la suppression.
    return res.status(400).json({ error: error.message || error });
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
            nom: { $regex: query, $options: 'i' }
        });
        res.json(produits);
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
};


// Pour ne récupérer que MES produits (la boutique du vendeur)
exports.getMyProducts = (req, res, next) => {
    // On ne cherche que les produits correspondants à l'ID du token
    Thing.find({ vendeurId: req.auth.userId }) 
        .then(products => res.status(200).json(products))
        .catch(error => res.status(400).json({ error }));
};



//on exporte nos fonctions de contrôle pour les produits
module.exports = {
  createProduct: exports.createProduct,
  getOneProduct: exports.getOneProduct,
  getAllProducts: exports.getAllProducts,
  updateProduct: exports.updateProduct,
  getProductForEdit: exports.getProductForEdit,
  deleteProduct: exports.deleteProduct,
  searchProducts: exports.searchProducts,
  getMyProducts: exports.getMyProducts

}; 