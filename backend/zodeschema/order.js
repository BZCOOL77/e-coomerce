const { z } = require("zod");

const objectIdSchema = z.string()
    .regex(/^[0-9a-fA-F]{24}$/, {
        error: "L'identifiant du produit doit être un ObjectId valide."
    });

const texteAdresseSchema = (label, maxLength) => z
    .string()
    .trim()
    .min(1, { error: `${label} est obligatoire.` })
    .max(maxLength, { error: `${label} ne peut pas dépasser ${maxLength} caractères.` });

const texteOptionnelSchema = maxLength => z
    .string()
    .trim()
    .max(maxLength, { error: `Ce champ ne peut pas dépasser ${maxLength} caractères.` })
    .nullable()
    .optional();

const coordonneeSchema = (min, max, label) => z.number()
    .finite({ error: `${label} doit être un nombre valide.` })
    .min(min, { error: `${label} est hors limites.` })
    .max(max, { error: `${label} est hors limites.` })
    .nullable()
    .optional();

const tailleSchema = z.string()
    .trim()
    .min(1, { error: "La taille ne peut pas être vide." })
    .max(30, { error: "La taille ne peut pas dépasser 30 caractères." });

const articleCommandeSchema = z.object({
    produitId: objectIdSchema,
    quantite: z.number()
        .int({ error: "La quantité doit être un nombre entier." })
        .min(1, { error: "La quantité doit être supérieure à zéro." })
        .max(Number.MAX_SAFE_INTEGER, { error: "La quantité est trop élevée." }),
    taille: tailleSchema.nullable()
});

const adresseLivraisonSchema = z.object({
    commune: z.enum([
        "LUBUMBASHI",
        "KATUBA",
        "KENYA",
        "RUASHI",
        "ANNEXE",
        "KAMALONDO",
        "KAMPEMBA"
    ], { error: "La commune de livraison n'est pas valide." }),
    quartier: texteAdresseSchema("Le quartier", 100),
    avenue: texteAdresseSchema("L'avenue", 150),
    reference: texteOptionnelSchema(250),
    numeroParcelle: texteOptionnelSchema(50),
    telephone: texteAdresseSchema("Le téléphone", 30),
    latitude: coordonneeSchema(-90, 90, "La latitude"),
    longitude: coordonneeSchema(-180, 180, "La longitude")
});

// Valide le format envoyé par le panier : une liste d'articles et une adresse.
const createOrderSchema = z.object({
    articles: z.array(articleCommandeSchema)
        .min(1, { error: "Le panier doit contenir au moins un article." }),
    adresseLivraison: adresseLivraisonSchema
});



//pour les routes de mise à jour du statut d'une commande ou d'un colis, on valide l'identifiant de la commande et du colis, ainsi que le statut demandé.
const idCommandeSchema = z.string()
    .regex(/^[0-9a-fA-F]{24}$/, {
        error: "Format d'identifiant commande invalide."
    });

const colisGroupIdSchema = z.string()
    .trim()
    .min(1, { error: "L'identifiant du colis est obligatoire." })
    .max(64, { error: "L'identifiant du colis est trop long." })
    .regex(/^[A-Za-z0-9_-]+$/, {
        error: "Format d'identifiant colis invalide."
    });

// Valide le colis demandé et limite le rôle d'affichage à ses valeurs prévues.
const downloadInvoiceParamsSchema = z.object({
    colisGroupId: colisGroupIdSchema
});

const downloadInvoiceQuerySchema = z.object({
    role: z.enum(["client", "vendeur"], {
        error: "Le rôle de facture doit être 'client' ou 'vendeur'."
    }).default("client")
});

const identifiantAnnulationSchema = z.string()
    .regex(/^[0-9a-fA-F]{24}$/, {
        error: "Format d'identifiant d'article ou de produit invalide."
    });

const champOptionnelVideSchema = schema => z.preprocess(
    valeur => valeur === '' ? undefined : valeur,
    schema.optional()
);

// Les deux routes d'annulation ciblent un colis et un article; produitId reste accepté pour les anciens frontends.
const annulationCommandeBodyShape = {
    colisGroupId: champOptionnelVideSchema(colisGroupIdSchema),
    itemId: champOptionnelVideSchema(identifiantAnnulationSchema),
    produitId: champOptionnelVideSchema(identifiantAnnulationSchema)
};

const annulerCommandeParVendeurParamsSchema = z.object({
    id: idCommandeSchema
});

