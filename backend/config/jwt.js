const path = require('path');
// Charge le .env du backend quel que soit le dossier depuis lequel le serveur est lancé.
require('dotenv').config({ path: path.resolve(__dirname, '..', '.env') });

const jwtSecret = process.env.JWT_SECRET;

if (!jwtSecret) {
    throw new Error('JWT_SECRET is required. Set it in the backend .env file or environment.');
}

// Refuse les clés trop courtes pour éviter un secret JWT faible.
if (Buffer.byteLength(jwtSecret, 'utf8') < 32) {
    throw new Error('JWT_SECRET must be at least 32 bytes long.');
}

module.exports = jwtSecret;
