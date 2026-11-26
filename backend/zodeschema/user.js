const { z } = require("zod");

const emailSchema = z
    .string()
    .trim()
    .toLowerCase()
    .max(254, { error: "L'adresse email ne peut pas dépasser 254 caractères." })
    .email({ error: "L'adresse email n'est pas valide." });

const nomSchema = z
    .string()
    .trim()
    .min(1, { error: "Le nom est obligatoire." })
    .max(100, { error: "Le nom ne peut pas dépasser 100 caractères." });

const prenomSchema = z
    .string()
    .trim()
    .min(1, { error: "Le prénom est obligatoire." })
    .max(100, { error: "Le prénom ne peut pas dépasser 100 caractères." });

// Données obligatoires pour créer un compte client.
const inscriptionClientSchema = z.object({
    email: emailSchema,
    password: z
        .string()
        .min(6, { error: "Le mot de passe doit contenir au moins 6 caractères." })
        .max(50, { error: "Le mot de passe ne peut pas dépasser 50 caractères." }),
    nom: nomSchema,
    prenom: prenomSchema
});

// Identifiants attendus à la connexion; le mot de passe peut être plus court qu'à l'inscription pour les anciens comptes.
const connexionUserSchema = z.object({
    email: emailSchema,
    password: z.string().min(1, { error: "Le mot de passe est obligatoire." })
});

// Champs requis pour changer le mot de passe; le nouveau mot de passe doit être confirmé.
const updatePasswordSchema = z.object({
    oldPassword: z.string().min(1, { error: "Le mot de passe actuel est obligatoire." }),
    newPassword: z
        .string()
        .min(6, { error: "Le nouveau mot de passe doit contenir au moins 6 caractères." })
        .max(50, { error: "Le nouveau mot de passe ne peut pas dépasser 50 caractères." }),
    confirmPassword: z.string().min(1, { error: "La confirmation du mot de passe est obligatoire." })
}).refine(data => data.newPassword === data.confirmPassword, {//refine() est utilisé pour ajouter une validation personnalisée qui compare le nouveau mot de passe et sa confirmation. Si les deux ne correspondent pas, une erreur est renvoyée.
    path: ["confirmPassword"],
    error: "Le nouveau mot de passe et sa confirmation ne sont pas identiques ! ❌"
});

// Champs facultatifs modifiables sur un profil client.
const updateProfileClientSchema = z.object({
    prenom: prenomSchema.optional(),
    nom: nomSchema.optional(),//optional() permet de rendre le champ facultatif, donc l'utilisateur peut choisir de ne pas le fournir lors de la mise à jour de son profil.
    email: emailSchema.optional()
});

const texteBoutique = (label, maxLength) => z
    .string()
    .trim()
    .min(1, { error: `${label} ne peut pas être vide.` })
    .max(maxLength, { error: `${label} ne peut pas dépasser ${maxLength} caractères.` });

const moyenPaiementSchema = z
    .string()
    .trim()
    .transform(value => value.split(":", 1)[0].trim().toUpperCase())
    .pipe(z.enum(["MOBILE_MONEY", "IBAN"], {
        error: "Le moyen de paiement doit être MOBILE_MONEY ou IBAN."
    }));

const communeBoutiqueSchema = z
    .string()
    .trim()
    .toUpperCase()
    .pipe(z.enum([
        "LUBUMBASHI",
        "KENYA",
        "KAMALONDO",
        "RUASHI",
        "KAMPEMBA",
        "ANNEXE",
        "KATUBA"
    ], { error: "La commune de la boutique n'est pas valide." }));

const villeBoutiqueSchema = z
    .string()
    .trim()
    .toUpperCase()
    .pipe(z.enum(["LUBUMBASHI"], {
        error: "La ville de la boutique n'est pas valide."
    }));

const typeLocalBoutiqueSchema = z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.enum(["boutique", "entrepot", "domicile"], {
        error: "Le type de local n'est pas valide."
    }));

