const Order = require('../models/Order');
const Thing = require('../models/Thing');
const mongoose = require('mongoose');
const User = require('../models/user'); // Import du modèle User pour récupérer les noms
const Expedition = require('../models/expedition'); // Import du modèle d'expédition pour suivre le workflow livraison
const { genererCodeColisPro } = require('../utilitaire/generercodecolis'); // Importation de la fonction de génération d'ID de colis
const { genererCodeOtp, chiffrerCodeOtp, dechiffrerCodeOtp, comparerCodeOtp, calculerProchaineTentativeOtp, obtenirExpirationOtp, OTP_VALIDITY_MS } = require('../utilitaire/otp'); // Importe les fonctions cryptographiques et règles des codes temporaires.
const PDFDocument = require('pdfkit');// Importation de PDFKit pour la génération de factures PDF
const { TAUX_USD_EN_CDF } = require('../utilitaire/tauxdechange'); // Taux de conversion d’un dollar en francs congolais
const logger = require('../utilitaire/logger');
const {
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
} = require('../zodeschema/order');

const CODE_RAMASSAGE_VALIDITY_MS = 10 * 60 * 1000; // Le code de ramassage affiché au vendeur expire après dix minutes.
const CONFIRMATION_REMISE_VALIDITY_MS = 10 * 60 * 1000; // Le livreur doit confirmer peu après la validation du vendeur.
const OTP_LIVRAISON_MAX_REGENERATIONS = 2; // Autorise deux renouvellements au maximum après le code créé à la prise en charge.

const creerErreurCommandePublique = message => Object.assign(new Error(message), { exposableAuClient: true });

const repondreErreurValidation = (res, error) => res.status(400).json({
    error: error.issues[0].message,
    details: error.issues.map(issue => ({
        champ: issue.path.join("."),
        message: issue.message
    }))
});

// =============================================================
// ARCHITECTURE DU FICHIER
// =============================================================
// Ce contrôleur est le cœur de la logique de commande du marketplace.
// Il gère plusieurs cas importants :
// 1) Créer une commande globale pour un acheteur
// 2) Séparer les produits par vendeur dans la structure vendorsOrders
// 3) Suivre les colis logistiques pour chaque vendeur avec Expedition
// 4) Faire évoluer le statut du colis selon le rôle (vendeur ou livreur)
// 5) Afficher les commandes côté acheteur/vendeur
// 6) Générer une facture PDF personnalisée
//
// IMPORTANT :
// - Order = commande parent du client (facture globale + achat global)
// - vendorsOrders = sous-commandes, une par vendeur
// - colisGroupId = identifiant unique d’un colis pour un vendeur donné
// - Expedition = document de suivi logistique pour ce colis d’un vendeur
//
// Donc, une commande client peut contenir plusieurs vendeurs, et chaque vendeur
// a son propre colis, son propre statut et son propre livreur.

// =========================================================================
// FONCTIONS UTILES POUR LA SYNCHRONISATION AVEC LE MODÈLE EXPEDITION
// =========================================================================

// -------------------------------------------------------------------------
// FONCTION : normaliserStatutExpedition
// -------------------------------------------------------------------------
// But : convertir les statuts envoyés par le front ou le formulaire en
// un format unique et fiable pour le modèle Expedition.
//
// Pourquoi c’est utile ?
// Parce que le frontend peut envoyer des variantes comme :
// - "prise en charge"
// - "prise-en-charge"
// - "priseencharge"
// - "attribuée a un livreur"
// - "echec de livraison"
//
// Sans cette normalisation, on aurait des doublons, des erreurs de comparaison,
// et des données incohérentes en base.
const normaliserStatutExpedition = (statut) => {
    const statutNettoye = (statut || '').toString().toLowerCase().trim();

    if (['en attente', 'en-attente', 'enattente'].includes(statutNettoye)) {
        return 'en attente';
    }

    if (['en cours', 'en-cours', 'encours'].includes(statutNettoye)) {
        return 'En cours';
    }

    if (['prêt pour ramassage'].includes(statutNettoye)) {
        return 'Prêt pour ramassage';
    }

    if (['prise en charge', 'prise-en-charge', 'priseencharge'].includes(statutNettoye)) {
        return 'prise en charge';
    }

    if (statutNettoye === 'attribuée a un livreur') {
        return 'attribuée a un livreur';
    }

    if (['livrée', 'livree', 'livré', 'livre'].includes(statutNettoye)) {
        return 'livrée';
    }

    if (['echec de livraison', 'échec de livraison', 'echecdelivraison', 'échecdelivraison'].includes(statutNettoye)) {
        return 'echec de livraison';
    }

    if (['annulee par acheteur', 'annulée par acheteur', 'annulee par l acheteur', 'annulée par l acheteur'].includes(statutNettoye)) {
        return 'annulée par acheteur';
    }

    if (statutNettoye === 'annulée par le vendeur') {
        return 'annulée par le vendeur';
    }

    return null;
};

// Normalise les statuts côté backend pour les comparer proprement,
// même avec des accents, des majuscules ou des tirets.
const normaliserStatutWorkflow = (statut) => {
    return (statut || '')
        .toString()
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[-_]/g, ' ')
        .replace(/\s+/g, ' ');
};

// Normalise une variante de taille afin de comparer des valeurs comme
// "XL", "xl", "XL " ou "x l" sans se battre sur les espaces/accents.
const normaliserVarianteTaille = (valeur) => {
    if (valeur === null || valeur === undefined) return '';
    return valeur
        .toString()
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\s+/g, '');
};

// Décrémente le stock d’un produit selon son modèle de données :
// - si le produit a des variantes (ex: tailles S/M/L), on réduit le stock de la variante demandée
// - si le produit n’a pas de variantes, on réduit le stock global du produit
// - s’il n’y a pas de variante précise fournie, on applique un fallback sur la première variante disponible
const decrementerStockProduit = async (produit, quantite, tailleSelectionnee = null) => {
    if (!produit) {
        throw creerErreurCommandePublique('Produit introuvable pour la mise à jour du stock.');
    }
    const nomProduit = typeof produit.nom === 'string' && produit.nom.trim()
        ? produit.nom.trim()
        : 'sans nom';

    // Cas A : le produit utilise des variantes de taille (Thing.variantes).
    if (Array.isArray(produit.variantes) && produit.variantes.length > 0) {
        const tailleNorm = normaliserVarianteTaille(tailleSelectionnee);

        // 1) On essaie d’abord la variante demandée explicitement par le client.
        let varianteCible = null;// null sert de fallback si la taille n’est pas fournie ou si elle n’existe pas.
        if (tailleNorm) {
            varianteCible = produit.variantes.find(variante =>
                normaliserVarianteTaille(variante?.taille) === tailleNorm
            );

            if (!varianteCible) {
                throw creerErreurCommandePublique(`La taille ${tailleSelectionnee} n'est plus disponible pour le produit "${nomProduit}".`);
            }
        }

        // 2) Fallback : si la taille n’est pas fournie, on utilise la première variante
        // qui a assez de stock pour couvrir la commande.
        if (!varianteCible) {
            varianteCible = produit.variantes.find(variante => Number(variante?.stock || 0) >= Number(quantite));
        }

        if (!varianteCible) {
            throw creerErreurCommandePublique(`Stock insuffisant pour la variante demandée du produit "${nomProduit}".`);
        }

        if (Number(varianteCible.stock || 0) < Number(quantite)) {
            throw creerErreurCommandePublique(`Stock insuffisant pour le produit "${nomProduit}" (taille ${varianteCible.taille || 'sélectionnée'}).`);
        }

        // Garde la variante choisie avant de réduire son stock pour l'instantané de commande.
        const varianteSnapshot = typeof varianteCible.toObject === 'function'
            ? varianteCible.toObject()
            : { ...varianteCible };
        varianteCible.stock = Number(varianteCible.stock || 0) - Number(quantite);
        await produit.save();
        return varianteSnapshot;
    }

    // Cas B : produit simple sans variantes. On utilise le stock global du produit.
    if (Number(produit.stock || 0) < Number(quantite)) {
        throw creerErreurCommandePublique(`Stock insuffisant pour le produit "${nomProduit}".`);
    }

    produit.stock = Number(produit.stock || 0) - Number(quantite);
    await produit.save();
};

// Restaure le stock si une commande est rejetée après un début de traitement.
// Le comportement est identique à la déduction, mais dans l’autre sens.
const restaurerStockProduit = async (produit, quantite, tailleSelectionnee = null) => {
    if (!produit) return;

    if (Array.isArray(produit.variantes) && produit.variantes.length > 0) {
        const tailleNorm = normaliserVarianteTaille(tailleSelectionnee);
        let varianteCible = null;

        if (tailleNorm) {
            varianteCible = produit.variantes.find(variante =>
                normaliserVarianteTaille(variante?.taille) === tailleNorm
            );
        }

        if (!varianteCible) {
            varianteCible = produit.variantes.find(variante => Number(variante?.stock || 0) >= 0) || produit.variantes[0];
        }

        if (varianteCible) {
            varianteCible.stock = Number(varianteCible.stock || 0) + Number(quantite);
        }

        await produit.save();
        return;
    }

    produit.stock = Number(produit.stock || 0) + Number(quantite);
    await produit.save();
};

// Définit une priorité métier pour chaque statut afin de calculer
// un statut global du colis sans sauter les étapes intermédiaires.
const prioriteStatutGlobal = (statut) => {
    const statutNorm = normaliserStatutWorkflow(statut);

    if (!statutNorm) return 0;
    if (['annulee par le vendeur', 'annulee par acheteur'].includes(statutNorm)) return 0;
    if (statutNorm === 'en attente') return 1;
    if (statutNorm === 'en cours') return 2;
    if (statutNorm === 'pret pour ramassage') return 3;
    if (statutNorm === 'attribuee a un livreur') return 4;
    if (['prise en charge', 'prise encharge', 'priseencharge'].includes(statutNorm)) return 5;
    if (['livree', 'livreee', 'livre'].includes(statutNorm)) return 6;
    if (statutNorm === 'recue') return 7;
    if (['echec de livraison', 'echec livraison', 'echec de livraisons', 'echec_de_livraison'].includes(statutNorm)) return 8;

    return 2;
};

// Calcule le statut global d’un colis à partir des statuts de ses articles.
// Cela permet d’afficher correctement les étapes : en attente → en cours → Prêt pour ramassage → attribuée a un livreur → prise en charge → livrée.
const calculerStatutGlobalDepuisArticles = (articles = []) => {
    if (!Array.isArray(articles) || articles.length === 0) {
        return 'en attente';// Si aucun article, on considère le colis comme "en attente" par défaut.
    }

    const statuts = articles.map(article => article?.statutIndividuel || article?.statut || 'en attente');
    const statutsAnnulesParAcheteur = statuts.every(statut => {
        const statutNorm = normaliserStatutWorkflow(statut);
        return ['annulee par acheteur', 'annulee par l acheteur'].includes(statutNorm);
    });

    if (statutsAnnulesParAcheteur) {
        return 'annulée par acheteur';
    }

    const statutsAnnules = statuts.every(statut => {
        const statutNorm = normaliserStatutWorkflow(statut);
        return ['annulee par le vendeur', 'annulee par acheteur'].includes(statutNorm);
    });

    if (statutsAnnules) {
        return 'annulée par le vendeur';
    }

    // On calcule la priorité maximale parmi les statuts des articles pour déterminer le statut global du colis.

    const priorites = statuts.map(prioriteStatutGlobal);// On récupère la priorité de chaque statut individuel pour déterminer le statut global du colis.
    const prioriteMax = Math.max(...priorites);// On prend la priorité maximale pour déterminer le statut global du colis.

    switch (prioriteMax) {
        case 8:
            return 'echec de livraison';
        case 7:
            return 'reçue';//statut supprimer 
        case 6:
            return 'livrée';
        case 5:
            return 'prise en charge';
        case 4:
            return 'attribuée a un livreur';
        case 3:
            return 'Prêt pour ramassage';
        case 2:
            return 'En cours';
        case 1:
        default:
            return 'en attente';
    }
};

