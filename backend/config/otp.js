const path = require('path'); // Importe path pour résoudre le fichier .env depuis ce module.
require('dotenv').config({ path: path.resolve(__dirname, '..', '.env') }); // Charge le .env du backend quel que soit le dossier courant.

const otpEncryptionKeyHex = process.env.OTP_ENCRYPTION_KEY; // Lit la clé AES dédiée au chiffrement des OTP.

if (!/^[0-9a-fA-F]{64}$/.test(otpEncryptionKeyHex || '')) { // Exige exactement 32 octets encodés en hexadécimal.
    throw new Error('OTP_ENCRYPTION_KEY must be a 32-byte hexadecimal string.'); // Refuse de démarrer avec une clé absente ou invalide.
}

module.exports = Buffer.from(otpEncryptionKeyHex, 'hex'); // Exporte la clé binaire utilisée par AES-256-GCM.
