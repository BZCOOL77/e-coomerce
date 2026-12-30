const assert = require('node:assert/strict');
const { test } = require('node:test');
process.env.OTP_ENCRYPTION_KEY = process.env.OTP_ENCRYPTION_KEY || Buffer.alloc(32, 7).toString('hex');
const Order = require('../models/Order');
const Thing = require('../models/Thing');
const User = require('../models/user');
const idempotencyMiddleware = require('../middleware/indempotancy');
const orderController = require('../controller/order');
const { getOneProduct, searchProducts } = require('../controller/products');
const userController = require('../controller/user');
const {
    PROJECTION_VENDEUR_PUBLIC,
    serialiserVendeurPublic
} = require('../utilitaire/vendeurpublic');

function creerReponse(onJson) {
    return {
        statusCode: null,
        body: null,
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(body) {
            this.body = body;
            if (onJson) onJson();
            return this;
        }
    };
}

test('le profil public du vendeur ne contient que les champs autorisés', () => {
    const vendeur = {
        _id: 'vendeur-1',
        nom: 'Nom',
        prenom: 'Prenom',
        email: 'prive@example.com',
        boutique: {
            nomBoutique: 'Boutique',
            villeBoutique: 'Kinshasa',
            telephoneBoutique: '+243000000000',
            coordonneesPaiement: 'compte-prive'
        }
    };

    assert.deepEqual(serialiserVendeurPublic(vendeur), {
        _id: 'vendeur-1',
        nom: 'Nom',
        boutique: {
            nomBoutique: 'Boutique',
            villeBoutique: 'Kinshasa'
        }
    });
    assert.equal(PROJECTION_VENDEUR_PUBLIC.includes('email'), false);
    assert.equal(PROJECTION_VENDEUR_PUBLIC.includes('prenom'), false);
});

test('la fiche produit ne renvoie pas les champs privés du vendeur peuple', async () => {
    const originalFindById = Thing.findById;
    const projectionAttendue = PROJECTION_VENDEUR_PUBLIC;
    const produit = {
        _id: 'produit-1',
        nom: 'Produit',
        vendeurId: {
            _id: 'vendeur-1',
            nom: 'Nom',
            email: 'prive@example.com',
            boutique: {
                nomBoutique: 'Boutique',
                telephoneBoutique: '+243000000000',
                coordonneesPaiement: 'compte-prive'
            }
        },
        toObject() {
            return {
                _id: this._id,
                nom: this.nom,
                vendeurId: this.vendeurId
            };
        }
    };
    Thing.findById = () => ({
        populate: async (path, projection) => {
            assert.equal(path, 'vendeurId');
            assert.equal(projection, projectionAttendue);
            return produit;
        }
    });

    try {
        const response = creerReponse();
        await getOneProduct({ params: { id: '507f1f77bcf86cd799439011' } }, response);
        assert.equal(response.statusCode, 200);
        assert.equal(response.body.vendeurId.email, undefined);
        assert.equal(response.body.vendeurId.prenom, undefined);
        assert.equal(response.body.vendeurId.boutique.telephoneBoutique, undefined);
        assert.equal(response.body.vendeurId.boutique.coordonneesPaiement, undefined);
        assert.equal(response.body.vendeurId.boutique.nomBoutique, 'Boutique');
    } finally {
        Thing.findById = originalFindById;
    }
});

test('une erreur interne de fiche produit renvoie un message générique', async () => {
    const originalFindById = Thing.findById;
    const originalConsoleError = console.error;
    Thing.findById = () => ({
        populate: async () => {
            throw new Error('détail interne de la base de données');
        }
    });
    console.error = () => {};

    try {
        const response = creerReponse();
        await getOneProduct({ params: { id: '507f1f77bcf86cd799439011' } }, response);
        assert.equal(response.statusCode, 500);
        assert.deepEqual(response.body, { error: 'Erreur serveur lors de la récupération du produit.' });
    } finally {
        Thing.findById = originalFindById;
        console.error = originalConsoleError;
    }
});

test('une panne Mongo pendant la recherche produit ne renvoie pas son adresse', async () => {
    const originalFind = Thing.find;
    const originalConsoleError = console.error;
    Thing.find = async () => {
        throw new Error('connect ECONNREFUSED serveur-interne:27017');
    };
    console.error = () => {};

    try {
        const response = creerReponse();
        await searchProducts({ query: { q: 'chaussure' } }, response);
        assert.equal(response.statusCode, 500);
        assert.deepEqual(response.body, {
            error: 'Impossible de rechercher les produits pour le moment.'
        });
    } finally {
        Thing.find = originalFind;
        console.error = originalConsoleError;
    }
});

