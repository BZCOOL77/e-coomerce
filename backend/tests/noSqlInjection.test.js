const assert = require('node:assert/strict');
const { test } = require('node:test');

process.env.OTP_ENCRYPTION_KEY = process.env.OTP_ENCRYPTION_KEY || Buffer.alloc(32, 7).toString('hex');

const Order = require('../models/Order');
const Review = require('../models/review');
const Thing = require('../models/Thing');
const User = require('../models/user');
const orderController = require('../controller/order');
const productsController = require('../controller/products');
const reviewController = require('../controller/review');
const userController = require('../controller/user');

function creerReponse() {
    return {
        statusCode: null,
        body: null,
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(body) {
            this.body = body;
            return this;
        }
    };
}

async function verifierRejetAvantMongo(action, methodesMongo) {
    const appelsMongo = [];
    const methodesOriginales = methodesMongo.map(([modele, methode]) => ({
        modele,
        methode,
        originale: modele[methode]
    }));

    for (const { modele, methode } of methodesOriginales) {
        modele[methode] = () => {
            appelsMongo.push(`${modele.modelName}.${methode}`);
            throw new Error('Une entrée invalide ne doit pas atteindre MongoDB.');
        };
    }

    try {
        const response = creerReponse();
        await action(response);
        assert.equal(response.statusCode, 400);
        assert.ok(response.body.error || response.body.message);
        assert.deepEqual(appelsMongo, []);
    } finally {
        for (const { modele, methode, originale } of methodesOriginales) {
            modele[methode] = originale;
        }
    }
}

test('les routes produit rejettent les objets imbriqués dans les filtres et identifiants', async () => {
    const produitInvalide = {
        nom: { valeur: 'Chaussures' },
        description: 'Description',
        image: 'image.jpg',
        prix: 100,
        devise: 'FC',
        stock: 1,
        categorie: 'Autres'
    };

    await verifierRejetAvantMongo(
        response => productsController.createProduct({
            body: produitInvalide,
            auth: { userId: 'abcdef012345678901234567' }
        }, response),
        [[Thing, 'find'], [Thing.prototype, 'save']]
    );

    await verifierRejetAvantMongo(
        response => productsController.getAllProducts({
            query: { vendeurId: { valeur: 'identifiant' } }
        }, response),
        [[Thing, 'find']]
    );

    await verifierRejetAvantMongo(
        response => productsController.searchProducts({
            query: { q: { valeur: 'chaussure' } }
        }, response),
        [[Thing, 'find']]
    );

    await verifierRejetAvantMongo(
        response => productsController.getOneProduct({
            params: { id: 'identifiant-invalide' }
        }, response),
        [[Thing, 'findById']]
    );

    await verifierRejetAvantMongo(
        response => productsController.updateProduct({
            params: { id: '507f1f77bcf86cd799439011' },
            body: { prix: { valeur: 100 } },
            auth: { userId: 'abcdef012345678901234567' }
        }, response),
        [[Thing, 'updateOne']]
    );

    await verifierRejetAvantMongo(
        response => productsController.archiveProduct({
            params: { id: 'identifiant-invalide' },
            auth: { userId: 'abcdef012345678901234567' }
        }, response),
        [[Thing, 'updateOne'], [Thing, 'exists']]
    );

    await verifierRejetAvantMongo(
        response => productsController.restoreProduct({
            params: { id: 'identifiant-invalide' },
            auth: { userId: 'abcdef012345678901234567' }
        }, response),
        [[Thing, 'updateOne'], [Thing, 'exists']]
    );
});

test('les routes de compte rejettent les objets dans les champs utilisés en recherche', async () => {
    await verifierRejetAvantMongo(
        response => userController.inscrire({
            body: {
                email: { valeur: 'client@example.com' },
                password: 'motdepasse',
                nom: 'Client',
                prenom: 'Test'
            }
        }, response),
        [[User, 'findOne'], [User.prototype, 'save']]
    );

    await verifierRejetAvantMongo(
        response => userController.seconnecter({
            body: { email: { valeur: 'client@example.com' }, password: 'motdepasse' }
        }, response),
        [[User, 'findOne']]
    );

    await verifierRejetAvantMongo(
        response => userController.searchVendeurs({
            query: { q: { valeur: 'boutique' } }
        }, response),
        [[User, 'find']]
    );

    await verifierRejetAvantMongo(
        response => userController.updatePassword({
            body: { oldPassword: { valeur: 'ancien' }, newPassword: 'nouveau123', confirmPassword: 'nouveau123' },
            auth: { userId: 'abcdef012345678901234567' }
        }, response),
        [[User, 'findById']]
    );

    await verifierRejetAvantMongo(
        response => userController.devenirVendeur({
            body: { nomBoutique: { valeur: 'Boutique' } },
            auth: { userId: 'abcdef012345678901234567' }
        }, response),
        [[User, 'findById']]
    );

    const originalFindById = User.findById;
    const userId = 'abcdef012345678901234567';
    let sauvegardeEffectuee = false;
    User.findById = async id => {
        assert.equal(id, userId);
        return {
            role: 'acheteur',
            nom: 'Nom',
            prenom: 'Prenom',
            email: 'client@example.com',
            save: async () => {
                sauvegardeEffectuee = true;
            }
        };
    };

    try {
        const response = creerReponse();
        await userController.updateProfile({
            body: { nom: { valeur: 'Nom modifié' } },
            auth: { userId }
        }, response);
        assert.equal(response.statusCode, 400);
        assert.equal(sauvegardeEffectuee, false);
    } finally {
        User.findById = originalFindById;
    }
});