// -------------------------------------------------------------------------
// FONCTION : recupererSousCommandesDuColis
// -------------------------------------------------------------------------
// But : retrouver la bonne sous-commande liée à un colisGroupId.
//
// Exemple de logique métier :
// - L’acheteur a une commande parent globale
// - Sous cette commande, il peut y avoir plusieurs vendeurs
// - Chaque vendeur a son propre colisGroupId
// - Si le livreur demande le colis X, on doit retrouver :
//     * l’Order parent
//     * la sous-commande correspondant à ce colis
//     * les produits de cette sous-commande seulement
//
const recupererSousCommandesDuColis = async (colisGroupId, queryOptions = {}) => {
    if (!colisGroupId) return [];

    const orders = await Order.find({ 'vendorsOrders.colisGroupId': colisGroupId }, null, queryOptions).lean();

    const result = [];

    for (const order of orders) {
        const sousCommande = (order.vendorsOrders || []).find(sub => sub.colisGroupId === colisGroupId);
        if (!sousCommande) continue;

        result.push({
            _id: order._id,
            parentId: order._id,
            sousCommandeId: sousCommande._id,
            produitId: sousCommande.items?.[0]?.produitId || null,
            quantite: (sousCommande.items || []).reduce((total, item) => total + (Number(item.quantite) || 0), 0),
            vendeurId: sousCommande.vendeurId,
            acheteurId: order.acheteurId,
            adresseLivraison: order.adresseLivraison || null,
            createdAt: order.createdAt,
            statut: sousCommande.statutVendeur,
            livreurAssignationId: sousCommande.livreurAssignationId,
            codeOtp: sousCommande.codeOtp,
            items: sousCommande.items || [],
            parentOrder: order
        });
    }

    return result;
};

// -------------------------------------------------------------------------
// FONCTION : synchroniserExpeditionDepuisColis
// -------------------------------------------------------------------------
// But : mettre à jour le document Expedition avec les informations de suivi.
//
// C’est la fonction qui relie le monde "commande" et le monde "livraison".
// Quand un vendeur ou un livreur change le statut, on met à jour :
// - le statut du colis dans la sous-commande
// - le document Expedition associé
// - la date de prise en charge ou de livraison
// - la note livreur si elle existe
//
// Donc, on peut résumer le rôle de cette fonction comme :
// "Je prends un colis, je le relie à sa sous-commande, puis j’alimente le suivi de livraison."
const synchroniserExpeditionDepuisColis = async ({ colisGroupId, statutCommande, livreurId = null, notesLivreur = null, session = null }) => {
    try {
        if (!colisGroupId) {
            return null;
        }

        const queryOptions = session ? { session } : {};//ici On prépare les options de requête pour inclure la session si elle est fournie, afin de garantir que toutes les opérations MongoDB se déroulent dans le même contexte transactionnel.

        // 1. Récupérer toutes les commandes du groupe de colis pour reconstruire l'expédition.
        const commandes = await recupererSousCommandesDuColis(colisGroupId, queryOptions);// La recherche utilise la sous-commande vendeur du colis.

        if (!commandes.length) {
            return null;
        }

        const commandeReference = commandes[0].parentOrder || commandes[0];// On prend la première commande comme référence pour les informations globales du colis (vendeur, client, adresse, etc.).
        const vendeurReference = commandes[0].vendeurId || (commandeReference.vendorsOrders || []).find(sub => sub.colisGroupId === colisGroupId)?.vendeurId || commandeReference.vendeurId;
        const statutExpedition = normaliserStatutExpedition(statutCommande) || 'en attente';

        // 2. Construire les produits à enregistrer dans le modèle Expedition.
        const produitsExpedition = (commandes[0].items || []).map(item => ({
                produit: item.produitId,
                quantite: item.quantite || 1
            }));

        // 3. Préparer les champs dynamiques à mettre à jour ($set).
        // On écrit d'abord le statut, puis la note livreur dans le même payload
        // pour rendre l'ordre de création plus stable dans MongoDB Compass.
        const updatePayload = {
            statut: statutExpedition
        };

        // On n'ajoute la note livreur que si elle existe vraiment.
        if (notesLivreur && notesLivreur.toString().trim() !== '') {
            updatePayload.notesLivreur = notesLivreur;
        }

        // On ne met à jour le livreur que s'il est renseigné.
        if (livreurId) {
            updatePayload.livreur = livreurId;
        }

        // 4. Créer ou mettre à jour le document Expedition.
        const expedition = await Expedition.findOneAndUpdate(
            { colisGroupId },
            {
                // Ces champs ne sont appliqués QUE lors de la CRÉATION du document
                $setOnInsert: {
                    colisGroupId,
                    commandeId: commandeReference._id,
                    sousCommandeId: commandes[0].sousCommandeId || null,
                    vendeur: vendeurReference,
                    client: commandeReference.acheteurId,
                    adresseLivraison: commandeReference.adresseLivraison || null,
                    produits: produitsExpedition,
                    horodatage: {
                        datePreparation: commandeReference.createdAt || new Date(),
                        datePriseEnCharge: null,
                        dateLivraison: null
                    }
                },
                // Seuls les champs évolutifs sont dans le $set.
                // L'ordre des clés ici est conservé autant que possible par l'opération MongoDB.
                $set: updatePayload
            },
            {
                upsert: true,
                returnDocument: 'after', // Remplacement moderne de new: true
                setDefaultsOnInsert: true,
                ...queryOptions
            }
        );

        // 5. Mettre à jour les horodatages spécifiques au workflow.
        const updateHorodatage = {};

        if (statutExpedition === 'prise en charge' && !expedition?.horodatage?.datePriseEnCharge) {
            updateHorodatage['horodatage.datePriseEnCharge'] = new Date();
        }

        if (statutExpedition === 'livrée' && !expedition?.horodatage?.dateLivraison) {
            updateHorodatage['horodatage.dateLivraison'] = new Date();
        }

        if (Object.keys(updateHorodatage).length > 0) {
            await Expedition.updateOne({ _id: expedition._id }, { $set: updateHorodatage }, queryOptions);
        }

        return expedition;
    } catch (error) {
        logger.error(
            'commandes',
            'synchroniser_expedition',
            "Échec de la synchronisation du document d'expédition avec la commande.",
            { colisGroupId, statutCommande: statutExpedition },
            error
        );
        throw error;
    }
};

