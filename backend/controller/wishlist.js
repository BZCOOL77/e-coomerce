// controllers/wishlist.js
const User = require('../models/user');
const Thing = require('../models/Thing');
const logger = require('../utilitaire/logger');
const { PROJECTION_VENDEUR_PUBLIC, serialiserVendeurPublic } = require('../utilitaire/vendeurpublic');
const { toggleWishlistBodySchema } = require('../zodeschema/wishlist');

/**
 * 1. AJOUTER / RETIRER UN PRODUIT DES FAVORIS (Toggle)
 */
exports.toggleWishlist = async (req, res) => {
  const validation = toggleWishlistBodySchema.safeParse(req.body);
  if (!validation.success) {
    return res.status(400).json({
      error: validation.error.issues[0].message,
      details: validation.error.issues.map(issue => ({
        champ: issue.path.join("."),
        message: issue.message
      }))
    });
  }

  const { productId } = validation.data;

  try {
    const userId = req.auth.userId; // Récupéré du token JWT par le middleware auth

    // Récupérer l'utilisateur
    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({ error: "Utilisateur non trouvé." });
    }

    // Vérifier si le produit est DÉJÀ dans ses favoris
    const isFavorite = user.wishlist.includes(productId);

    if (isFavorite) {
      // ❌ S'il y est déjà -> On le retire ($pull)
      await User.findByIdAndUpdate(userId, {
        $pull: { wishlist: productId }
      });

      return res.status(200).json({ 
        message: "Produit retiré des favoris.", 
        isFavorite: false 
      });

    } else {
      // Une fiche archivée reste dans les favoris déjà enregistrés, mais ne peut plus y être ajoutée.
      const produitDisponible = await Thing.exists({
        _id: productId,
        estArchive: { $ne: true }
      });
      if (!produitDisponible) {
        return res.status(404).json({ error: 'Produit introuvable ou archivé.' });
      }

      // 💖 S'il n'y est pas -> On l'ajoute ($addToSet évite les doublons)
      await User.findByIdAndUpdate(userId, {
        $addToSet: { wishlist: productId }
      });

      return res.status(200).json({ 
        message: "Produit ajouté aux favoris !", 
        isFavorite: true 
      });
    }

  } catch (error) {
    logger.error('favoris', 'modifier_favoris', 'Échec de la mise à jour des favoris de l’utilisateur.', {
      utilisateurId: req.auth?.userId
    }, error);
    res.status(500).json({ error: 'Impossible de mettre à jour les favoris.' });
  }
};

/**
 * 2. RÉCUPÉRER TOUS LES PRODUITS FAVORIS DE L'UTILISATEUR (Pour la page "Mes Favoris")
 */
exports.getUserWishlist = async (req, res) => {
  try {
    const userId = req.auth.userId;

    // On remplace les IDs par les produits, ET pour chaque produit on peuple son vendeurId !
    const user = await User.findById(userId).populate({
      path: 'wishlist',
      populate: {
        path: 'vendeurId',
        select: PROJECTION_VENDEUR_PUBLIC
      }
    });

    const wishlist = user ? user.wishlist.map(produit => {
      if (!produit) return null;
      const donneesProduit = produit.toObject();
      if (donneesProduit.vendeurId) {
        donneesProduit.vendeurId = serialiserVendeurPublic(donneesProduit.vendeurId);
      }
      return donneesProduit;
    }) : [];

    res.status(200).json({ 
      wishlist
    });

  } catch (error) {
    logger.error('favoris', 'recuperer_favoris', 'Échec de la récupération de la liste des favoris.', {
      utilisateurId: req.auth?.userId
    }, error);
    res.status(500).json({ error: 'Impossible de récupérer les favoris.' });
  }
};

/**
 * 3. RÉCUPÉRER UNIQUEMENT LE TABLEAU DES IDs FAVORIS (Optimisation chargement rapide)
 * Remplace l'ancien 'checkIfFavorite' pour éviter les requêtes HTTP en boucle.
 */
exports.getUserWishlistIds = async (req, res) => {
  try {
    const userId = req.auth.userId;

    // .select('wishlist') permet de charger UNIQUEMENT le champ wishlist (très léger et rapide)
    const user = await User.findById(userId).select('wishlist');

    res.status(200).json({ 
      wishlistIds: user ? user.wishlist : [] 
    });

  } catch (error) {
    logger.error('favoris', 'recuperer_ids_favoris', 'Échec de la récupération des identifiants favoris.', {
      utilisateurId: req.auth?.userId
    }, error);
    res.status(500).json({ error: 'Impossible de récupérer les favoris.' });
  }
};