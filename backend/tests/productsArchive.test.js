const assert = require('node:assert/strict');
const { test } = require('node:test');
const Thing = require('../models/Thing');
const productsController = require('../controller/products');

const creerReponse = () => ({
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
});

test('archive un produit du vendeur sans supprimer le document', async () => {
    const originalUpdateOne = Thing.updateOne;
    const originalDeleteOne = Thing.deleteOne;
    const productId = '0123456789abcdef01234567';
    const vendorId = 'abcdef012345678901234567';
    let filtre;
    let miseAJour;
    let suppressionPhysiqueDemandee = false;

    Thing.updateOne = async (query, update) => {
        filtre = query;
        miseAJour = update;
        return { matchedCount: 1 };
    };
    Thing.deleteOne = async () => {
        suppressionPhysiqueDemandee = true;
        return { deletedCount: 1 };
    };

    const response = creerReponse();
    try {
        await productsController.archiveProduct({
            params: { id: productId },
            auth: { userId: vendorId }
        }, response);
    } finally {
        Thing.updateOne = originalUpdateOne;
        Thing.deleteOne = originalDeleteOne;
    }

    assert.equal(response.statusCode, 200);
    assert.equal(filtre._id, productId);
    assert.equal(filtre.vendeurId, vendorId);
    assert.deepEqual(filtre.estArchive, { $ne: true });
    assert.equal(miseAJour.$set.estArchive, true);
    assert.ok(miseAJour.$set.archiveLe instanceof Date);
    assert.match(response.body.message, /archivé/i);
    assert.equal(suppressionPhysiqueDemandee, false);
});

test('le modèle crée les produits comme actifs par défaut', () => {
    assert.equal(Thing.schema.path('estArchive').defaultValue, false);
    assert.equal(Thing.schema.path('archiveLe').defaultValue, null);
});

test('restaure un produit archivé seulement pour son vendeur', async () => {
    const originalUpdateOne = Thing.updateOne;
    const productId = '0123456789abcdef01234567';
    const vendorId = 'abcdef012345678901234567';
    let filtre;
    let miseAJour;

    Thing.updateOne = async (query, update) => {
        filtre = query;
        miseAJour = update;
        return { matchedCount: 1 };
    };

    const response = creerReponse();
    try {
        await productsController.restoreProduct({
            params: { id: productId },
            auth: { userId: vendorId }
        }, response);
    } finally {
        Thing.updateOne = originalUpdateOne;
    }

    assert.equal(response.statusCode, 200);
    assert.equal(filtre._id, productId);
    assert.equal(filtre.vendeurId, vendorId);
    assert.equal(filtre.estArchive, true);
    assert.equal(miseAJour.$set.estArchive, false);
    assert.equal(miseAJour.$set.archiveLe, null);
});

test('le catalogue public exclut les produits archivés', async () => {
    const originalFind = Thing.find;
    let filtre;
    Thing.find = query => {
        filtre = query;
        return Promise.resolve([]);
    };

    const response = creerReponse();
    try {
        await new Promise(resolve => {
            response.json = body => {
                response.body = body;
                resolve();
                return response;
            };
            productsController.getAllProducts({ query: {} }, response);
        });
    } finally {
        Thing.find = originalFind;
    }

    assert.deepEqual(filtre.estArchive, { $ne: true });
    assert.deepEqual(response.body, []);
});