// =========================================================================
// 1. CRÉER UNE COMMANDE
// =========================================================================
// Ce bloc est le plus important pour la création d’une commande marketplace.
// Il fait 3 choses :
// 1) reçoit les produits du client
// 2) regroupe les produits par vendeur
// 3) crée une Order parent avec plusieurs sous-commandes dans vendorsOrders
//
// Exemple de logique :
// - le client achète 2 produits : un produit du vendeur A et un produit du vendeur B
// - on crée donc 2 sous-commandes distinctes
// - la commande globale contient les totaux globaux
// - chaque sous-commande contient ses produits, son total, son statut, son colis
//
// Ce système est nécessaire car un market-place n’est pas une commande simple
// d’un seul vendeur. Ici, on sépare les responsabilités pour éviter les bugs.
const createOrder = async (req, res, next) => {
    // Valider tout le panier et l'adresse avant de commencer à modifier les stocks.
    const validation = createOrderSchema.safeParse(req.body);
    if (!validation.success) {
        return repondreErreurValidation(res, validation.error);
    }

    const orderData = validation.data;

    try {
        // Le schéma garantit que le panier contient au moins un article valide.
        const articlesToProcess = orderData.articles;

        // 2) Vérification des informations de livraison obligatoire.
        // Sans commune, quartier, avenue ou téléphone, on refuse l’ordre.
        // C’est une sécurité métier : on ne veut pas enregistrer une commande sans adresse valide.
        const adresseLivraison = orderData.adresseLivraison;

        // 3) Regroupement par vendeur.
        // On crée une Map() pour faire un tri :
        // - clé : id du vendeur
        // - valeur : groupe contenant ses produits, son total, son colisGroupId
        //
        // Pourquoi c’est important ?
        // Parce qu’un client peut acheter plusieurs produits de vendeurs différents.
        // La commande globale doit rester unique, mais chaque vendeur doit avoir son propre colis.
        const groupesParVendeur = new Map();
        const normaliserIdVendeur = (vendeurId) => {
            if (vendeurId === undefined || vendeurId === null || vendeurId === '') {
                return 'sans-vendeur';
            }
            return typeof vendeurId === 'string' ? vendeurId : vendeurId.toString();
        };

        const getOrCreateGroupeVendeur = (vendeurId) => {
            const key = normaliserIdVendeur(vendeurId);
            if (!groupesParVendeur.has(key)) {
                groupesParVendeur.set(key, {
                    vendeurId: vendeurId || null,
                    colisGroupId: genererCodeColisPro(),
                    items: [],// Liste des articles pour ce vendeur les accollasde signifie que c'est un tableau vide pour stocker les articles de ce vendeur.
                    sousTotalHT: 0,
                    sousTotalTVA: 0,
                    sousTotalTTC: 0,
                    statutVendeur: 'en attente',
                    livreurAssignationId: null,
                    codeOtp: null
                });
            }
            return groupesParVendeur.get(key);
        };

        // 4) Totaux globaux de la commande parent.
        // Ces variables représentent le montant total de l’achat de l’acheteur,
        // indépendamment de la répartition par vendeur.
        let totalHTGlobal = 0;
        let totalTVAGlobal = 0;
        let totalTTCGlobal = 0;

        // 5) Pour chaque article, on vérifie le stock puis on le place dans le bon groupe vendeur.
        // Ici on gère deux cas :
        // - les produits simples : le stock est un nombre global sur le produit
        // - les produits avec variantes (ex: S/M/L) : le stock est dans Thing.variantes[].stock
        // Le panier envoie la variante sélectionnée dans le champ "taille".
        for (const art of articlesToProcess) {
            const quantite = art.quantite;
            const tailleSelectionnee = art.taille;

            try {
                const produit = await Thing.findById(art.produitId);

                if (!produit) {
                    throw creerErreurCommandePublique(`Produit introuvable : ${art.produitId}`);
                }
                if (produit.estArchive === true) {
                    throw creerErreurCommandePublique(`Le produit "${produit.nom}" n'est plus disponible à la vente.`);
                }

                // Le prix envoyé par le client n’est jamais utilisé : le serveur
                // relit le prix et la devise enregistrés sur le produit.
                const deviseProduit = (produit.devise || 'FC').toString().trim().toUpperCase();
                if (!['FC', 'USD'].includes(deviseProduit)) {
                    throw creerErreurCommandePublique(`Devise non prise en charge pour le produit ${produit._id}.`);
                }

                const prixUnitaire = Number(produit.price ?? produit.prix ?? 0);
                if (!Number.isFinite(prixUnitaire) || prixUnitaire < 0) {
                    throw creerErreurCommandePublique(`Prix invalide pour le produit ${produit._id}.`);
                }

                // Tous les calculs de TVA et les totaux d’une commande sont en FC.
                // Un produit en USD est donc converti avant de séparer le HT et la TVA.
                const prixUnitaireFC = deviseProduit === 'USD'
                    ? prixUnitaire * TAUX_USD_EN_CDF
                    : prixUnitaire;
                const prixUnitaireTTCFC = Number(prixUnitaireFC.toFixed(2));
                const tauxTVA = 0.16;
                const totalTTC = Number((prixUnitaireTTCFC * quantite).toFixed(2));
                const totalHT = Number((totalTTC / (1 + tauxTVA)).toFixed(2));
                const montantTVA = Number((totalTTC - totalHT).toFixed(2));
                const prixUnitaireHT = Number((prixUnitaireTTCFC / (1 + tauxTVA)).toFixed(2));

                // Copie toutes les données du produit avant toute mutation du stock.
                const produitSnapshot = produit.toObject();
                const varianteSnapshot = await decrementerStockProduit(produit, quantite, tailleSelectionnee);

                const vendeurId = produit.vendeurId || produit.userId;
                const groupeVendeur = getOrCreateGroupeVendeur(vendeurId);

                const itemCommande = {
                    produitId: produit._id,
                    produitSnapshot,
                    quantite,
                    taille: varianteSnapshot?.taille || tailleSelectionnee,
                    varianteSnapshot: varianteSnapshot || null,
                    devise: deviseProduit,
                    prixUnitaire,
                    prixUnitaireFC: prixUnitaireTTCFC,
                    deviseCalcul: 'FC',
                    prixUnitaireHT,
                    totalHT,
                    montantTVA,
                    totalTTC
                };

                groupeVendeur.items.push(itemCommande);
                groupeVendeur.sousTotalHT += itemCommande.totalHT;
                groupeVendeur.sousTotalTVA += itemCommande.montantTVA;
                groupeVendeur.sousTotalTTC += itemCommande.totalTTC;

                totalHTGlobal += itemCommande.totalHT;
                totalTVAGlobal += itemCommande.montantTVA;
                totalTTCGlobal += itemCommande.totalTTC;
            } catch (error) {
                // Rollback ciblé : si un article ne peut pas être traité, on remet
                // les stocks déjà déduits pour les produits déjà validés dans cette commande.
                for (const [vendorKey, groupe] of groupesParVendeur.entries()) {
                    for (const item of groupe.items) {
                        const produitEnCours = await Thing.findById(item.produitId);
                        if (produitEnCours) {
                            await restaurerStockProduit(produitEnCours, item.quantite || 1, item.taille || null);
                        }
                    }
                }

                const erreurPublique = error?.exposableAuClient === true;
                if (!erreurPublique) {
                    logger.error(
                        'commandes',
                        'verifier_stock_commande',
                        "Échec de la vérification ou de la réservation du stock d'un article.",
                        {
                            acheteurId: req.auth?.userId,
                            produitId: art.produitId,
                            quantiteDemandee: quantite,
                            nombreGroupesVendeur: groupesParVendeur.size
                        },
                        error
                    );
                }
                return res.status(erreurPublique ? 400 : 500).json({
                    error: erreurPublique
                        ? error.message
                        : 'Impossible de vérifier les articles de la commande pour le moment.'
                });
            }
        }

        // 6) Création de la commande parent.
        // On ne met qu’une seule commande globale pour l’acheteur,
        // mais on stocke dans vendorsOrders autant de sous-commandes qu’il y a de vendeurs.
        //
        // Cela donne un schéma cohérent :
        // Commande parent = facture globale + achat global
        // vendorsOrders = détail fournisseur par fournisseur
        const parentOrder = new Order({
            // La clé est validée et récupérée depuis l’en-tête X-Idempotency-Key
            // par le middleware. La valeur du corps de la requête est ignorée.
            idempotencyKey: req.idempotencyKey,
            acheteurId: req.auth.userId,
            vendorsOrders: Array.from(groupesParVendeur.values()).map(groupe => ({
                vendeurId: groupe.vendeurId,
                colisGroupId: groupe.colisGroupId,
                items: groupe.items,
                statutVendeur: 'en attente',
                livreurAssignationId: null,
                codeOtp: null,
                subTotalHT: Number(groupe.sousTotalHT.toFixed(2)),
                subTotalTVA: Number(groupe.sousTotalTVA.toFixed(2)),
                subTotalTTC: Number(groupe.sousTotalTTC.toFixed(2))
            })),
            totalHTGlobal: Number(totalHTGlobal.toFixed(2)),
            totalTVAGlobal: Number(totalTVAGlobal.toFixed(2)),
            totalTTCGlobal: Number(totalTTCGlobal.toFixed(2)),
            adresseLivraison: {
                commune: adresseLivraison.commune,
                quartier: adresseLivraison.quartier,
                avenue: adresseLivraison.avenue,
                reference: adresseLivraison.reference || '',
                numeroParcelle: adresseLivraison.numeroParcelle || '',
                telephone: adresseLivraison.telephone,
                latitude: adresseLivraison.latitude ?? null,
                longitude: adresseLivraison.longitude ?? null
            }
        });

        const savedOrder = await parentOrder.save();

        // 7) Après la création de la commande parent, on synchronise les colis de chaque vendeur
        // pour créer ou mettre à jour le document Expedition.
        const groupesColis = (savedOrder.vendorsOrders || [])
            .map(groupe => groupe.colisGroupId)
            .filter(Boolean);
        for (const groupeColis of groupesColis) {
            await synchroniserExpeditionDepuisColis({
                colisGroupId: groupeColis,
                statutCommande: 'en attente'
            });
        }

        return res.status(201).json({
            message: 'Commande enregistrée avec succès.'
        });

    } catch (error) {
        logger.error(
            'commandes',
            'creer_commande',
            "Échec de l'enregistrement de la commande ou de la synchronisation de ses colis.",
            {
                acheteurId: req.auth?.userId,
                nombreArticles: orderData.articles.length,
                cleIdempotencePresente: Boolean(req.idempotencyKey)
            },
            error
        );
        return res.status(500).json({ error: 'Erreur lors de la validation de la commande.' });
    }
};


// =========================================================================
// 2. RÉCUPÉRER LES COMMANDES REGROUPÉES PAR COLIS (Action du vendeur)
// =========================================================================
// Ce bloc sert au vendeur connecté.
// Il va chercher uniquement les sous-commandes qui lui appartiennent,
// puis les regroupe par colisGroupId pour que le vendeur voie un colis cohérent.
//
// Exemple : un vendeur A a 3 produits dans 2 colis différents.
// Cette fonction renverra seulement ces 2 colis, pas ceux des autres vendeurs.
const getVendeurOrders = async (req, res) => {
    const userId = req.auth?.userId;
    if (!mongoose.isObjectIdOrHexString(userId)) {
        return res.status(401).json({ error: "Identifiant de l'utilisateur authentifié invalide." });
    }

    try {
        const orders = await Order.find({ 'vendorsOrders.vendeurId': userId })
            .populate('acheteurId', 'nom email prenom')
            .sort({ createdAt: -1 });

        const colisRegroupes = {};

        for (const parentOrder of orders) {
            const sousCommandesVendeur = (parentOrder.vendorsOrders || []).filter(sub => sub.vendeurId && sub.vendeurId.toString() === userId.toString());

            for (const sousCommande of sousCommandesVendeur) {
                const idGroupe = sousCommande.colisGroupId || `SANS-COLIS-${parentOrder._id}`;

                if (!colisRegroupes[idGroupe]) {
                    const dateConfirmationVendeur = sousCommande.remiseRamassage?.vendeurConfirmeLe
                        ? new Date(sousCommande.remiseRamassage.vendeurConfirmeLe)
                        : null;
                    const maintenant = Date.now();
                    colisRegroupes[idGroupe] = {
                        colisGroupId: idGroupe,
                        statutGlobal: '',
                        statutVendeur: sousCommande.statutVendeur,
                        vendeurAConfirmeRemise: Boolean(dateConfirmationVendeur
                            && maintenant >= dateConfirmationVendeur.getTime()
                            && maintenant - dateConfirmationVendeur.getTime() <= CONFIRMATION_REMISE_VALIDITY_MS),
                        dateCommande: parentOrder.createdAt,
                        acheteur: parentOrder.acheteurId,
                        articles: []
                    };
                }

                for (const item of sousCommande.items || []) {
                    colisRegroupes[idGroupe].articles.push({
                        orderId: parentOrder._id,
                        // Ces deux identifiants permettent au frontend de
                        // cibler précisément un article lors d'une annulation.
                        itemId: item._id,
                        colisGroupId: idGroupe,
                        // Le détail produit vient de la copie figée à la création de la commande.
                        produitInfo: item.produitSnapshot,
                        quantite: item.quantite,
                        taille: item.taille,
                        devise: item.devise || 'FC',
                        prixUnitaire: item.prixUnitaire,
                        prixUnitaireFC: item.prixUnitaireFC,
                        deviseCalcul: item.deviseCalcul || 'FC',
                        statutIndividuel: item.statut || sousCommande.statutVendeur,
                        totalTTC: item.totalTTC,
                        totalHT: item.totalHT,
                        montantTVA: item.montantTVA
                    });
                }
            }
        }

        Object.values(colisRegroupes).forEach(colis => {
            colis.statutGlobal = calculerStatutGlobalDepuisArticles(colis.articles);
        });

        return res.status(200).json(Object.values(colisRegroupes));

    } catch (error) {
        logger.error(
            'commandes',
            'recuperer_colis_vendeur',
            'Échec de la récupération et du regroupement des colis du vendeur.',
            { vendeurId: userId },
            error
        );
        return res.status(400).json({ error: "Erreur lors de la récupération des colis vendeur." });
    }
};

const repondreErreurRemise = async (session, res, status, error) => {
    if (session.inTransaction()) {
        await session.abortTransaction();
    }
    return res.status(status).json({ error });
};

const validerParametresRemise = (req, res) => {
    const validation = remiseRamassageParamsSchema.safeParse(req.params);
    if (!validation.success) {
        repondreErreurValidation(res, validation.error);
        return null;
    }
    return validation.data;
};

