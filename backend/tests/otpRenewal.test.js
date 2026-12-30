process.env.OTP_ENCRYPTION_KEY = process.env.OTP_ENCRYPTION_KEY || Buffer.alloc(32, 7).toString('hex');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const mongoose = require('mongoose');
const Order = require('../models/Order');
const orderController = require('../controller/order');
const {
    chiffrerCodeOtp,
    dechiffrerCodeOtp,
    OTP_VALIDITY_MS
} = require('../utilitaire/otp');

const ID_ACHETEUR = '507f1f77bcf86cd799439011';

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

async function executerRenouvellement(t, sousCommande, acheteurId = ID_ACHETEUR) {
    const ancienneFindOne = Order.findOne;
    const ancienneStartSession = mongoose.startSession;
    let sauvegardes = 0;
    let transactionActive = false;
    const session = {
        startTransaction() {
            transactionActive = true;
        },
        inTransaction() {
            return transactionActive;
        },
        async commitTransaction() {
            transactionActive = false;
        },
        async abortTransaction() {
            transactionActive = false;
        },
        async endSession() {
            transactionActive = false;
        }
    };
    const commande = {
        acheteurId,
        vendorsOrders: [sousCommande],
        async save() {
            sauvegardes += 1;
        }
    };

    Order.findOne = filtre => {
        assert.deepEqual(filtre, { 'vendorsOrders.colisGroupId': 'COLIS-TEST-1' });
        return {
            session: async sessionRequete => {
                assert.equal(sessionRequete, session);
                return commande;
            }
        };
    };
    mongoose.startSession = async () => session;
    t.after(() => {
        Order.findOne = ancienneFindOne;
        mongoose.startSession = ancienneStartSession;
    });

    const response = creerReponse();
    await orderController.renouvelerCodeOtpLivraison({
        params: { colisGroupId: 'COLIS-TEST-1' },
        auth: { userId: ID_ACHETEUR, role: 'acheteur' }
    }, response);

    return { response, sousCommande, get sauvegardes() { return sauvegardes; } };
}

test('renouvelle un code expiré, chiffre le nouveau et remet les essais à zéro', async t => {
    const codeExpire = chiffrerCodeOtp('123456');
    const sousCommande = {
        colisGroupId: 'COLIS-TEST-1',
        statutVendeur: 'prise en charge',
        codeOtp: codeExpire,
        codeOtpExpiresAt: new Date(Date.now() - 1000),
        codeOtpFailedAttempts: 4,
        codeOtpLockedUntil: new Date(Date.now() + 60_000),
        codeOtpRegenerationCount: 0
    };

    const { response, sauvegardes } = await executerRenouvellement(t, sousCommande);

    assert.equal(response.statusCode, 200);
    assert.match(response.body.message, /nouveau code/i);
    assert.notEqual(sousCommande.codeOtp, codeExpire);
    assert.match(dechiffrerCodeOtp(sousCommande.codeOtp), /^\d{6}$/);
    assert.ok(Math.abs(sousCommande.codeOtpExpiresAt.getTime() - (Date.now() + OTP_VALIDITY_MS)) < 5000);
    assert.equal(sousCommande.codeOtpFailedAttempts, 0);
    assert.equal(sousCommande.codeOtpLockedUntil, null);
    assert.equal(sousCommande.codeOtpRegenerationCount, 1);
    assert.equal(sauvegardes, 1);
});

test('une répétition réseau ne remplace pas un code encore actif', async t => {
    const codeActif = chiffrerCodeOtp('654321');
    const sousCommande = {
        colisGroupId: 'COLIS-TEST-1',
        statutVendeur: 'prise en charge',
        codeOtp: codeActif,
        codeOtpExpiresAt: new Date(Date.now() + 60_000),
        codeOtpFailedAttempts: 2,
        codeOtpRegenerationCount: 1
    };

    const { response, sauvegardes } = await executerRenouvellement(t, sousCommande);

    assert.equal(response.statusCode, 200);
    assert.match(response.body.message, /déjà valide/i);
    assert.equal(sousCommande.codeOtp, codeActif);
    assert.equal(sousCommande.codeOtpRegenerationCount, 1);
    assert.equal(sauvegardes, 0);
});

test('refuse un colis appartenant à un autre acheteur', async t => {
    const sousCommande = {
        colisGroupId: 'COLIS-TEST-1',
        statutVendeur: 'prise en charge',
        codeOtp: null,
        codeOtpExpiresAt: null,
        codeOtpRegenerationCount: 0
    };

    const { response, sauvegardes } = await executerRenouvellement(
        t,
        sousCommande,
        '507f1f77bcf86cd799439099'
    );

    assert.equal(response.statusCode, 403);
    assert.equal(sauvegardes, 0);
});

test('bloque au-delà de deux renouvellements par colis', async t => {
    const sousCommande = {
        colisGroupId: 'COLIS-TEST-1',
        statutVendeur: 'prise en charge',
        codeOtp: null,
        codeOtpExpiresAt: null,
        codeOtpRegenerationCount: 2
    };

    const { response, sauvegardes } = await executerRenouvellement(t, sousCommande);

    assert.equal(response.statusCode, 429);
    assert.match(response.body.error, /limite de renouvellements/i);
    assert.equal(sauvegardes, 0);
});