const annulerCommandeParVendeurBodySchema = z.object(annulationCommandeBodyShape);

const annulerCommandeParAcheteurParamsSchema = z.object({
    id: idCommandeSchema
});

const verifierCiblageAnnulationAcheteur = (data, context) => {
    if (!data.colisGroupId) {
        context.addIssue({
            code: "custom",
            path: ["colisGroupId"],
            message: "L'identifiant du colis est obligatoire pour cette annulation."
        });
    }

    if (!data.itemId && !data.produitId) {
        context.addIssue({
            code: "custom",
            path: ["itemId"],
            message: "L'identifiant de l'article ou du produit est obligatoire."
        });
    }
};

const annulerCommandeParAcheteurBodySchema = z.object(annulationCommandeBodyShape)
    .superRefine(verifierCiblageAnnulationAcheteur);

const statutAliasVersCanonique = {
    "en cours": "En cours",
    "encours": "En cours",
    "pret pour ramassage": "Prêt pour ramassage",
    "attribuee a un livreur": "attribuée a un livreur",
    "prise en charge": "prise en charge",
    "priseencharge": "prise en charge",
    "livree": "livrée",
    "livreee": "livrée",
    "livre": "livrée",
    "echec de livraison": "echec de livraison",
    "echecdelivraison": "echec de livraison",
    "echec livraison": "echec de livraison"
};

const statutColisSchema = z.string()
    .trim()
    .min(1, { error: "Le statut du colis est obligatoire." })
    .max(50, { error: "Le statut du colis est trop long." })
    .transform(statut => {
        const cle = statut
            .toLowerCase()
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .replace(/[-_]/g, " ")
            .replace(/\s+/g, " ");

        return statutAliasVersCanonique[cle] || statut;
    })
    .pipe(z.enum([
        "En cours",
        "Prêt pour ramassage",
        "attribuée a un livreur",
        "prise en charge",
        "livrée",
        "echec de livraison"
    ], { error: "Le statut demandé n'est pas valide pour un colis." }));

const codeOtpSchema = z.string()
    .trim()
    .regex(/^\d{6}$/, { error: "Le code OTP doit contenir 6 chiffres." })
    .optional();

const updateColisStatutBodyShape = {
    statut: statutColisSchema,
    notesLivreur: z.string()
        .trim()
        .max(500, { error: "Les notes du livreur ne peuvent pas dépasser 500 caractères." })
        .optional(),
    codeOtp: codeOtpSchema,
    otpLivraison: codeOtpSchema
};

const verifierOtpLivraison = (data, context) => {
    if (data.statut === "livrée" && !data.codeOtp && !data.otpLivraison) {
        context.addIssue({
            code: "custom",
            path: ["otpLivraison"],
            message: "Le code OTP est obligatoire pour confirmer la livraison."
        });
    }
};

// Valide l'identifiant du colis et les champs autorisés pour son changement de statut.
const updateColisStatutParamsSchema = z.object({
    colisGroupId: colisGroupIdSchema
});

const updateColisStatutBodySchema = z.object(updateColisStatutBodyShape)
    .superRefine(verifierOtpLivraison);

const remiseRamassageParamsSchema = z.object({
    colisGroupId: colisGroupIdSchema
});

// Le code saisi par le livreur doit rester un code numérique à six chiffres.
const confirmerRemiseRamassageBodySchema = z.object({
    codeRamassage: z.string()
        .trim()
        .regex(/^\d{6}$/, { error: "Le code de ramassage doit contenir 6 chiffres." })
});

// Cette route accepte aussi le colisGroupId facultatif pour les commandes mono-colis.
const updateStatutParamsSchema = z.object({
    id: idCommandeSchema
});

const updateStatutBodySchema = z.object({
    ...updateColisStatutBodyShape,
    colisGroupId: colisGroupIdSchema.optional()
}).superRefine(verifierOtpLivraison);

module.exports = {
    createOrderSchema,
    annulerCommandeParVendeurParamsSchema,
    annulerCommandeParVendeurBodySchema,
    annulerCommandeParAcheteurParamsSchema,
    annulerCommandeParAcheteurBodySchema,
    downloadInvoiceParamsSchema,
    downloadInvoiceQuerySchema,
    updateColisStatutParamsSchema,
    updateColisStatutBodySchema,
    remiseRamassageParamsSchema,
    confirmerRemiseRamassageBodySchema,
    updateStatutParamsSchema,
    updateStatutBodySchema
};