// Le code est généré à la demande du vendeur assigné et ne lui est retourné qu'en clair pour être montré au livreur.
const genererCodeRamassageParVendeur = async (req, res) => {
    const params = validerParametresRemise(req, res);
    if (!params) return;
    if (req.auth?.role !== 'vendeur' || !mongoose.isObjectIdOrHexString(req.auth?.userId)) {
        return res.status(403).json({ error: "Seul le vendeur connecté peut générer le code de remise." });
    }

    const session = await mongoose.startSession();
    try {
        session.startTransaction();
        const parentOrder = await Order.findOne({ 'vendorsOrders.colisGroupId': params.colisGroupId }).session(session);
        if (!parentOrder) {
            return await repondreErreurRemise(session, res, 404, "Aucun colis correspondant trouvé.");
        }

        const sousCommande = (parentOrder.vendorsOrders || []).find(sub => sub.colisGroupId === params.colisGroupId);
        if (!sousCommande) {
            return await repondreErreurRemise(session, res, 404, "Sous-commande introuvable pour ce colis.");
        }
        if (sousCommande.vendeurId?.toString() !== req.auth.userId.toString()) {
            return await repondreErreurRemise(session, res, 403, "Vous n'êtes pas le vendeur de ce colis.");
        }
        if (sousCommande.statutVendeur !== 'attribuée a un livreur' || !sousCommande.livreurAssignationId) {
            return await repondreErreurRemise(session, res, 409, "Ce colis n'est pas en attente de remise à un livreur.");
        }

        const maintenant = new Date();
        const remise = sousCommande.remiseRamassage || (sousCommande.remiseRamassage = {});
        const dateConfirmationVendeur = remise.vendeurConfirmeLe ? new Date(remise.vendeurConfirmeLe) : null;
        const confirmationEncoreValide = dateConfirmationVendeur
            && remise.vendeurConfirmePar?.toString() === req.auth.userId.toString()
            && maintenant.getTime() >= dateConfirmationVendeur.getTime()
            && maintenant.getTime() - dateConfirmationVendeur.getTime() <= CONFIRMATION_REMISE_VALIDITY_MS;

        const verrouilleJusqua = remise.verrouilleJusqua ? new Date(remise.verrouilleJusqua) : null;
        if (verrouilleJusqua && verrouilleJusqua > maintenant) {
            return await repondreErreurRemise(session, res, 429, "Trop de codes incorrects. Réessayez dans cinq minutes.");
        }

        const expirationCode = remise.codeExpireLe ? new Date(remise.codeExpireLe) : null;
        const codeEncoreValide = remise.codeChiffre && expirationCode && expirationCode > maintenant && confirmationEncoreValide;
        let codeRamassage;
        if (codeEncoreValide) {
            codeRamassage = dechiffrerCodeOtp(remise.codeChiffre);
        } else {
            codeRamassage = genererCodeOtp();
            remise.codeChiffre = chiffrerCodeOtp(codeRamassage);
            remise.codeExpireLe = new Date(maintenant.getTime() + CODE_RAMASSAGE_VALIDITY_MS);
            remise.tentativesEchouees = 0;
            remise.verrouilleJusqua = null;
            remise.vendeurConfirmePar = null;
            remise.vendeurConfirmeLe = null;
            remise.livreurConfirmePar = null;
            remise.livreurConfirmeLe = null;
            remise.vendeurConfirmePar = req.auth.userId;
            remise.vendeurConfirmeLe = maintenant;
        }

        await parentOrder.save({ session });
        await session.commitTransaction();
        return res.status(200).json({
            codeRamassage,
            expireLe: remise.codeExpireLe
        });
    } catch (error) {
        if (session.inTransaction()) await session.abortTransaction();
        logger.error(
            'commandes',
            'generer_code_remise_vendeur',
            'Échec de la génération ou de la sauvegarde du code de remise vendeur.',
            { colisGroupId: params.colisGroupId, vendeurId: req.auth?.userId },
            error
        );
        return res.status(500).json({ error: "Impossible de générer le code de remise." });
    } finally {
        session.endSession();
    }
};

// Le livreur doit saisir le code actif du vendeur ; une validation réussie consomme le code et fait évoluer le statut.
const confirmerRemiseParLivreur = async (req, res) => {
    const params = validerParametresRemise(req, res);
    if (!params) return;
    const bodyValidation = confirmerRemiseRamassageBodySchema.safeParse(req.body);
    if (!bodyValidation.success) {
        return repondreErreurValidation(res, bodyValidation.error);
    }
    if (req.auth?.role !== 'livreur' || !mongoose.isObjectIdOrHexString(req.auth?.userId)) {
        return res.status(403).json({ error: "Seul le livreur connecté peut confirmer la réception." });
    }

    const session = await mongoose.startSession();
    try {
        session.startTransaction();
        const parentOrder = await Order.findOne({ 'vendorsOrders.colisGroupId': params.colisGroupId }).session(session);
        if (!parentOrder) {
            return await repondreErreurRemise(session, res, 404, "Aucun colis correspondant trouvé.");
        }

        const sousCommande = (parentOrder.vendorsOrders || []).find(sub => sub.colisGroupId === params.colisGroupId);
        if (!sousCommande) {
            return await repondreErreurRemise(session, res, 404, "Sous-commande introuvable pour ce colis.");
        }
        if (sousCommande.statutVendeur !== 'attribuée a un livreur'
            || sousCommande.livreurAssignationId?.toString() !== req.auth.userId.toString()) {
            return await repondreErreurRemise(session, res, 409, "Ce colis n'est pas attribué à votre compte ou n'est plus en attente de remise.");
        }

        const maintenant = new Date();
        const remise = sousCommande.remiseRamassage || (sousCommande.remiseRamassage = {});
        const dateConfirmationVendeur = remise.vendeurConfirmeLe ? new Date(remise.vendeurConfirmeLe) : null;
        const confirmationEncoreValide = dateConfirmationVendeur
            && maintenant.getTime() >= dateConfirmationVendeur.getTime()
            && maintenant.getTime() - dateConfirmationVendeur.getTime() <= CONFIRMATION_REMISE_VALIDITY_MS;
        if (!confirmationEncoreValide
            || remise.vendeurConfirmePar?.toString() !== sousCommande.vendeurId?.toString()) {
            return await repondreErreurRemise(session, res, 409, "Le vendeur doit d'abord générer et vous communiquer le code de remise.");
        }

        const verrouilleJusqua = remise.verrouilleJusqua ? new Date(remise.verrouilleJusqua) : null;
        if (verrouilleJusqua && verrouilleJusqua > maintenant) {
            return await repondreErreurRemise(session, res, 429, "Trop de codes incorrects. Réessayez dans cinq minutes.");
        }

        const expirationCode = remise.codeExpireLe ? new Date(remise.codeExpireLe) : null;
        if (!remise.codeChiffre || !expirationCode || expirationCode <= maintenant) {
            return await repondreErreurRemise(session, res, 410, "Le code de remise a expiré. Demandez au vendeur d'en générer un nouveau.");
        }

        if (!comparerCodeOtp(bodyValidation.data.codeRamassage, remise.codeChiffre)) {
            const tentative = calculerProchaineTentativeOtp(remise.tentativesEchouees, verrouilleJusqua, maintenant);
            remise.tentativesEchouees = tentative.nombreEchecs;
            remise.verrouilleJusqua = tentative.verrouilleJusqua;
            await parentOrder.save({ session });
            await session.commitTransaction();
            return res.status(tentative.seuilAtteint ? 429 : 400).json({
                error: tentative.seuilAtteint ? "Trop de codes incorrects. Réessayez dans cinq minutes." : "Code de remise incorrect."
            });
        }

        // Le vendeur a attesté la remise en générant le code ; le livreur la termine en saisissant ce code.
        remise.codeChiffre = null;
        remise.codeExpireLe = null;
        remise.tentativesEchouees = 0;
        remise.verrouilleJusqua = null;
        remise.livreurConfirmePar = req.auth.userId;
        remise.livreurConfirmeLe = maintenant;
        sousCommande.statutVendeur = 'prise en charge';
        sousCommande.codeOtp = chiffrerCodeOtp(genererCodeOtp());
        sousCommande.codeOtpExpiresAt = new Date(maintenant.getTime() + OTP_VALIDITY_MS);
        sousCommande.codeOtpFailedAttempts = 0;
        sousCommande.codeOtpLockedUntil = null;
        sousCommande.codeOtpRegenerationCount = 0;

        await parentOrder.save({ session });
        await synchroniserExpeditionDepuisColis({
            colisGroupId: params.colisGroupId,
            statutCommande: 'prise en charge',
            livreurId: req.auth.userId,
            session
        });
        await session.commitTransaction();
        return res.status(200).json({ message: "Prise en charge confirmée par le vendeur et le livreur." });
    } catch (error) {
        if (session.inTransaction()) await session.abortTransaction();
        logger.error(
            'commandes',
            'confirmer_remise_livreur',
            'Échec de la confirmation de remise du colis par le livreur.',
            { colisGroupId: params.colisGroupId, livreurId: req.auth?.userId },
            error
        );
        return res.status(500).json({ error: "Impossible de confirmer la réception du colis." });
    } finally {
        session.endSession();
    }
};

// Renouvelle le code de livraison uniquement pour l'acheteur propriétaire,
// après expiration, et sans jamais renouveler deux fois un code encore actif.
const renouvelerCodeOtpLivraison = async (req, res) => {
    const params = validerParametresRemise(req, res);
    if (!params) return;

    if (req.auth?.role !== 'acheteur' || !mongoose.isObjectIdOrHexString(req.auth?.userId)) {
        return res.status(403).json({ error: "Seul l'acheteur de la commande peut renouveler ce code." });
    }

    let session;
    try {
        session = await mongoose.startSession();
        session.startTransaction();

        const parentOrder = await Order.findOne({
            'vendorsOrders.colisGroupId': params.colisGroupId
        }).session(session);

        if (!parentOrder) {
            return await repondreErreurOtpLivraison(session, res, 404, 'Colis introuvable.');
        }

        const sousCommande = (parentOrder.vendorsOrders || [])
            .find(sub => sub.colisGroupId === params.colisGroupId);
        if (!sousCommande) {
            return await repondreErreurOtpLivraison(session, res, 404, 'Colis introuvable.');
        }

        if (parentOrder.acheteurId?.toString() !== req.auth.userId.toString()) {
            return await repondreErreurOtpLivraison(session, res, 403, "Vous n'êtes pas autorisé à renouveler ce code.");
        }

        if (normaliserStatutWorkflow(sousCommande.statutVendeur) !== 'prise en charge') {
            return await repondreErreurOtpLivraison(
                session,
                res,
                409,
                'Le code ne peut être renouvelé que pour un colis pris en charge et non livré.'
            );
        }

        const maintenant = new Date();
        const expirationCode = obtenirExpirationOtp(sousCommande);
        const codeActif = Boolean(sousCommande.codeOtp && expirationCode && expirationCode > maintenant);

        // Une répétition réseau après un renouvellement réussi ne crée pas un
        // second code : le client peut recharger son historique pour le revoir.
        if (codeActif) {
            await session.commitTransaction();
            return res.status(200).json({
                message: 'Un code de livraison est déjà valide. Actualisez votre historique pour le consulter.'
            });
        }

        const renouvellementsEffectues = Number(sousCommande.codeOtpRegenerationCount || 0);
        if (renouvellementsEffectues >= OTP_LIVRAISON_MAX_REGENERATIONS) {
            return await repondreErreurOtpLivraison(
                session,
                res,
                429,
                'La limite de renouvellements est atteinte. Contactez le service client.'
            );
        }

        // Le même code sécurisé est généré et chiffré que lors de la prise en charge.
        sousCommande.codeOtp = chiffrerCodeOtp(genererCodeOtp());
        sousCommande.codeOtpExpiresAt = new Date(maintenant.getTime() + OTP_VALIDITY_MS);
        sousCommande.codeOtpFailedAttempts = 0;
        sousCommande.codeOtpLockedUntil = null;
        sousCommande.codeOtpRegenerationCount = renouvellementsEffectues + 1;

        await parentOrder.save({ session });
        await session.commitTransaction();
        return res.status(200).json({
            message: 'Un nouveau code de livraison a été généré. Actualisez votre historique pour le consulter.'
        });
    } catch (error) {
        if (session?.inTransaction()) {
            await session.abortTransaction();
        }
        logger.error(
            'commandes',
            'renouveler_otp_livraison',
            'Échec du renouvellement ou de la sauvegarde du code OTP de livraison.',
            { colisGroupId: params.colisGroupId, acheteurId: req.auth?.userId },
            error
        );
        return res.status(500).json({ error: 'Impossible de renouveler le code de livraison pour le moment.' });
    } finally {
        if (session) {
            await session.endSession();
        }
    }
};

