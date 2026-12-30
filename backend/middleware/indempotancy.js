// middleware/idempotency.js
const Order = require('../models/Order');
const logger = require('../utilitaire/logger');

module.exports = async (req, res, next) => {
  // 1. Récupération de la clé depuis les headers
  const idempotencyKey = req.headers['x-idempotency-key'];

  if (!idempotencyKey) {
    return res.status(400).json({ error: 'Clé d idempotence manquante (Header X-Idempotency-Key requis).' });
  }

  try {
    // 2. Vérification de l'existence d'une commande avec cette même clé
    const existingOrder = await Order.findOne({ idempotencyKey });

    if (existingOrder) {
      // Une clé connue ne doit jamais permettre à un autre acheteur de lire
      // la commande qui lui est associée.
      if (existingOrder.acheteurId.toString() !== req.auth.userId.toString()) {
        return res.status(409).json({ error: 'Cette clé d’idempotence est déjà utilisée.' });
      }

      // Doublon détecté ! On renvoie directement la commande déjà créée avec un statut 200
      return res.status(200).json({
        message: 'Commande déjà enregistrée (doublon réseau évité).',
        order: { _id: existingOrder._id }
      });
    }

    // 3. Si tout est bon, on attache la clé à la requête pour le controller et on passe à la suite
    req.idempotencyKey = idempotencyKey;
    next();

  } catch (error) {
    // Ne jamais journaliser la clé elle-même : l'identifiant de l'acheteur suffit au diagnostic.
    logger.error('commandes', 'verifier_idempotence', 'Échec de la vérification de la requête idempotente.', {
      acheteurId: req.auth?.userId
    }, error);
    return res.status(500).json({ error: 'Impossible de vérifier cette requête.' });
  }
};