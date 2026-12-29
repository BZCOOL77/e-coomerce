process.env.OTP_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('hex'); // Fournit une clé de test avant le chargement de la configuration OTP.
const assert = require('node:assert/strict'); // Importe les assertions strictes du testeur intégré à Node.js.
const { test } = require('node:test'); // Importe le lanceur de tests natif de Node.js.
const { genererCodeOtp, chiffrerCodeOtp, dechiffrerCodeOtp, comparerCodeOtp, calculerProchaineTentativeOtp, obtenirExpirationOtp, OTP_LOCK_DURATION_MS } = require('../utilitaire/otp'); // Charge les fonctions OTP à vérifier.

test('génère des codes à six chiffres', () => { // Vérifie la longueur et le format des codes générés.
    const codeOtp = genererCodeOtp(); // Génère un code aléatoire de test.
    assert.match(codeOtp, /^\d{6}$/); // Vérifie que le résultat contient exactement six chiffres.
}); // Termine le test de génération.

test('chiffre, déchiffre et compare les codes OTP', () => { // Vérifie le chiffrement authentifié et la comparaison de codes.
    const codeOtp = '123456'; // Définit un code de test sans secret réel.
    const valeurChiffree = chiffrerCodeOtp(codeOtp); // Chiffre le code avant son stockage.
    assert.notEqual(valeurChiffree, codeOtp); // Vérifie que la valeur stockée diffère du code en clair.
    assert.equal(dechiffrerCodeOtp(valeurChiffree), codeOtp); // Vérifie que le code peut être restitué pour l’acheteur.
    assert.equal(comparerCodeOtp(codeOtp, valeurChiffree), true); // Vérifie qu’un code correct est accepté.
    assert.equal(comparerCodeOtp('654321', valeurChiffree), false); // Vérifie qu’un code différent est rejeté.
}); // Termine le test du chiffrement et de la comparaison.

test('refuse les codes OTP stockés en clair', () => { // Vérifie que seuls les codes chiffrés sont acceptés.
    assert.throws(() => dechiffrerCodeOtp('123456')); // Refuse un code qui n’a pas le marqueur du chiffrement courant.
    assert.throws(() => comparerCodeOtp('123456', '123456')); // Refuse également une comparaison avec une valeur stockée en clair.
}); // Termine le test du refus des codes en clair.

test('rejette un OTP chiffré qui a été modifié', () => { // Vérifie que le tag AES-GCM détecte toute altération du stockage.
    const parties = chiffrerCodeOtp('123456').split(':'); // Crée puis sépare un OTP de test chiffré.
    parties[4] = parties[4].replace(/^./, parties[4][0] === '0' ? '1' : '0'); // Modifie un caractère du texte chiffré.
    assert.throws(() => dechiffrerCodeOtp(parties.join(':'))); // Vérifie que le déchiffrement authentifié échoue.
    parties[0] = 'legacy'; // Altère aussi le marqueur de version pour tester le refus des valeurs non numériques.
    assert.throws(() => dechiffrerCodeOtp(parties.join(':'))); // Vérifie qu’un marqueur altéré n’est pas traité comme une valeur valide.
}); // Termine le test d’intégrité du code stocké.

test('utilise uniquement l’expiration enregistrée', () => { // Vérifie qu’aucune date historique n’est utilisée comme solution de repli.
    const dateExpiration = new Date('2026-01-08T00:00:00.000Z'); // Définit une expiration enregistrée déterministe.
    assert.equal(obtenirExpirationOtp({ codeOtpExpiresAt: dateExpiration }).getTime(), dateExpiration.getTime()); // Vérifie la lecture de l’expiration du code courant.
    assert.equal(obtenirExpirationOtp({}), null); // Vérifie qu’un code sans expiration enregistrée est invalide.
}); // Termine le test de l’expiration explicite.

test('bloque après cinq échecs puis remet le compteur à zéro après cinq minutes', () => { // Vérifie le seuil choisi et la durée du blocage.
    const maintenant = new Date('2026-01-01T00:00:00.000Z'); // Définit une horloge stable pour le test.
    let echecs = 0; // Initialise le compteur avant toute tentative.
    let verrouillage = null; // Initialise l’état sans blocage.
    for (let index = 0; index < 4; index += 1) { // Simule les quatre premiers codes erronés.
        const resultat = calculerProchaineTentativeOtp(echecs, verrouillage, maintenant); // Calcule l’état après chaque tentative.
        assert.equal(resultat.seuilAtteint, false); // Vérifie que les quatre premiers essais ne bloquent pas.
        echecs = resultat.nombreEchecs; // Prépare le compteur pour la tentative suivante.
        verrouillage = resultat.verrouilleJusqua; // Conserve l’état de verrouillage calculé.
    } // Termine la simulation des quatre premiers échecs.
    const cinquiemeTentative = calculerProchaineTentativeOtp(echecs, verrouillage, maintenant); // Simule le cinquième code erroné.
    assert.equal(cinquiemeTentative.seuilAtteint, true); // Vérifie que le cinquième échec déclenche le blocage.
    assert.equal(cinquiemeTentative.verrouilleJusqua.getTime(), maintenant.getTime() + OTP_LOCK_DURATION_MS); // Vérifie le blocage de cinq minutes.
    const apresBlocage = new Date(cinquiemeTentative.verrouilleJusqua.getTime() + 1); // Avance l’horloge au-delà du blocage.
    const nouvelleTentative = calculerProchaineTentativeOtp(cinquiemeTentative.nombreEchecs, cinquiemeTentative.verrouilleJusqua, apresBlocage); // Calcule le compteur après la période d’attente.
    assert.equal(nouvelleTentative.nombreEchecs, 1); // Vérifie que le compteur recommence après le blocage.
    assert.equal(nouvelleTentative.seuilAtteint, false); // Vérifie qu’une nouvelle période de tentatives peut commencer.
}); // Termine le test du blocage après échecs.
