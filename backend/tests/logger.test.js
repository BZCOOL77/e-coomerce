const test = require('node:test');
const assert = require('node:assert/strict');
const logger = require('../utilitaire/logger');

test('writes structured error logs and masks sensitive context and credentials', () => {
    const originalConsoleError = console.error;
    const output = [];
    console.error = line => output.push(line);

    try {
        logger.error(
            'commandes',
            'renouveler_otp_livraison',
            'Échec du renouvellement OTP.',
            {
                utilisateurId: '64f000000000000000000001',
                codeOtp: '123456',
                codeErreur: 'E_DATABASE',
                dbUri: 'mongodb://testeur:secret-password@db.example'
            },
            new Error('Connexion impossible à mongodb://testeur:secret-password@db.example avec token=top-secret et email: "acheteur@example.com"')
        );
    } finally {
        console.error = originalConsoleError;
    }

    assert.equal(output.length, 1);
    assert.equal(output[0].includes('\n'), false);

    const entree = JSON.parse(output[0]);
    assert.match(entree.timestamp, /^\d{4}-\d{2}-\d{2}T/);
    assert.equal(entree.level, 'error');
    assert.equal(entree.module, 'commandes');
    assert.equal(entree.operation, 'renouveler_otp_livraison');
    assert.equal(entree.contexte.codeOtp, '[MASKED]');
    assert.equal(entree.contexte.codeErreur, 'E_DATABASE');
    assert.equal(entree.erreur.nom, 'Error');
    assert.doesNotMatch(output[0], /123456|secret-password|top-secret|acheteur@example\.com/);
    assert.match(output[0], /E_DATABASE/);
});

test('writes info and warning entries through their matching console channels', () => {
    const originalConsoleLog = console.log;
    const originalConsoleWarn = console.warn;
    const infoOutput = [];
    const warningOutput = [];
    console.log = line => infoOutput.push(line);
    console.warn = line => warningOutput.push(line);

    try {
        logger.info('serveur', 'demarrage', 'Démarrage du serveur HTTP.');
        logger.warn('serveur', 'retard_fermeture', 'La fermeture prend plus de temps que prévu.');
    } finally {
        console.log = originalConsoleLog;
        console.warn = originalConsoleWarn;
    }

    assert.equal(JSON.parse(infoOutput[0]).level, 'info');
    assert.equal(JSON.parse(warningOutput[0]).level, 'warn');
});
