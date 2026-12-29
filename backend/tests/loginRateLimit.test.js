const assert = require("node:assert/strict"); // Importe les assertions strictes du testeur intégré à Node.js.
const { test } = require("node:test"); // Importe le lanceur de tests natif de Node.js.
const express = require("express"); // Charge Express pour exercer le vrai middleware HTTP.
const createLoginRateLimiter = require("../middleware/loginRateLimit"); // Charge la configuration de limitation dédiée à la connexion.

class TestStore { // Fournit un compteur isolé afin que les tests ne contactent pas MongoDB.
    constructor() { // Initialise un store vide pour chaque scénario.
        this.counts = new Map(); // Stocke localement les tentatives de chaque clé de test.
    } // Termine l'initialisation du store de test.

    init() { // Implémente l'initialisation attendue par express-rate-limit.
    } // Termine l'initialisation du store de test.

    async increment(key) { // Incrémente le compteur associé à la clé utilisée par le limiteur.
        const current = this.counts.get(key) || 0; // Récupère le nombre de requêtes déjà comptées.
        const totalHits = current + 1; // Ajoute la requête courante au compteur.
        this.counts.set(key, totalHits); // Enregistre le nouveau total.
        return { totalHits, resetTime: new Date(Date.now() + 15 * 60 * 1000) }; // Renvoie le résultat conforme au store officiel.
    } // Termine l'incrémentation de test.

    async decrement(key) { // Retire le quota d'une réponse réussie.
        this.counts.set(key, Math.max(0, (this.counts.get(key) || 0) - 1)); // Empêche un compteur négatif.
    } // Termine la décrémentation de test.

    async resetKey(key) { // Supprime la clé ciblée lors d'une réinitialisation.
        this.counts.delete(key); // Efface le compteur de l'adresse IP.
    } // Termine la réinitialisation d'une clé de test.

    async resetAll() { // Supprime tous les compteurs du store de test.
        this.counts.clear(); // Réinitialise la map.
    } // Termine la réinitialisation globale du test.

    shutdown() { // Implémente l'arrêt attendu sans ressource persistante à fermer.
    } // Termine l'arrêt du store de test.
} // Termine le store en mémoire réservé aux tests.

async function demarrerServeur(t, store) { // Démarre une API locale utilisant le vrai limiteur et un store de test.
    const app = express(); // Crée une application isolée pour le scénario courant.
    app.use(express.json()); // Active l'analyse JSON nécessaire à la requête de connexion de test.
    app.post("/connexion", createLoginRateLimiter(store), (req, res) => { // Applique le limiteur avant une réponse simulant la connexion.
        res.status(req.body.reussite ? 200 : 401).json({ ok: Boolean(req.body.reussite) }); // Simule un succès ou un échec d'identifiants.
    }); // Termine la route de test.
    const server = app.listen(0, "127.0.0.1"); // Ouvre un port éphémère accessible uniquement depuis la machine locale.
    t.after(() => new Promise(resolve => { // Ferme le serveur et ses connexions HTTP après le test.
        server.closeAllConnections(); // Évite que les connexions persistantes du client retardent la fermeture.
        server.close(resolve); // Termine l'écoute locale.
    })); // Termine le nettoyage du serveur de test.
    await new Promise((resolve, reject) => { // Attend que le serveur écoute avant d'envoyer des requêtes.
        server.once("listening", resolve); // Résout l'attente dès que le port est ouvert.
        server.once("error", reject); // Échoue explicitement si le serveur ne peut pas démarrer.
    }); // Termine l'attente de démarrage.
    return `http://127.0.0.1:${server.address().port}/connexion`; // Renvoie l'URL locale du point de test.
} // Termine le démarrage du serveur de test.

async function demanderConnexion(url, reussite) { // Envoie une seule tentative HTTP au point de test.
    return fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ reussite }) }); // Retourne la réponse HTTP du vrai middleware.
} // Termine l'envoi de la requête de test.

test("autorise cinq échecs puis renvoie 429 au sixième", async t => { // Vérifie le plafond et la réponse de limitation.
    const url = await demarrerServeur(t, new TestStore()); // Démarre une instance avec un compteur isolé.
    for (let tentative = 0; tentative < 5; tentative += 1) { // Envoie exactement cinq tentatives échouées.
        const reponse = await demanderConnexion(url, false); // Simule un mauvais identifiant ou mot de passe.
        assert.equal(reponse.status, 401); // Vérifie que les cinq premières tentatives arrivent au contrôleur.
    } // Termine les cinq tentatives autorisées.
    const reponseBloquee = await demanderConnexion(url, false); // Envoie une sixième tentative dans la même fenêtre.
    assert.equal(reponseBloquee.status, 429); // Vérifie que le limiteur refuse la sixième tentative.
    assert.match(reponseBloquee.headers.get("ratelimit"), /r=0/); // Vérifie que l'en-tête standard indique un quota épuisé.
}); // Termine le test du seuil de tentatives.

test("ne compte pas les connexions réussies", async t => { // Vérifie que les réponses réussies sont retirées du compteur.
    const url = await demarrerServeur(t, new TestStore()); // Démarre un compteur neuf pour le scénario.
    const reponseReussie = await demanderConnexion(url, true); // Simule une authentification réussie.
    assert.equal(reponseReussie.status, 200); // Vérifie que la connexion réussie passe.
    await new Promise(resolve => setTimeout(resolve, 0)); // Laisse terminer la décrémentation déclenchée à la fin de la réponse.
    for (let tentative = 0; tentative < 5; tentative += 1) { // Envoie cinq tentatives échouées après le succès.
        const reponse = await demanderConnexion(url, false); // Simule un échec de connexion.
        assert.equal(reponse.status, 401); // Vérifie que le succès précédent n'a pas consommé une tentative.
    } // Termine les cinq tentatives échouées.
    const reponseBloquee = await demanderConnexion(url, false); // Envoie une tentative supplémentaire.
    assert.equal(reponseBloquee.status, 429); // Vérifie que seuls les échecs consomment le quota.
}); // Termine le test de non-comptabilisation des succès.