const repondreErreurOtpLivraison = async (session, res, status, error) => {
    if (session.inTransaction()) {
        await session.abortTransaction();
    }
    return res.status(status).json({ error });
};


// =========================================================================
// 3. METTRE À JOUR LE STATUT D’UN COLIS
// =========================================================================
// Cette fonction est cruciale pour le workflow logistique.
// Elle vérifie :
// - qui est connecté
// - quel est son rôle (vendeur, livreur, admin)
// - si l’action est autorisée
// - si le colis existe
// - si le livreur est bien assigné au bon colis
// - si le code OTP est valide pour la livraison
//
// C’est une zone sensible, donc on protège l’accès avec des conditions strictes.
const updateColisStatut = async (req, res, next) => {
    // Rejeter les paramètres et le statut invalides avant d'ouvrir une session MongoDB.
    const paramsValidation = updateColisStatutParamsSchema.safeParse(req.params);
    if (!paramsValidation.success) {
        return repondreErreurValidation(res, paramsValidation.error);
    }

    const bodyValidation = updateColisStatutBodySchema.safeParse(req.body);
    if (!bodyValidation.success) {
        return repondreErreurValidation(res, bodyValidation.error);
    }

    const { colisGroupId } = paramsValidation.data;
    const { statut: nouveauStatut, notesLivreur = '', codeOtp, otpLivraison } = bodyValidation.data;
    const idUtilisateurConnecte = req.auth?.userId;
    const roleUtilisateur = req.auth?.role;
    const statutNorm = normaliserStatutWorkflow(nouveauStatut);
    const estLivreur = roleUtilisateur === 'livreur' || roleUtilisateur === 'admin';
    const idUtilisateurConnecteString = idUtilisateurConnecte?.toString();

    if (statutNorm === 'en cours') {
        if (roleUtilisateur !== 'vendeur') {
            return res.status(403).json({ error: "🛑 Sécurité : Seul le vendeur du colis peut le passer au statut 'en cours'." });
        }
    }

    if (statutNorm === 'pret pour ramassage') {
        if (roleUtilisateur !== 'vendeur') {
            return res.status(403).json({ error: "🛑 Sécurité : Seul le vendeur du colis peut le passer au statut 'Prêt pour ramassage'." });
        }
    }

    if (statutNorm === 'prise en charge') {
        return res.status(409).json({ error: "La prise en charge doit être confirmée par le vendeur et le livreur via le processus de remise." });
    }

    if (normaliserStatutWorkflow(nouveauStatut) === 'attribuee a un livreur') {
        return res.status(409).json({ error: "L'attribution du colis est gérée par le processus de réservation des livreurs." });
    }

    if (statutNorm === 'echec de livraison') {
        if (!estLivreur) {
            return res.status(403).json({ error: "🛑 Sécurité : Seul un livreur peut passer un colis au statut 'échec de livraison'." });
        }
    }

    const session = await mongoose.startSession();
    try {
        session.startTransaction();

        const parentOrder = await Order.findOne({ 'vendorsOrders.colisGroupId': colisGroupId }).session(session);
        if (!parentOrder) {
            await session.abortTransaction();
            session.endSession();
            return res.status(404).json({ error: "Aucun colis correspondant trouvé." });
        }

        const sousCommande = (parentOrder.vendorsOrders || []).find(sub => sub.colisGroupId === colisGroupId);
        if (!sousCommande) {
            await session.abortTransaction();
            session.endSession();
            return res.status(404).json({ error: "Sous-commande introuvable pour ce colis." });
        }

        // Le rôle vendeur ne suffit pas à autoriser la modification : il faut
        // aussi que le vendeur connecté soit propriétaire de ce colis précis.
        if (roleUtilisateur === 'vendeur'
            && sousCommande.vendeurId?.toString() !== idUtilisateurConnecteString) {
            await session.abortTransaction();
            session.endSession();
            return res.status(403).json({ error: "Vous n'êtes pas autorisé à modifier ce colis." });
        }

        if (roleUtilisateur === 'vendeur') {
            const statutActuel = normaliserStatutWorkflow(sousCommande.statutVendeur);
            const statutDemande = normaliserStatutWorkflow(nouveauStatut);
            const progressionVendeurValide = statutDemande === 'en cours'
                ? ['en attente', 'en cours'].includes(statutActuel)
                : statutDemande === 'pret pour ramassage'
                    ? ['en cours', 'pret pour ramassage'].includes(statutActuel)
                    : true;
            if (!progressionVendeurValide) {
                await session.abortTransaction();
                session.endSession();
                return res.status(409).json({ error: "Cette transition n'est pas permise depuis le statut actuel du colis." });
            }
        }

        const expedition = await Expedition.findOne({ colisGroupId }).session(session);
        const estPassageALivree = ['livree', 'livreee', 'livre'].includes(statutNorm);
        const statutLivree = estPassageALivree;
        const statutEchec = statutNorm === 'echec de livraison';
        const codeOtpColis = sousCommande.codeOtp || null; // Conserve le code protégé associé à cette sous-commande.
        const maintenant = new Date(); // Fixe l’heure utilisée pour l’expiration et le verrouillage de cette requête.
        const expirationCodeOtp = obtenirExpirationOtp(sousCommande); // Lit uniquement l’expiration enregistrée avec le code courant.

        if (estPassageALivree && !estLivreur) { // Refuse les rôles non livreurs avant tout contrôle d’affectation ou d’OTP.
            await session.abortTransaction(); // Annule la transaction avant de refuser la requête.
            session.endSession(); // Libère la session MongoDB avant de répondre.
            return res.status(403).json({ error: "🛑 Sécurité : Seul un livreur peut passer un colis au statut 'livrée'." }); // Signale le rôle insuffisant sans examiner le code.
        } // Termine le contrôle du rôle avant toute comparaison OTP.

        if (statutLivree || statutEchec) {
            const livreurDejaAffectue = expedition?.livreur?.toString();
            const estAssigneAuBonLivreur = Boolean(livreurDejaAffectue && livreurDejaAffectue === idUtilisateurConnecteString);
            const ordreEstAssigneAuBonLivreur = sousCommande.livreurAssignationId?.toString() === idUtilisateurConnecteString;

            if (sousCommande.statutVendeur !== 'prise en charge') {
                await session.abortTransaction();
                session.endSession();
                return res.status(409).json({ error: "Le colis doit être confirmé comme pris en charge avant cette action." });
            }

            if (!estAssigneAuBonLivreur || !ordreEstAssigneAuBonLivreur) {
                await session.abortTransaction();
                session.endSession();
                return res.status(409).json({ error: "Ce colis n’est plus attribué à votre compte." });
            }
        }

        if (estPassageALivree) { // Vérifie le rôle et le code uniquement après avoir confirmé l’affectation du livreur.
            const otpEnvoyeParLivreur = codeOtp || otpLivraison || ''; // Récupère le code fourni sous l’un des deux noms acceptés.
            const verrouillageOtp = sousCommande.codeOtpLockedUntil ? new Date(sousCommande.codeOtpLockedUntil) : null; // Lit le verrouillage éventuel du code.
            if (verrouillageOtp && verrouillageOtp > maintenant) { // Bloque les essais pendant les cinq minutes prévues.
                await session.abortTransaction(); // Annule la transaction avant le refus.
                session.endSession(); // Ferme la session MongoDB.
                return res.status(429).json({ error: "Trop de codes incorrects. Réessayez dans cinq minutes." }); // Signale le blocage temporaire sans révéler le code.
            } // Termine le contrôle du verrouillage.

            if (!codeOtpColis || !expirationCodeOtp || expirationCodeOtp <= maintenant) { // Refuse les codes absents, sans date fiable ou expirés.
                await session.abortTransaction(); // Annule la transaction avant le refus.
                session.endSession(); // Ferme la session MongoDB.
                return res.status(410).json({ error: "Le code de livraison a expiré. Demandez un nouveau code au livreur." }); // Indique que le code doit être renouvelé.
            } // Termine le contrôle de validité temporelle.

            if (!otpEnvoyeParLivreur || !comparerCodeOtp(otpEnvoyeParLivreur, codeOtpColis)) { // Compare le code en temps constant après les contrôles d’accès.
                const tentativeOtp = calculerProchaineTentativeOtp(sousCommande.codeOtpFailedAttempts, verrouillageOtp, maintenant); // Calcule le compteur et le blocage éventuel.
                sousCommande.codeOtpFailedAttempts = tentativeOtp.nombreEchecs; // Persiste le nombre d’échecs dans la sous-commande.
                sousCommande.codeOtpLockedUntil = tentativeOtp.verrouilleJusqua; // Persiste le blocage temporaire si le seuil est atteint.
                await parentOrder.save({ session }); // Enregistre les échecs et le chiffrement dans la transaction courante.
                await session.commitTransaction(); // Valide les tentatives même si le code fourni est incorrect.
                session.endSession(); // Libère la session après la validation du compteur.
                return res.status(tentativeOtp.seuilAtteint ? 429 : 400).json({ error: tentativeOtp.seuilAtteint ? "Trop de codes incorrects. Réessayez dans cinq minutes." : "Code de livraison incorrect." }); // Répond sans révéler le code attendu.
            } // Termine le traitement d’un code invalide.
        } // Termine la vérification du code lors d’une livraison.

        const updatePayload = { 'vendorsOrders.$[elem].statutVendeur': nouveauStatut };

        if (statutLivree) {
            updatePayload['vendorsOrders.$[elem].codeOtp'] = null;
            updatePayload['vendorsOrders.$[elem].codeOtpExpiresAt'] = null; // Supprime l’expiration avec le code consommé.
            updatePayload['vendorsOrders.$[elem].codeOtpFailedAttempts'] = 0; // Efface le compteur après la livraison confirmée.
            updatePayload['vendorsOrders.$[elem].codeOtpLockedUntil'] = null; // Efface le verrouillage après la livraison confirmée.
        }

        const result = await Order.updateOne(
            { _id: parentOrder._id, 'vendorsOrders.colisGroupId': colisGroupId },
            { $set: updatePayload },
            {
                arrayFilters: [{ 'elem.colisGroupId': colisGroupId }],
                session
            }
        );

        if (result.matchedCount === 0) {
            await session.abortTransaction();
            session.endSession();
            return res.status(409).json({ error: "Ce colis a déjà été attribué à un autre livreur." });
        }

        await synchroniserExpeditionDepuisColis({
            colisGroupId,
            statutCommande: nouveauStatut,
            livreurId: estLivreur ? idUtilisateurConnecte : null,
            notesLivreur,
            session
        });

        await session.commitTransaction();
        session.endSession();

        res.status(200).json({ message: `Le colis complet est passé au statut : ${nouveauStatut} !` });
    } catch (error) {
        if (session.inTransaction()) {
            await session.abortTransaction();
        }
        session.endSession();
        logger.error(
            'commandes',
            'modifier_statut_colis',
            "Échec de la mise à jour du statut du colis ou de sa synchronisation d'expédition.",
            {
                colisGroupId,
                statutDemande: nouveauStatut,
                utilisateurId: idUtilisateurConnecte,
                roleUtilisateur
            },
            error
        );
        res.status(500).json({ error: 'Impossible de mettre à jour le statut du colis.' });
    }
};


