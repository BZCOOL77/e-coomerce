const assert = require("node:assert/strict"); // Importe les assertions strictes du testeur intégré à Node.js.
const { test } = require("node:test"); // Importe le lanceur de tests natif de Node.js.
const { addReview } = require("../controller/review"); // Charge le contrôleur sans ouvrir de connexion à MongoDB.

function creerReponse() { // Crée une réponse HTTP minimale pour tester les validations avant l'accès à la base.
    return { // Retourne les méthodes utilisées par le contrôleur.
        statusCode: null, // Conserve le code HTTP renvoyé par la validation.
        body: null, // Conserve le corps JSON renvoyé par la validation.
        status(code) { // Simule res.status d'Express.
            this.statusCode = code; // Enregistre le code HTTP demandé.
            return this; // Permet l'appel chaîné à json.
        }, // Termine la méthode status.
        json(body) { // Simule res.json d'Express.
            this.body = body; // Enregistre la réponse JSON.
            return this; // Renvoie la réponse pour respecter le comportement Express.
        } // Termine la méthode json.
    }; // Termine la réponse HTTP de test.
} // Termine la création de la réponse de test.

test("refuse un commentaire qui n'est pas une chaîne", async () => { // Vérifie que les objets ne sont pas acceptés comme avis.
    const response = creerReponse(); // Prépare la réponse simulée.
    await addReview({ body: { comment: { html: "<script>" } }, auth: { userId: "utilisateur-test" } }, response); // Envoie une valeur structurée invalide sans atteindre MongoDB.
    assert.equal(response.statusCode, 400); // Vérifie le rejet de l'entrée invalide.
    assert.equal(response.body.error, "Le commentaire doit être du texte."); // Vérifie le message de validation.
}); // Termine le test de validation du type.

test("refuse un commentaire de plus de mille caractères", async () => { // Vérifie la limite imposée aux avis.
    const response = creerReponse(); // Prépare la réponse simulée.
    const comment = "a".repeat(1001); // Crée un commentaire dépassant la limite d'un caractère.
    await addReview({ body: { comment }, auth: { userId: "utilisateur-test" } }, response); // Envoie l'avis trop long sans atteindre MongoDB.
    assert.equal(response.statusCode, 400); // Vérifie que l'API refuse le commentaire trop long.
    assert.equal(response.body.error, "Le commentaire ne peut pas dépasser 1000 caractères."); // Vérifie le message explicite.
}); // Termine le test de limite de longueur.
