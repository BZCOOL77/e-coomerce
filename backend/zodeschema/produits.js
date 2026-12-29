const { z } = require("zod");

const texteProduitSchema = (label, maxLength) => z
    .string()
    .trim()
    .min(1, { error: `${label} est obligatoire.` })
    .max(maxLength, { error: `${label} ne peut pas dépasser ${maxLength} caractères.` });

const varianteProduitSchema = z.object({
    taille: texteProduitSchema("La taille", 30),//30 pour que la taille ne dépasse pas 30 caractères
    stock: z.number()
        .int({ error: "Le stock de la variante doit être un nombre entier." })
        .min(0, { error: "Le stock de la variante ne peut pas être négatif." })
});

const categoriesProduit = ["Électronique", "Vêtements", "Maison", "Autres",
    'téléphone','chaussures', 'accessoires', 'bijoux', 'beauté', 'accessoire de mode',
    'parfum', 'decorations', 'électronique', 'informatique', 'meubles', 'sport', 'loisirs', 'jardinage', 'outils', 'jouets', 'livres','vêtements pour enfants',
    'vêtements pour femmes', 'vêtements pour hommes', 'pièces de rechange', 'épicerie', 'complement alimentaire', 'fournitures scolaires', 'bureau'
];

// pour creatProduct
const createProductSchema = z.object({
    nom: texteProduitSchema("Le nom du produit", 150),
    description: texteProduitSchema("La description", 5000),
    image: texteProduitSchema("L'image principale", 2048),
    image1: z.string().trim().max(2048, { error: "L'image secondaire ne peut pas dépasser 2048 caractères." }).optional(),
    image2: z.string().trim().max(2048, { error: "L'image secondaire ne peut pas dépasser 2048 caractères." }).optional(),
    image3: z.string().trim().max(2048, { error: "L'image secondaire ne peut pas dépasser 2048 caractères." }).optional(),
    prix: z.number()
        .finite({ error: "Le prix doit être un nombre valide." })
        .positive({ error: "Le prix doit être supérieur à zéro." }),
    variantes: z.array(varianteProduitSchema)
        .max(100, { error: "Un produit ne peut pas avoir plus de 100 variantes." })
        .optional(),
    devise: z.enum(["FC", "USD"], {
        error: "La devise doit être FC ou USD."
    }).optional(),
    stock: z.number()
        .int({ error: "Le stock doit être un nombre entier." })
        .min(0, { error: "Le stock ne peut pas être négatif." })
        .optional(),
    categorie: z.enum(categoriesProduit, {
        error: "La catégorie du produit n'est pas valide."
    })
});

// Autorise uniquement les champs produit modifiables et refuse une mise à jour vide.c'est pour updateProduct que j ai melangé avec createProductSchema pour ne pas répéter le code.
const updateProductSchema = createProductSchema
    .partial()// rend tous les champs de createProductSchema optionnels pour la mise à jour
    .refine(data => Object.keys(data).length > 0, {
        error: "Au moins un champ produit doit être fourni pour la mise à jour."
    });

// pour getOneProduct
// Valide l'identifiant reçu dans l'URL avant toute requête à MongoDB.
const getOneProductParamsSchema = z.object({
    id: z.string()
        .regex(/^[0-9a-fA-F]{24}$/, {// le 24 se réfère à la longueur d'un ObjectId MongoDB
            error: "Format d'identifiant produit invalide."
        })
});

// pour getAllProducts
// Valide les filtres facultatifs et convertit la catégorie vers sa forme canonique.
const getAllProductsQuerySchema = z.object({
    vendeurId: z.string()
        .trim()
        .max(24, { error: "L'identifiant vendeur doit contenir 24 caractères hexadécimaux." })
        .transform(value => value || undefined)
        .pipe(z.union([
            z.string().regex(/^[0-9a-fA-F]{24}$/, {
                error: "Format d'identifiant vendeur invalide."
            }),
            z.undefined()
        ]))
        .optional(),
    categorie: z.string()
        .trim()
        .max(100, { error: "La catégorie ne peut pas dépasser 100 caractères." })
        .transform(value => {
            if (!value) {
                return undefined;
            }

            return categoriesProduit.find(
                categorie => categorie.toLocaleLowerCase("fr") === value.toLocaleLowerCase("fr")
            ) || value;
        })
        .pipe(z.union([
            z.enum(categoriesProduit, {
                error: "La catégorie du produit n'est pas valide."
            }),
            z.undefined()
        ]))
        .optional()
});

// Valide le terme de recherche pour limiter les requêtes vides ou trop longues.
const searchProductsQuerySchema = z.object({
    q: z.string()
        .trim()
        .min(1, { error: "Le terme de recherche est obligatoire." })
        .max(100, { error: "Le terme de recherche ne peut pas dépasser 100 caractères." })
});

module.exports = {
    createProductSchema,
    updateProductSchema,
    getOneProductParamsSchema,
    getAllProductsQuerySchema,
    searchProductsQuerySchema
};