// Compatibilité pour les commandes mono-colis : le statut est toujours modifié
// au niveau de la sous-commande vendeur.
const updateStatut = async (req, res, next) => {
    // Valider la commande et le payload avant de rechercher la commande en base.
    const paramsValidation = updateStatutParamsSchema.safeParse(req.params);
    if (!paramsValidation.success) {
        return repondreErreurValidation(res, paramsValidation.error);
    }

    const bodyValidation = updateStatutBodySchema.safeParse(req.body);
    if (!bodyValidation.success) {
        return repondreErreurValidation(res, bodyValidation.error);
    }

    try {
        const commande = await Order.findById(paramsValidation.data.id).select('vendorsOrders.colisGroupId');
        if (!commande) {
            return res.status(404).json({ error: 'Commande introuvable.' });
        }

        const sousCommandes = commande.vendorsOrders || [];
        const colisGroupId = bodyValidation.data.colisGroupId
            || (sousCommandes.length === 1 ? sousCommandes[0].colisGroupId : null);

        if (!colisGroupId || !sousCommandes.some(sousCommande => sousCommande.colisGroupId === colisGroupId)) {
            return res.status(400).json({
                error: 'Un colisGroupId valide est obligatoire pour modifier le statut du colis.'
            });
        }

        req.params.colisGroupId = colisGroupId;
        req.body = bodyValidation.data;
        return await updateColisStatut(req, res, next);
    } catch (error) {
        logger.error(
            'commandes',
            'modifier_statut_commande',
            "Échec du traitement de la demande de mise à jour du statut de commande.",
            {
                commandeId: paramsValidation.data.id,
                colisGroupId: bodyValidation.data.colisGroupId,
                utilisateurId: req.auth?.userId,
                roleUtilisateur: req.auth?.role
            },
            error
        );
        return res.status(500).json({ error: 'Impossible de mettre à jour le statut de la commande.' });
    }
};

// =========================================================================
// 5. AFFICHAGE DES ACHATS CLIENT
// =========================================================================
// Cette fonction sert à l’acheteur connecté pour voir toutes ses commandes.
// Elle ne renvoie pas les sous-commandes de vente, uniquement les commandes de son compte.
const getAcheteurOrders = async (req, res) => {
    const userId = req.auth?.userId;
    if (!mongoose.isObjectIdOrHexString(userId)) {
        return res.status(401).json({ error: "Identifiant de l'utilisateur authentifié invalide." });
    }

    try {
        const orders = await Order.find({ acheteurId: userId })
            // Le nom de boutique est affiché dans l’en-tête de chaque colis vendeur.
            .populate({
                path: 'vendorsOrders.vendeurId',
                select: 'nom prenom boutique.nomBoutique'
            })
            .sort({ createdAt: -1 });

        const colisEnEchec = [...new Set(orders.flatMap(commande =>
            (commande.vendorsOrders || [])
                .filter(sousCommande => normaliserStatutWorkflow(sousCommande.statutVendeur) === 'echec de livraison')
                .map(sousCommande => sousCommande.colisGroupId)
                .filter(Boolean)
        ))];
        const notesLivreurParColis = new Map();
        if (colisEnEchec.length > 0) {
            const expeditionsEnEchec = await Expedition.find({ colisGroupId: { $in: colisEnEchec } })
                .select('colisGroupId notesLivreur')
                .lean();
            expeditionsEnEchec.forEach(expedition => {
                if (expedition.notesLivreur) {
                    notesLivreurParColis.set(expedition.colisGroupId, expedition.notesLivreur);
                }
            });
        }

        const maintenantOtp = new Date(); // Utilise une seule heure de référence pour toutes les commandes de la réponse.
        const commandesPourReponse = []; // Prépare une réponse contenant les OTP déchiffrés uniquement pour l’acheteur connecté.
        for (const commande of orders) { // Traite chaque commande appartenant à l’acheteur authentifié.
            const commandePourReponse = commande.toObject(); // Crée un objet de réponse indépendant du document Mongoose.
            delete commandePourReponse.idempotencyKey;
            delete commandePourReponse.acheteurId;
            delete commandePourReponse.adresseLivraison;
            delete commandePourReponse.__v;
            let commandeModifiee = false; // Suit les migrations ou expirations à enregistrer pour cette commande.
            const sousCommandes = commande.vendorsOrders || []; // Récupère les colis vendeur attachés à cette commande.
            for (let index = 0; index < sousCommandes.length; index += 1) { // Parcourt chaque colis sans exposer les données d’un autre acheteur.
                const sousCommande = sousCommandes[index]; // Récupère le document Mongoose du colis.
                const sousCommandePourReponse = commandePourReponse.vendorsOrders[index]; // Récupère son objet destiné au client.
                for (let itemIndex = 0; itemIndex < (sousCommande.items || []).length; itemIndex += 1) {
                    const article = sousCommande.items[itemIndex];
                    const articlePourReponse = sousCommandePourReponse.items[itemIndex];
                    // Le frontend reçoit le snapshot sous le champ produitId qu'il utilise déjà comme objet produit.
                    articlePourReponse.produitId = article.produitSnapshot;
                    delete articlePourReponse.produitSnapshot;
                }
                if (normaliserStatutWorkflow(sousCommande.statutVendeur) === 'echec de livraison') {
                    sousCommandePourReponse.notesLivreur = notesLivreurParColis.get(sousCommande.colisGroupId) || '';
                }
                delete sousCommandePourReponse.remiseRamassage; // Le code et les contrôles internes de remise ne sont pas destinés au client.
                delete sousCommandePourReponse.livreurAssignationId;
                delete sousCommandePourReponse.codeOtpExpiresAt; // N’expose pas la date interne d’expiration du code.
                delete sousCommandePourReponse.codeOtpFailedAttempts; // N’expose pas le compteur interne d’échecs.
                delete sousCommandePourReponse.codeOtpLockedUntil; // N’expose pas la durée interne de blocage.
                delete sousCommandePourReponse.codeOtpRegenerationCount; // Ne révèle pas la limite interne de renouvellements.
                if (!sousCommande.codeOtp) { // Ignore les colis sans code de livraison actif.
                    continue; // Passe au colis suivant sans modifier son contenu.
                } // Termine le contrôle des OTP absents.
                const expirationOtp = obtenirExpirationOtp(sousCommande); // Lit uniquement l’expiration enregistrée avec ce code.
                if (!expirationOtp || expirationOtp <= maintenantOtp) { // Masque et invalide tout OTP expiré ou sans date fiable.
                    sousCommandePourReponse.codeOtp = null; // Empêche l’interface client d’afficher un code périmé.
                    sousCommande.codeOtp = null; // Supprime le code périmé de la base de données.
                    sousCommande.codeOtpExpiresAt = null; // Efface l’expiration qui ne protège plus aucun code.
                    sousCommande.codeOtpFailedAttempts = 0; // Réinitialise les tentatives de l’ancien code.
                    sousCommande.codeOtpLockedUntil = null; // Efface le blocage associé à l’ancien code.
                    commandeModifiee = true; // Marque la commande pour persister l’invalidation.
                    continue; // Ne déchiffre ni ne renvoie un code expiré.
                } // Termine le traitement des OTP expirés.
                sousCommandePourReponse.codeOtp = dechiffrerCodeOtp(sousCommande.codeOtp); // Déchiffre le code uniquement pour l’acheteur propriétaire de la commande.
            } // Termine le traitement des colis de cette commande.
            if (commandeModifiee) { // Enregistre uniquement les commandes dont un OTP a été migré ou invalidé.
                await commande.save(); // Persiste la protection des OTP sans changer leur affichage côté client.
            } // Termine l’enregistrement conditionnel.
            commandesPourReponse.push(commandePourReponse); // Ajoute la représentation sécurisée de la commande à la réponse.
        } // Termine le traitement de toutes les commandes de l’acheteur.

        return res.status(200).json(commandesPourReponse); // Renvoie les codes déchiffrés uniquement à leur acheteur.
    } catch (error) {
        logger.error(
            'commandes',
            'recuperer_commandes_acheteur',
            "Échec de la récupération des commandes de l'acheteur ou de la préparation de leur réponse.",
            { acheteurId: userId },
            error
        );
        return res.status(500).json({ error: 'Impossible de récupérer les commandes.' });
    }
};


