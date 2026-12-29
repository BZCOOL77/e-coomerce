const { createCipheriv, createDecipheriv, randomBytes, randomInt, timingSafeEqual } = require('crypto'); // Importe les primitives cryptographiques natives de Node.js.
const encryptionKey = require('../config/otp'); // Charge la clé dédiée au chiffrement des codes OTP.

const OTP_PREFIX = 'otp:v1'; // Marque les valeurs chiffrées pour reconnaître leur format.
const OTP_VALIDITY_MS = 7 * 24 * 60 * 60 * 1000; // Définit une validité de sept jours après la prise en charge.
const OTP_MAX_FAILED_ATTEMPTS = 5; // Limite à cinq les tentatives erronées avant blocage.
const OTP_LOCK_DURATION_MS = 5 * 60 * 1000; // Bloque les vérifications pendant cinq minutes après le seuil.

function genererCodeOtp() { // Génère un code OTP à six chiffres avec un générateur cryptographique.
    return randomInt(100000, 1000000).toString(); // Tire uniformément un entier de 100000 à 999999.
} // Termine la fonction de génération d’OTP.

function chiffrerCodeOtp(codeOtp) { // Chiffre le code OTP afin qu’il ne soit pas stocké en clair.
    const iv = randomBytes(12); // Crée un vecteur d’initialisation unique pour AES-GCM.
    const cipher = createCipheriv('aes-256-gcm', encryptionKey, iv); // Initialise le chiffrement authentifié avec AES-256-GCM.
    const contenuChiffre = Buffer.concat([cipher.update(codeOtp, 'utf8'), cipher.final()]); // Chiffre les chiffres du code en UTF-8.
    return `${OTP_PREFIX}:${iv.toString('hex')}:${cipher.getAuthTag().toString('hex')}:${contenuChiffre.toString('hex')}`; // Stocke version, IV, tag et contenu chiffré.
} // Termine la fonction de chiffrement de l’OTP.

function dechiffrerCodeOtp(valeurStockee) { // Déchiffre uniquement les valeurs OTP chiffrées au format courant.
    if (typeof valeurStockee !== 'string' || valeurStockee.length === 0) { // Vérifie que la valeur stockée est une chaîne non vide.
        throw new Error('Stored OTP value is invalid.'); // Signale une donnée OTP invalide au lieu d’un succès trompeur.
    } // Termine la validation de la valeur stockée.
    if (!valeurStockee.startsWith(`${OTP_PREFIX}:`)) { // Exige le marqueur de chiffrement courant pour chaque OTP stocké.
        throw new Error('Stored OTP value has an unsupported format.'); // Refuse toute valeur en clair ou tout format inattendu.
    } // Termine le contrôle strict du format chiffré.

    const parties = valeurStockee.split(':'); // Sépare la version, l’IV, le tag et le contenu chiffré.
    if (parties.length !== 5 || parties[0] !== 'otp' || parties[1] !== 'v1') { // Vérifie la structure versionnée du stockage.
        throw new Error('Stored OTP value has an unsupported format.'); // Refuse un format chiffré inattendu.
    } // Termine la validation du format versionné.

    const ivHex = parties[2]; // Récupère l’IV encodé en hexadécimal.
    const tagHex = parties[3]; // Récupère le tag d’authentification encodé en hexadécimal.
    const contenuHex = parties[4]; // Récupère le texte chiffré encodé en hexadécimal.
    if (!/^[0-9a-f]{24}$/i.test(ivHex) || !/^[0-9a-f]{32}$/i.test(tagHex) || !/^[0-9a-f]{12}$/i.test(contenuHex)) { // Valide les longueurs attendues pour un OTP de six chiffres.
        throw new Error('Stored OTP value is malformed.'); // Refuse les données tronquées ou mal formées.
    } // Termine la validation des composants chiffrés.

    const decipher = createDecipheriv('aes-256-gcm', encryptionKey, Buffer.from(ivHex, 'hex')); // Initialise AES-GCM avec la clé et l’IV stockés.
    decipher.setAuthTag(Buffer.from(tagHex, 'hex')); // Fournit le tag qui authentifie le contenu chiffré.
    return Buffer.concat([decipher.update(Buffer.from(contenuHex, 'hex')), decipher.final()]).toString('utf8'); // Vérifie le tag et restitue le code OTP.
} // Termine la fonction de déchiffrement de l’OTP.

function comparerCodeOtp(codeFourni, valeurStockee) { // Compare un code fourni au code stocké sans comparaison à temps variable.
    if (typeof codeFourni !== 'string') { // Refuse les entrées qui ne sont pas des chaînes.
        return false; // Indique un échec de comparaison pour un type inattendu.
    } // Termine la validation du type fourni.
    const codeAttendu = dechiffrerCodeOtp(valeurStockee); // Récupère le code attendu en mémoire pour la comparaison.
    const tamponFourni = Buffer.from(codeFourni, 'utf8'); // Convertit le code fourni en octets.
    const tamponAttendu = Buffer.from(codeAttendu, 'utf8'); // Convertit le code attendu en octets.
    if (tamponFourni.length !== tamponAttendu.length) { // Vérifie les tailles avant l’appel à timingSafeEqual.
        return false; // Évite une exception et rejette les tailles différentes.
    } // Termine la comparaison des longueurs.
    return timingSafeEqual(tamponFourni, tamponAttendu); // Compare les octets avec une durée indépendante de leur contenu.
} // Termine la comparaison sécurisée du code OTP.

function calculerProchaineTentativeOtp(echecsPrecedents, verrouillageOtp, maintenant) { // Calcule le compteur et le blocage après un code erroné.
    const verrouillageExpire = verrouillageOtp && verrouillageOtp <= maintenant; // Détecte la fin d’un blocage précédent.
    const compteurInitial = verrouillageExpire ? 0 : Number(echecsPrecedents || 0); // Repart à zéro après les cinq minutes de blocage.
    const nombreEchecs = compteurInitial + 1; // Ajoute la tentative invalide en cours.
    const seuilAtteint = nombreEchecs >= OTP_MAX_FAILED_ATTEMPTS; // Détermine si le seuil configuré est atteint.
    const verrouilleJusqua = seuilAtteint ? new Date(maintenant.getTime() + OTP_LOCK_DURATION_MS) : null; // Fixe la fin du blocage de cinq minutes.
    return { nombreEchecs, seuilAtteint, verrouilleJusqua }; // Retourne l’état à persister par le contrôleur.
} // Termine le calcul des tentatives OTP.

function obtenirExpirationOtp(sousCommande) { // Lit l’expiration enregistrée pour le code OTP courant.
    if (sousCommande?.codeOtpExpiresAt) { // Utilise l’unique expiration admise pour le code courant.
        const expirationEnregistree = new Date(sousCommande.codeOtpExpiresAt); // Convertit la valeur MongoDB en date.
        return Number.isNaN(expirationEnregistree.getTime()) ? null : expirationEnregistree; // Rejette une date d’expiration invalide.
    } // Termine la lecture de l’expiration enregistrée.
    return null; // Traite tout OTP sans expiration enregistrée comme invalide.
} // Termine le calcul de l’expiration.

module.exports = { genererCodeOtp, chiffrerCodeOtp, dechiffrerCodeOtp, comparerCodeOtp, calculerProchaineTentativeOtp, obtenirExpirationOtp, OTP_VALIDITY_MS, OTP_MAX_FAILED_ATTEMPTS, OTP_LOCK_DURATION_MS }; // Exporte les fonctions et constantes du flux OTP.
