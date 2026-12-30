const { z } = require('zod');

const toggleWishlistBodySchema = z.object({
    productId: z.string()
        .regex(/^[0-9a-fA-F]{24}$/, {
            error: "L'identifiant du produit doit être un ObjectId valide."
        })
}).strict();

module.exports = {
    toggleWishlistBodySchema
};