test('une panne Mongo à la connexion renvoie une erreur générique', async () => {
    const originalFindOne = User.findOne;
    const originalConsoleError = console.error;
    User.findOne = () => Promise.reject(new Error('connect ECONNREFUSED serveur-interne:27017'));
    console.error = () => {};

    try {
        let terminerReponse;
        const reponseEnvoyee = new Promise(resolve => {
            terminerReponse = resolve;
        });
        const response = creerReponse(terminerReponse);
        userController.seconnecter({
            body: { email: 'test@example.com', password: 'mot-de-passe' }
        }, response);
        await reponseEnvoyee;

        assert.equal(response.statusCode, 500);
        assert.deepEqual(response.body, {
            error: 'Impossible de se connecter pour le moment.'
        });
        assert.equal(JSON.stringify(response.body).includes('serveur-interne'), false);
    } finally {
        User.findOne = originalFindOne;
        console.error = originalConsoleError;
    }
});

test('une panne Mongo pendant la commande ne renvoie pas son adresse', async () => {
    const originalFindById = Thing.findById;
    const originalConsoleError = console.error;
    Thing.findById = async () => {
        throw new Error('connect ECONNREFUSED serveur-interne:27017');
    };
    console.error = () => {};

    try {
        const response = creerReponse();
        await orderController.createOrder({
            auth: { userId: '507f1f77bcf86cd799439012' },
            idempotencyKey: 'cle-test',
            body: {
                articles: [{ produitId: '507f1f77bcf86cd799439011', quantite: 1, taille: null }],
                adresseLivraison: {
                    commune: 'LUBUMBASHI',
                    quartier: 'Quartier test',
                    avenue: 'Avenue test',
                    telephone: '000000000'
                }
            }
        }, response);

        assert.equal(response.statusCode, 500);
        assert.deepEqual(response.body, {
            error: 'Impossible de vérifier les articles de la commande pour le moment.'
        });
        assert.equal(JSON.stringify(response.body).includes('serveur-interne'), false);
    } finally {
        Thing.findById = originalFindById;
        console.error = originalConsoleError;
    }
});

test('l’historique des commandes acheteur retire les champs internes inutiles', async () => {
    const originalFind = Order.find;
    const orderDocument = {
        _id: 'commande-1',
        vendorsOrders: [{
            _id: 'sous-commande-1',
            colisGroupId: 'colis-1',
            statutVendeur: 'en attente',
            livreurAssignationId: 'livreur-prive',
            codeOtp: null
        }],
        toObject() {
            return {
                _id: 'commande-1',
                idempotencyKey: 'cle-privee',
                acheteurId: 'acheteur-1',
                adresseLivraison: { quartier: 'quartier privé' },
                __v: 4,
                vendorsOrders: [{
                    _id: 'sous-commande-1',
                    colisGroupId: 'colis-1',
                    statutVendeur: 'en attente',
                    livreurAssignationId: 'livreur-prive',
                    codeOtp: null,
                    remiseRamassage: { codeChiffre: 'secret' },
                    items: [{
                        _id: 'article-1',
                        produitId: { _id: 'produit-1', nom: 'Produit' },
                        quantite: 1
                    }]
                }]
            };
        }
    };
    const query = {
        populate(path, projection) {
            if (path === 'vendorsOrders.items.produitId' || path === 'produitId') {
                assert.equal(projection, 'nom image prix devise');
            }
            return this;
        },
        sort() {
            return this;
        },
        then(resolve, reject) {
            return Promise.resolve([orderDocument]).then(resolve, reject);
        }
    };
    Order.find = () => query;

    try {
        const response = creerReponse();
        await orderController.getAcheteurOrders({
            auth: { userId: '507f1f77bcf86cd799439012' }
        }, response);

        assert.equal(response.statusCode, 200);
        assert.equal(response.body[0].idempotencyKey, undefined);
        assert.equal(response.body[0].acheteurId, undefined);
        assert.equal(response.body[0].adresseLivraison, undefined);
        assert.equal(response.body[0].__v, undefined);
        assert.equal(response.body[0].vendorsOrders[0].livreurAssignationId, undefined);
        assert.equal(response.body[0].vendorsOrders[0].remiseRamassage, undefined);
        assert.equal(response.body[0].vendorsOrders[0].items[0].produitId.nom, 'Produit');
    } finally {
        Order.find = originalFind;
    }
});

test('un doublon idempotent ne renvoie que l’identifiant de commande', async () => {
    const originalFindOne = Order.findOne;
    Order.findOne = async () => ({
        _id: 'commande-1',
        acheteurId: 'acheteur-1',
        adresseLivraison: 'adresse privée',
        totalTTC: 12345
    });

    try {
        const response = creerReponse();
        await idempotencyMiddleware({
            headers: { 'x-idempotency-key': 'cle-test' },
            auth: { userId: 'acheteur-1' }
        }, response, () => assert.fail('next ne doit pas être appelé pour un doublon'));

        assert.equal(response.statusCode, 200);
        assert.deepEqual(response.body.order, { _id: 'commande-1' });
    } finally {
        Order.findOne = originalFindOne;
    }
});