// =========================================================================
// 6. ANNULATION PAR LE VENDEUR
// =========================================================================
// Un vendeur peut annuler une commande seulement si elle n’est pas déjà engagée
// dans le workflow de livraison.
//
// Exemples de cas bloqués :
// - livraison déjà prise en charge
// - colis livré
// - colis déjà en cours de route
//
// Cette règle évite les annulations imprudentes et les incohérences de stock.
const annulerCommandeParVendeur = async (req, res, next) => {
    // Valider les identifiants avant toute recherche de commande en base.
    const paramsValidation = annulerCommandeParVendeurParamsSchema.safeParse(req.params);
    if (!paramsValidation.success) {
        return repondreErreurValidation(res, paramsValidation.error);
    }

    const bodyValidation = annulerCommandeParVendeurBodySchema.safeParse(req.body ?? {});
    if (!bodyValidation.success) {
        return repondreErreurValidation(res, bodyValidation.error);
    }

    const { id } = paramsValidation.data;
    const { colisGroupId, itemId, produitId } = bodyValidation.data;

    try {
        const commande = await Order.findOne({ _id: id });
        
        if (!commande) {
            return res.status(404).json({ error: "Commande introuvable !" });
        }

        // -----------------------------------------------------------------
        // FORMAT MODERNE : commande parent avec vendorsOrders
        // -----------------------------------------------------------------
        // La page vendeur affiche un article à la fois. Elle doit donc
        // pouvoir annuler uniquement l'article cliqué, sans annuler les
        // autres articles du même colis ou les colis des autres vendeurs.
        const vendeurIdConnecte = req.auth.userId?.toString();

        if (Array.isArray(commande.vendorsOrders) && commande.vendorsOrders.length > 0) {
            const sousCommandesDuVendeur = commande.vendorsOrders.filter(sousCommande =>
                sousCommande.vendeurId?.toString() === vendeurIdConnecte
            );

            if (sousCommandesDuVendeur.length === 0) {
                return res.status(403).json({ error: "Vous n'êtes pas le vendeur de cette commande." });
            }

            // Le frontend envoie normalement le colis. Le fallback ne choisit
            // automatiquement une sous-commande que s'il n'y en a qu'une,
            // afin d'éviter d'annuler le mauvais colis.
            const sousCommandesCiblees = colisGroupId
                ? sousCommandesDuVendeur.filter(sousCommande => sousCommande.colisGroupId === colisGroupId)
                : sousCommandesDuVendeur;

            if (sousCommandesCiblees.length !== 1) {
                return res.status(400).json({
                    error: 'Le colisGroupId est obligatoire pour identifier la sous-commande à annuler.'
                });
            }

            const sousCommande = sousCommandesCiblees[0];
            let article = itemId ? sousCommande.items.id(itemId) : null;

            // produitId reste accepté pour les anciennes versions du frontend.
            if (!article && produitId) {
                article = sousCommande.items.find(item =>
                    item.produitId?.toString() === produitId.toString()
                    && !['annulée par le vendeur', 'annulée par acheteur'].includes(item.statut)
                );
            }

            // S'il n'y a qu'un seul article dans le colis, il est possible de
            // le cibler sans itemId. Sinon, refuser plutôt que choisir au hasard.
            if (!article && sousCommande.items.length === 1) {
                article = sousCommande.items[0];
            }

            if (!article) {
                return res.status(400).json({
                    error: "L'identifiant de l'article est obligatoire pour ce colis."
                });
            }

            const statutArticle = (article.statut || sousCommande.statutVendeur || '').toString()
                .toLowerCase()
                .normalize('NFD')
                .replace(/[\u0300-\u036f]/g, '')
                .replace(/[-_]/g, ' ')
                .replace(/\s+/g, ' ')
                .trim();
            const statutsAnnulables = ['en attente', 'en cours', 'pret pour ramassage'];

            if (!statutsAnnulables.includes(statutArticle)) {
                return res.status(400).json({
                    error: "Impossible d'annuler cet article après sa prise en charge par le livreur."
                });
            }

            article.statut = 'annulée par le vendeur';
            const produitAnnulation = await Thing.findById(article.produitId);
            if (produitAnnulation) {
                await restaurerStockProduit(produitAnnulation, article.quantite || 1, article.taille || null);
            }

            // Les montants de la sous-commande et de la commande parent sont
            // recalculés à partir des articles qui ne sont pas annulés.
            const articlesActifsSousCommande = sousCommande.items.filter(item =>
                !['annulée par le vendeur', 'annulée par acheteur'].includes(item.statut)
            );
            sousCommande.subTotalHT = articlesActifsSousCommande.reduce((total, item) => total + (Number(item.totalHT) || 0), 0);
            sousCommande.subTotalTVA = articlesActifsSousCommande.reduce((total, item) => total + (Number(item.montantTVA) || 0), 0);
            sousCommande.subTotalTTC = articlesActifsSousCommande.reduce((total, item) => total + (Number(item.totalTTC) || 0), 0);

            if (articlesActifsSousCommande.length === 0) {
                sousCommande.statutVendeur = 'annulée par le vendeur';
                sousCommande.codeOtp = null;
                sousCommande.codeOtpExpiresAt = null; // Efface l’expiration du code annulé.
                sousCommande.codeOtpFailedAttempts = 0; // Efface les tentatives du code annulé.
                sousCommande.codeOtpLockedUntil = null; // Efface le verrouillage du code annulé.
            }

            const articlesActifsCommande = commande.vendorsOrders.flatMap(sousCommandeVendeur =>
                (sousCommandeVendeur.items || []).filter(item =>
                    !['annulée par le vendeur', 'annulée par acheteur'].includes(item.statut)
                )
            );
            commande.totalHTGlobal = articlesActifsCommande.reduce((total, item) => total + (Number(item.totalHT) || 0), 0);
            commande.totalTVAGlobal = articlesActifsCommande.reduce((total, item) => total + (Number(item.montantTVA) || 0), 0);
            commande.totalTTCGlobal = articlesActifsCommande.reduce((total, item) => total + (Number(item.totalTTC) || 0), 0);

            await commande.save();

            if (colisGroupId) {
                const statutExpeditionFinal = articlesActifsSousCommande.length === 0
                    ? 'annulée par le vendeur'
                    : (sousCommande.statutVendeur || 'en attente');

                await Expedition.updateOne(
                    { colisGroupId },
                    {
                        $set: {
                            statut: statutExpeditionFinal,
                            produits: articlesActifsSousCommande.map(item => ({
                                produit: item.produitId,
                                quantite: item.quantite || 1
                            }))
                        }
                    }
                );
            }

            return res.status(200).json({ message: 'Article annulé et stock restitué.' });
        }

        return res.status(400).json({ error: 'Cette commande ne contient pas de sous-commandes vendeur annulables.' });

    } catch (error) {
        logger.error(
            'commandes',
            'annuler_commande_vendeur',
            "Échec de l'annulation de l'article par le vendeur ou de la restitution du stock.",
            {
                commandeId: id,
                colisGroupId,
                articleId: itemId,
                vendeurId: req.auth?.userId
            },
            error
        );
        res.status(500).json({ error: "Erreur serveur lors de l'annulation." });
    }
};


// =========================================================================
// 7. ANNULATION PAR L’ACHETEUR
// =========================================================================
// L’acheteur peut seulement annuler une commande encore en attente.
// Autrement dit, s’il n’est pas encore en cours de préparation ou de livraison.
//
// Si la commande est déjà traitée ou livrée, il faut utiliser un autre flux.
const annulerCommandeParAcheteur = async (req, res, next) => {
    // Valider les identifiants avant toute recherche de commande en base.
    const paramsValidation = annulerCommandeParAcheteurParamsSchema.safeParse(req.params);
    if (!paramsValidation.success) {
        return repondreErreurValidation(res, paramsValidation.error);
    }

    const bodyValidation = annulerCommandeParAcheteurBodySchema.safeParse(req.body ?? {});
    if (!bodyValidation.success) {
        return repondreErreurValidation(res, bodyValidation.error);
    }

    const { id } = paramsValidation.data;
    const { colisGroupId, itemId, produitId } = bodyValidation.data;

    try {
        const commande = await Order.findOne({ _id: id });
        
        if (!commande) {
            return res.status(404).json({ error: "Commande introuvable !" });
        }

        if (commande.acheteurId.toString() !== req.auth.userId?.toString()) {
            return res.status(403).json({ error: "Vous n'êtes pas autorisé à annuler cette commande." });
        }

        // Dans le nouveau modèle, chaque article a son propre statut d’annulation,
        // tandis que le statut du colis vendeur continue de gérer le flux logistique.
        if (colisGroupId) {
            const sousCommande = (commande.vendorsOrders || []).find(
                sous => sous.colisGroupId === colisGroupId
            );

            if (!sousCommande) {
                return res.status(404).json({ error: 'Sous-commande introuvable.' });
            }

            if (sousCommande.statutVendeur !== 'en attente') {
                return res.status(400).json({
                    error: 'Impossible d’annuler cet article : le vendeur a déjà commencé le traitement du colis.'
                });
            }

            // L’interface envoie l’identifiant du sous-document d’article. Le fallback
            // produitId sert aux anciennes versions du frontend, en prenant le premier match.
            let article = itemId
                ? sousCommande.items.id(itemId)
                : null;

            if (!article && produitId) {
                article = sousCommande.items.find(item =>
                    item.produitId?.toString() === produitId
                    && !['annulée par le vendeur', 'annulée par acheteur'].includes(item.statut)
                );
            }

            if (!article) {
                return res.status(404).json({ error: 'Article introuvable dans ce colis.' });
            }

            if (article.statut && article.statut !== 'en attente') {
                return res.status(400).json({ error: 'Cet article ne peut plus être annulé.' });
            }

            article.statut = 'annulée par acheteur';
            const produitAnnulationClient = await Thing.findById(article.produitId);
            if (produitAnnulationClient) {
                await restaurerStockProduit(produitAnnulationClient, article.quantite || 1, article.taille || null);
            }

            const articlesActifs = sousCommande.items.filter(item =>
                !['annulée par le vendeur', 'annulée par acheteur'].includes(item.statut)
            );

            // Recalculer les totaux pour que la facture ne facture pas l’article annulé.
            sousCommande.subTotalHT = articlesActifs.reduce((total, item) => total + (Number(item.totalHT) || 0), 0);
            sousCommande.subTotalTVA = articlesActifs.reduce((total, item) => total + (Number(item.montantTVA) || 0), 0);
            sousCommande.subTotalTTC = articlesActifs.reduce((total, item) => total + (Number(item.totalTTC) || 0), 0);

            if (articlesActifs.length === 0) {
                sousCommande.statutVendeur = 'annulée par acheteur';
                sousCommande.codeOtp = null;
                sousCommande.codeOtpExpiresAt = null; // Efface l’expiration du code annulé par l’acheteur.
                sousCommande.codeOtpFailedAttempts = 0; // Efface les tentatives du code annulé par l’acheteur.
                sousCommande.codeOtpLockedUntil = null; // Efface le verrouillage du code annulé par l’acheteur.
            }

            // Les totaux de la commande parent correspondent à la somme des articles
            // encore actifs de tous les vendeurs.
            const tousLesArticlesActifs = (commande.vendorsOrders || []).flatMap(sous =>
                (sous.items || []).filter(item => !['annulée par le vendeur', 'annulée par acheteur'].includes(item.statut))
            );
            commande.totalHTGlobal = tousLesArticlesActifs.reduce((total, item) => total + (Number(item.totalHT) || 0), 0);
            commande.totalTVAGlobal = tousLesArticlesActifs.reduce((total, item) => total + (Number(item.montantTVA) || 0), 0);
            commande.totalTTCGlobal = tousLesArticlesActifs.reduce((total, item) => total + (Number(item.totalTTC) || 0), 0);

            await commande.save();

            // L’expédition doit refléter le vrai statut du colis : annulé si tous les articles sont annulés,
            // ou rester dans son état actuel si le colis continue d’exister partiellement.
            const statutExpeditionFinal = articlesActifs.length === 0
                ? 'annulée par acheteur'
                : (sousCommande.statutVendeur || 'en attente');

            await Expedition.updateOne(
                { colisGroupId },
                {
                    $set: {
                        statut: statutExpeditionFinal,
                        produits: articlesActifs.map(item => ({ produit: item.produitId, quantite: item.quantite || 1 }))
                    }
                }
            );

            return res.status(200).json({ message: 'Article annulé et stock restitué.' });
        }

        if (Array.isArray(commande.vendorsOrders) && commande.vendorsOrders.length > 0) {
            return res.status(400).json({ error: 'Le colisGroupId est obligatoire pour annuler un article de la commande.' });
        }

        return res.status(400).json({ error: 'Cette commande ne contient pas de sous-commandes vendeur annulables.' });

    } catch (error) {
        logger.error(
            'commandes',
            'annuler_commande_acheteur',
            "Échec de l'annulation de l'article par l'acheteur ou de la restitution du stock.",
            {
                commandeId: id,
                colisGroupId,
                articleId: itemId,
                acheteurId: req.auth?.userId
            },
            error
        );
        res.status(500).json({ error: "Erreur serveur lors de l'annulation." });
    }
};


