const assert = require('node:assert/strict');
const { test } = require('node:test');
const User = require('../models/user');
const Thing = require('../models/Thing');
const { toggleWishlist } = require('../controller/wishlist');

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

test('rejette les identifiants de favori invalides avant toute requête MongoDB', async () => {
    const originalUserFindById = User.findById;
    const originalThingExists = Thing.exists;
    let requeteBaseEffectuee = false;
    User.findById = async () => {
        requeteBaseEffectuee = true;
        return null;
    };
    Thing.exists = async () => {
        requeteBaseEffectuee = true;
        return null;
    };

    try {
        for (const productId of [
            { $ne: null },
            ['$ne'],
            '507f1f77bcf86cd79943901',
            '507f1f77bcf86cd799439011 OR 1=1'
        ]) {
            const response = creerReponse();
            await toggleWishlist({
                body: { productId },
                auth: { userId: 'abcdef012345678901234567' }
            }, response);

            assert.equal(response.statusCode, 400);
            assert.ok(response.body.error);
            assert.ok(Array.isArray(response.body.details));
        }

        assert.equal(requeteBaseEffectuee, false);
    } finally {
        User.findById = originalUserFindById;
        Thing.exists = originalThingExists;
    }
});

test('accepte un ObjectId valide pour retirer un favori existant', async () => {
    const originalUserFindById = User.findById;
    const originalUserFindByIdAndUpdate = User.findByIdAndUpdate;
    const productId = '507f1f77bcf86cd799439011';
    const userId = 'abcdef012345678901234567';
    let filtreMiseAJour;

    User.findById = async () => ({ wishlist: [productId] });
    User.findByIdAndUpdate = async (id, update) => {
        assert.equal(id, userId);
        filtreMiseAJour = update;
    };

    try {
        const response = creerReponse();
        await toggleWishlist({
            body: { productId },
            auth: { userId }
        }, response);

        assert.equal(response.statusCode, 200);
        assert.equal(response.body.isFavorite, false);
        assert.deepEqual(filtreMiseAJour, { $pull: { wishlist: productId } });
    } finally {
        User.findById = originalUserFindById;
        User.findByIdAndUpdate = originalUserFindByIdAndUpdate;
    }
});
