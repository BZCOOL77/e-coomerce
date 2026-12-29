const { rateLimit } = require("express-rate-limit"); // Importe le middleware officiel de limitation de débit.
const mongoose = require("mongoose"); // Réutilise la connexion MongoDB active de l'application.
const MongoRateLimitStore = require("./mongoRateLimitStore"); // Charge le store partagé entre les instances du backend.

function createLoginRateLimiter(store = new MongoRateLimitStore(mongoose.connection)) { // Permet l'injection d'un store de test sans changer le store de production.
    return rateLimit({ // Crée un limiteur appliqué uniquement à la route de connexion.
        windowMs: 15 * 60 * 1000, // Définit une fenêtre fixe de quinze minutes.
        limit: 5, // Autorise cinq requêtes échouées par IP pendant cette fenêtre.
        skipSuccessfulRequests: true, // Ne conserve pas au quota les réponses de connexion réussies.
        standardHeaders: "draft-8", // Expose les informations de quota dans les en-têtes standard.
        legacyHeaders: false, // Désactive les anciens en-têtes X-RateLimit.
        message: { error: "Trop de tentatives de connexion. Réessayez dans 15 minutes." }, // Renvoie un message explicite lorsque le quota est dépassé.
        store // Utilise le compteur Mongo partagé en production.
    }); // Termine la configuration du limiteur.
} // Termine la fabrique du limiteur de connexion.

module.exports = createLoginRateLimiter; // Expose la fabrique pour la route et les tests ciblés.