// =========================================================================
// 8. GÉNÉRATION DE LA FACTURE PDF
// =========================================================================
// Cette fonction crée un PDF à partir d’une commande de livraison.
//
// Rôle du système :
// - le colisGroupId sélectionne une seule sous-commande vendeur
// - l’acheteur peut télécharger la facture de ce colis
// - le vendeur ne peut télécharger que la facture de son propre colis
// - les articles annulés sont exclus du PDF et de ses totaux
//
// C’est important pour la confidentialité et l’organisation des données.
const downloadInvoice = async (req, res) => {
    // Valider l'identifiant du colis et le rôle de facture avant la requête en base.
    const paramsValidation = downloadInvoiceParamsSchema.safeParse(req.params);
    if (!paramsValidation.success) {
        return repondreErreurValidation(res, paramsValidation.error);
    }

    const queryValidation = downloadInvoiceQuerySchema.safeParse(req.query);
    if (!queryValidation.success) {
        return repondreErreurValidation(res, queryValidation.error);
    }

    const { colisGroupId } = paramsValidation.data;
    const { role: roleDemande } = queryValidation.data;

    try {
        const userIdConnecte = req.auth.userId.toString();

        // Le colisGroupId identifie la sous-commande d’un vendeur. L’acheteur
        // et le vendeur obtiennent donc le PDF du même colis, jamais le panier complet.
        const parentOrder = await Order.findOne({ 'vendorsOrders.colisGroupId': colisGroupId })
            .populate('acheteurId', 'nom prenom email');

        if (!parentOrder) {
            return res.status(404).json({ error: 'Facture introuvable.' });
        }

        const vendorSubOrders = (parentOrder.vendorsOrders || [])
            .filter(sub => sub.colisGroupId === colisGroupId);
        if (!vendorSubOrders.length) {
            return res.status(404).json({ error: 'Facture introuvable.' });
        }

        const estAcheteur = parentOrder.acheteurId && parentOrder.acheteurId._id?.toString() === userIdConnecte;
        const estUnDesVendeurs = vendorSubOrders.some(sub => sub.vendeurId && sub.vendeurId.toString() === userIdConnecte);

        if (!estAcheteur && !estUnDesVendeurs) {
            return res.status(403).json({ error: 'Accès refusé. Vous n\'avez aucun droit sur ce colis.' });
        }

        let ordersAFFICHEES = [];
        if (roleDemande === 'client' && estAcheteur) {
            ordersAFFICHEES = vendorSubOrders.map(sub => ({
                ...sub.toObject ? sub.toObject() : sub,
                acheteurId: parentOrder.acheteurId,
                createdAt: parentOrder.createdAt
            }));
        } else {
            ordersAFFICHEES = vendorSubOrders.filter(sub => sub.vendeurId && sub.vendeurId.toString() === userIdConnecte)
                .map(sub => ({
                    ...sub.toObject ? sub.toObject() : sub,
                    acheteurId: parentOrder.acheteurId,
                    createdAt: parentOrder.createdAt
                }));
        }

        if (!ordersAFFICHEES.length) {
            return res.status(403).json({ error: 'Aucun produit ne vous appartient dans cette facture.' });
        }

        const client = parentOrder.acheteurId;
        const nomAcheteur = client
            ? `${client.prenom || ''} ${client.nom || ''}`.trim().toUpperCase()
            : `CLIENT (ID: #${userIdConnecte.substring(0, 6)}...)`;

        const groupeParVendeur = {};
        for (const item of ordersAFFICHEES) {
            const vId = item.vendeurId ? item.vendeurId.toString() : 'INCONNU';
            if (!groupeParVendeur[vId]) {
                let nomV = `BOUTIQUE (ID: #${vId.substring(0, 6)})`;
                const vendeurDoc = item.vendeurId && mongoose.isValidObjectId(item.vendeurId)
                    ? await User.findById(item.vendeurId)
                    : null;

                if (vendeurDoc) {
                    nomV = `${vendeurDoc.prenom || ''} ${vendeurDoc.nom || ''}`.trim().toUpperCase();
                }

                groupeParVendeur[vId] = { nom: nomV, articles: [] };
            }
            groupeParVendeur[vId].articles.push(item);
        }

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename=Facture-${colisGroupId}.pdf`);

        const doc = new PDFDocument({ size: 'A4', margin: 50 });
        doc.pipe(res);

        doc.fillColor('#1a365d').fontSize(24).text('SHOPYCLOTH', 50, 50, { bold: true });
        doc.fillColor('#718096').fontSize(10).text('Plateforme de Marketplace sécurisée', 50, 80);

        doc.fillColor('#1a365d').fontSize(20).text('FACTURE', 400, 50, { align: 'right' });
        doc.fillColor('#2d3748').fontSize(10)
            .text(`N° Colis : #${colisGroupId}`, 400, 75, { align: 'right' })
            .text(`Date : ${new Date(parentOrder.createdAt).toLocaleDateString('fr-FR')}`, 400, 90, { align: 'right' });

        doc.moveTo(50, 120).lineTo(550, 120).strokeColor('#e2e8f0').lineWidth(1).stroke();

        let infoY = 140;
        doc.fillColor('#4a5568').fontSize(10, { bold: true }).text('FACTURÉ À (Acheteur) :', 50, infoY);
        doc.fillColor('#2d3748').fontSize(10, { bold: false })
            .text(nomAcheteur, 50, infoY + 15)
            .text(`Email : ${client?.email || 'Non renseigné'}`, 50, infoY + 30);

        doc.moveTo(50, 195).lineTo(550, 195).strokeColor('#e2e8f0').stroke();

        let moveY = 215;
        let cumulHT = 0, cumulTVA = 0, cumulTTC = 0;

        Object.keys(groupeParVendeur).forEach((vendeurId) => {
            const vendeurEnCours = groupeParVendeur[vendeurId];
            doc.rect(50, moveY, 500, 18).fill('#f8fafc');
            doc.fillColor('#4a5568').fontSize(9, { bold: true }).text(`VENDEUR : ${vendeurEnCours.nom}`, 55, moveY + 4);
            moveY += 25;

            doc.fillColor('#718096').fontSize(8, { bold: true });
            doc.text('Désignation de l\'article', 50, moveY);
            doc.text('Qté', 300, moveY, { width: 30, align: 'center' });
            doc.text('Prix U. (origine)', 350, moveY, { width: 90, align: 'right' });
            doc.text('Total TTC (FC)', 460, moveY, { width: 90, align: 'right' });
            doc.moveTo(50, moveY + 11).lineTo(550, moveY + 11).strokeColor('#edf2f7').lineWidth(0.5).stroke();
            moveY += 18;

            doc.fillColor('#2d3748').fontSize(9, { bold: false });
            vendeurEnCours.articles.forEach((item) => {
                const articlesFacturables = (item.items || []).filter(article =>
                    !['annulée par le vendeur', 'annulée par acheteur'].includes(article.statut)
                );

                articlesFacturables.forEach(article => {
                    const produit = article.produitSnapshot;
                    const nomDuProduit = article.taille
                        ? `${produit.nom} - Variante : ${article.taille}`
                        : produit.nom;
                    const quantite = Number(article.quantite) || 1;
                    const prixU = Number(article.prixUnitaire) || 0;
                    const deviseOrigine = article.devise || 'FC';
                    const totalTTC = Number(article.totalTTC) || 0;
                    const totalHT = Number(article.totalHT) || 0;
                    const montantTVA = Number(article.montantTVA) || 0;

                    doc.text(nomDuProduit.substring(0, 38), 50, moveY);
                    doc.text(`${quantite}`, 300, moveY, { width: 30, align: 'center' });
                    doc.text(`${prixU.toFixed(2)} ${deviseOrigine}`, 350, moveY, { width: 90, align: 'right' });
                    doc.text(`${totalTTC.toFixed(2)} FC`, 460, moveY, { width: 90, align: 'right' });

                    cumulHT += totalHT;
                    cumulTVA += montantTVA;
                    cumulTTC += totalTTC;
                    moveY += 18;
                });
            });

            moveY += 10;
        });

        doc.moveTo(50, moveY).lineTo(550, moveY).strokeColor('#e2e8f0').lineWidth(1).stroke();
        moveY += 15;

        doc.fillColor('#4a5568').fontSize(10, { bold: false });
        doc.text('Total Hors Taxes (HT) :', 320, moveY, { width: 130, align: 'right' });
        doc.text(`${cumulHT.toFixed(2)} FC`, 460, moveY, { width: 90, align: 'right' });
        moveY += 15;

        doc.text('TVA (16%) :', 320, moveY, { width: 130, align: 'right' });
        doc.text(`${cumulTVA.toFixed(2)} FC`, 460, moveY, { width: 90, align: 'right' });
        moveY += 20;

        doc.rect(310, moveY - 5, 240, 25).fill('#ebf8ff');
        doc.fillColor('#1a365d').fontSize(11, { bold: true });
        doc.text('Total à payer (TTC) :', 320, moveY, { width: 130, align: 'right' });
        doc.text(`${cumulTTC.toFixed(2)} FC`, 460, moveY, { width: 90, align: 'right' });

        doc.fillColor('#a0aec0').fontSize(8)
            .text('ShopyCloth SA -- TVA Intracommunautaire FR999999999', 50, 720, { align: 'center' })
            .text('Document généré électroniquement — Pour toute réclamation, contactez support@shopycloth.com', 50, 735, { align: 'center' });

        doc.end();

    } catch (error) {
        logger.error(
            'commandes',
            'generer_facture_pdf',
            "Échec de la préparation ou de l'envoi de la facture PDF.",
            {
                colisGroupId,
                roleDemande,
                utilisateurId: req.auth?.userId
            },
            error
        );
        if (!res.headersSent) {
            res.status(500).json({ error: 'Erreur lors de la génération de la facture.' });
        }
    }
};



// =============================================================
// EXPORT DES FONCTIONS DE CE CONTRÔLEUR
// =============================================================
// Ce bloc permet d’exposer les fonctions aux routes définies dans routes/order.js.
// Les routes appellent directement ces fonctions.
//
// Exemple :
// - POST /orders => createOrder
// - GET /orders/vendeur => getVendeurOrders
// - PATCH /orders/colis/:colisGroupId => updateColisStatut
// - GET /orders/invoice/:colisGroupId => downloadInvoice
module.exports = {
    createOrder,
    getVendeurOrders,
    genererCodeRamassageParVendeur,
    confirmerRemiseParLivreur,
    renouvelerCodeOtpLivraison,
    updateColisStatut, // 🌟 Nouveau pour la mise à jour par carton entier
    updateStatut,
    getAcheteurOrders,
    annulerCommandeParVendeur,
    annulerCommandeParAcheteur,
    downloadInvoice // 🌟 Nouveau pour le téléchargement de la facture PDF
    
};