const coordinateSchema = z.union([
    z.number().finite(),
    z.string()
        .trim()
        .min(1, { error: "La coordonnée ne peut pas être vide." })
        .refine(value => Number.isFinite(Number(value)), {
            error: "La coordonnée doit être un nombre valide."
        })
        .transform(Number)
]);

const latitudeBoutiqueSchema = coordinateSchema
    .refine(value => value >= -90 && value <= 90, {
        error: "La latitude doit être comprise entre -90 et 90."
    })
    .nullable()
    .optional();

const longitudeBoutiqueSchema = coordinateSchema
    .refine(value => value >= -180 && value <= 180, {
        error: "La longitude doit être comprise entre -180 et 180."
    })
    .nullable()
    .optional();

// Champs obligatoires lors du passage d'un compte client au rôle vendeur.
const devenirVendeurSchema = z.object({
    nomBoutique: texteBoutique("Le nom de la boutique", 100),
    descriptionBoutique: texteBoutique("La description de la boutique", 2000),
    categorieBoutique: texteBoutique("La catégorie de la boutique", 100),
    moyenPaiement: moyenPaiementSchema,
    solutionPaiement: texteBoutique("La solution de paiement", 100),
    coordonneesPaiement: texteBoutique("Les coordonnées de paiement", 250),
    villeBoutique: villeBoutiqueSchema,
    communeBoutique: communeBoutiqueSchema,
    quartierBoutique: texteBoutique("Le quartier", 100),
    avenueBoutique: texteBoutique("L'avenue", 150),
    numeroadresseBoutique: texteBoutique("Le numéro d'adresse", 50),
    telephoneBoutique: texteBoutique("Le téléphone de la boutique", 30),
    typeLocalBoutique: typeLocalBoutiqueSchema,
    latitudeBoutique: latitudeBoutiqueSchema,
    longitudeBoutique: longitudeBoutiqueSchema,
    photoBoutique: z.string().trim().nullable().optional()
});

// Champs facultatifs modifiables sur le profil d'un vendeur et règles dérivées du modèle User.
const updateProfileVendeurSchema = z.object({
    prenom: prenomSchema.optional(),
    nom: nomSchema.optional(),
    email: emailSchema.optional(),
    nomBoutique: texteBoutique("Le nom de la boutique", 100).optional(),
    descriptionBoutique: texteBoutique("La description de la boutique", 2000).optional(),
    categorieBoutique: texteBoutique("La catégorie de la boutique", 100).optional(),
    solutionPaiement: texteBoutique("La solution de paiement", 100).optional(),
    moyenPaiement: moyenPaiementSchema.optional(),
    coordonneesPaiement: texteBoutique("Les coordonnées de paiement", 250).optional(),
    communeBoutique: communeBoutiqueSchema.optional(),
    quartierBoutique: texteBoutique("Le quartier", 100).optional(),
    avenueBoutique: texteBoutique("L'avenue", 150).optional(),
    numeroadresseBoutique: texteBoutique("Le numéro d'adresse", 50).optional(),
    telephoneBoutique: texteBoutique("Le téléphone de la boutique", 30).optional(),
    villeBoutique: villeBoutiqueSchema.optional(),
    typeLocalBoutique: typeLocalBoutiqueSchema.optional(),
    latitudeBoutique: latitudeBoutiqueSchema,
    longitudeBoutique: longitudeBoutiqueSchema,
    photoBoutique: z.string().trim().nullable().optional()
});

// Paramètre facultatif de recherche; une valeur vide conserve la liste complète des vendeurs.
const searchVendeursSchema = z.object({
    q: z.string()
        .trim()
        .max(100, { error: "Le terme de recherche ne peut pas dépasser 100 caractères." })
        .optional()
});

module.exports = {
    inscriptionClientSchema,
    connexionUserSchema,
    updatePasswordSchema,
    devenirVendeurSchema,
    updateProfileClientSchema,
    updateProfileVendeurSchema,
    searchVendeursSchema
};