test('les routes d’avis valident les identifiants avant toute recherche', async () => {
    await verifierRejetAvantMongo(
        response => reviewController.addReview({
            body: { productId: { valeur: '507f1f77bcf86cd799439011' }, rating: 4, comment: 'Avis' },
            auth: { userId: 'abcdef012345678901234567' }
        }, response),
        [[Thing, 'findById'], [Order, 'exists'], [Review, 'findOne']]
    );

    await verifierRejetAvantMongo(
        response => reviewController.getProductReviews({
            params: { productId: 'identifiant-invalide' }
        }, response),
        [[Thing, 'findById'], [Review, 'find']]
    );
});

test('les routes de commande rejettent les objets avant de construire une requête Mongo', async () => {
    await verifierRejetAvantMongo(
        response => orderController.createOrder({
            body: {
                articles: [{ produitId: { valeur: '507f1f77bcf86cd799439011' }, quantite: 1 }],
                adresseLivraison: {
                    commune: 'LUBUMBASHI',
                    quartier: 'Centre',
                    avenue: 'Avenue test',
                    telephone: '+243000000000'
                }
            },
            auth: { userId: 'abcdef012345678901234567' }
        }, response),
        [[Thing, 'findById'], [Order, 'findOne']]
    );

    await verifierRejetAvantMongo(
        response => orderController.updateColisStatut({
            params: { colisGroupId: 'SC-TEST-123' },
            body: { statut: { valeur: 'En cours' } },
            auth: { userId: 'abcdef012345678901234567', role: 'vendeur' }
        }, response),
        [[Order, 'findOne']]
    );

    await verifierRejetAvantMongo(
        response => orderController.genererCodeRamassageParVendeur({
            params: { colisGroupId: { valeur: 'SC-TEST-123' } },
            auth: { userId: 'abcdef012345678901234567', role: 'vendeur' }
        }, response),
        [[Order, 'findOne']]
    );

    await verifierRejetAvantMongo(
        response => orderController.confirmerRemiseParLivreur({
            params: { colisGroupId: 'SC-TEST-123' },
            body: { codeRamassage: { valeur: '123456' } },
            auth: { userId: 'abcdef012345678901234567', role: 'livreur' }
        }, response),
        [[Order, 'findOne']]
    );

    await verifierRejetAvantMongo(
        response => orderController.renouvelerCodeOtpLivraison({
            params: { colisGroupId: { valeur: 'SC-TEST-123' } },
            auth: { userId: 'abcdef012345678901234567', role: 'acheteur' }
        }, response),
        [[Order, 'findOne']]
    );

    await verifierRejetAvantMongo(
        response => orderController.updateStatut({
            params: { id: '507f1f77bcf86cd799439011' },
            body: { statut: { valeur: 'En cours' } },
            auth: { userId: 'abcdef012345678901234567', role: 'vendeur' }
        }, response),
        [[Order, 'findOne']]
    );

    await verifierRejetAvantMongo(
        response => orderController.annulerCommandeParVendeur({
            params: { id: '507f1f77bcf86cd799439011' },
            body: { colisGroupId: { valeur: 'SC-TEST-123' } },
            auth: { userId: 'abcdef012345678901234567', role: 'vendeur' }
        }, response),
        [[Order, 'findOne']]
    );

    await verifierRejetAvantMongo(
        response => orderController.annulerCommandeParAcheteur({
            params: { id: '507f1f77bcf86cd799439011' },
            body: {
                colisGroupId: 'SC-TEST-123',
                itemId: { valeur: '507f1f77bcf86cd799439012' }
            },
            auth: { userId: 'abcdef012345678901234567' }
        }, response),
        [[Order, 'findOne']]
    );

    await verifierRejetAvantMongo(
        response => orderController.downloadInvoice({
            params: { colisGroupId: 'SC-TEST-123' },
            query: { role: { valeur: 'client' } },
            auth: { userId: 'abcdef012345678901234567' }
        }, response),
        [[Order, 'findOne']]
    );
});

test('les chaînes de recherche sont traitées comme du texte littéral', async () => {
    const terme = '[a-z].*';
    const originalThingFind = Thing.find;
    const originalUserFind = User.find;
    let filtreProduit;
    let filtreVendeur;

    Thing.find = async filtre => {
        filtreProduit = filtre;
        return [];
    };
    User.find = async filtre => {
        filtreVendeur = filtre;
        return [];
    };

    try {
        const productResponse = creerReponse();
        await productsController.searchProducts({ query: { q: terme } }, productResponse);
        const regexProduit = new RegExp(filtreProduit.nom.$regex, 'i');
        assert.equal(productResponse.statusCode || 200, 200);
        assert.equal(regexProduit.test(terme), true);
        assert.equal(regexProduit.test('abczzz'), false);

        const vendorResponse = creerReponse();
        await userController.searchVendeurs({ query: { q: terme } }, vendorResponse);
        const regexVendeur = filtreVendeur.$or[0].nom;
        assert.equal(vendorResponse.statusCode, 200);
        assert.equal(regexVendeur.test(terme), true);
        assert.equal(regexVendeur.test('abczzz'), false);
    } finally {
        Thing.find = originalThingFind;
        User.find = originalUserFind;
    }
});
