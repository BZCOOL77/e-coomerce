class MongoRateLimitStore { // Implémente le store partagé attendu par express-rate-limit avec MongoDB.
    constructor(connection) { // Reçoit la connexion Mongoose déjà utilisée par l'application.
        this.connection = connection; // Conserve la connexion sans ouvrir une base supplémentaire.
        this.windowMs = 60 * 1000; // Définit une valeur sûre avant l'initialisation par le limiteur.
        this.localKeys = false; // Indique que les clés sont partagées par les instances connectées à MongoDB.
        this.collectionPromise = null; // Met en cache la collection après l'ouverture de la connexion.
    } // Termine l'initialisation du store.

    init(options) { // Reçoit la fenêtre configurée dans express-rate-limit.
        this.windowMs = options.windowMs; // Utilise la même durée pour les documents MongoDB et le limiteur.
    } // Termine l'initialisation du store par express-rate-limit.

    async getCollection() { // Ouvre la collection au premier accès, après la connexion MongoDB.
        if (!this.collectionPromise) { // Évite les initialisations simultanées de la même collection.
            this.collectionPromise = this.connection.asPromise() // Attend que la connexion Mongoose soit disponible.
                .then(async connection => { // Récupère la collection une fois MongoDB connecté.
                    const collection = connection.db.collection("login_rate_limits"); // Utilise une collection dédiée au quota de connexion.
                    await collection.updateMany( // Convertit les compteurs existants vers les noms français avant leur prochaine utilisation.
                        { hits: { $exists: true }, resetAt: { $exists: true } }, // Cible uniquement les documents encore dans l'ancien format.
                        [ // Utilise un pipeline atomique pour recopier puis retirer les anciens champs.
                            { $set: { tentatives: "$hits", expireLe: "$resetAt" } }, // Copie le compteur et son expiration vers les champs français.
                            { $unset: ["hits", "resetAt"] } // Retire les anciens champs après leur conversion.
                        ] // Termine le pipeline de conversion.
                    ); // Termine la conversion des compteurs existants.
                    await collection.createIndex({ expireLe: 1 }, { expireAfterSeconds: 0, name: "limites_connexion_expire_le" }); // Supprime automatiquement les compteurs expirés.
                    return collection; // Rend la collection prête aux opérations atomiques.
                }) // Termine l'ouverture de la collection.
                .catch(error => { // Permet une nouvelle tentative si l'ouverture ou l'indexation échoue.
                    this.collectionPromise = null; // N'enregistre jamais un échec comme une initialisation valide.
                    throw error; // Propage explicitement l'erreur au gestionnaire Express.
                }); // Termine la gestion de l'initialisation.
        } // Termine la vérification du cache.
        return this.collectionPromise; // Renvoie la collection initialisée ou l'ouverture en cours.
    } // Termine la récupération de la collection.

    async get(key) { // Permet au limiteur de lire le compteur courant d'une adresse IP.
        const collection = await this.getCollection(); // Attend la disponibilité du store partagé.
        const document = await collection.findOne({ _id: key }); // Cherche le compteur associé à cette clé.
        if (!document || document.expireLe <= new Date()) { // Ignore un compteur absent ou dont la fenêtre est terminée.
            return undefined; // Signale qu'aucun compteur actif n'existe.
        } // Termine la vérification de l'expiration.
        return { totalHits: document.tentatives, resetTime: document.expireLe }; // Renvoie le format attendu par express-rate-limit.
    } // Termine la lecture du compteur.

    async increment(key) { // Incrémente atomiquement le compteur pour supporter plusieurs instances.
        const collection = await this.getCollection(); // Attend la disponibilité du store partagé.
        const now = new Date(); // Fixe une seule heure de référence pour cette opération.
        const nouvelleExpiration = new Date(now.getTime() + this.windowMs); // Calcule l'expiration d'une nouvelle fenêtre.
        for (let attempt = 0; attempt < 3; attempt += 1) { // Réessaie brièvement en cas de création concurrente du même compteur.
            try { // Capture uniquement le conflit d'identifiant de la création concurrente.
                const document = await collection.findOneAndUpdate( // Modifie un document et renvoie son état atomique après mise à jour.
                    { _id: key }, // Utilise l'adresse IP normalisée comme identifiant unique.
                    [{ $set: { // Utilise un pipeline atomique pour renouveler ou incrémenter la fenêtre.
                        tentatives: { $cond: [{ $gt: ["$expireLe", now] }, { $add: [{ $ifNull: ["$tentatives", 0] }, 1] }, 1] }, // Incrémente si actif, sinon démarre à une tentative.
                        expireLe: { $cond: [{ $gt: ["$expireLe", now] }, "$expireLe", nouvelleExpiration] } // Garde l'expiration active ou démarre une nouvelle fenêtre.
                    } }], // Termine les mises à jour atomiques du document.
                    { upsert: true, returnDocument: "after", includeResultMetadata: false } // Crée le compteur absent et récupère sa valeur après incrément.
                ); // Termine la mise à jour du compteur.
                if (!document) { // Vérifie que MongoDB a bien renvoyé le document mis à jour.
                    throw new Error("MongoDB n'a pas renvoyé le compteur de limitation."); // Signale explicitement une réponse incohérente du store.
                } // Termine la vérification du document.
                return { totalHits: document.tentatives, resetTime: document.expireLe }; // Renvoie le quota et sa date de réinitialisation.
            } catch (error) { // Examine l'erreur émise par l'opération atomique.
                if (error.code !== 11000 || attempt === 2) { // Ne réessaie que les collisions d'upsert, au plus deux fois.
                    throw error; // Propagate toute erreur réelle au gestionnaire Express.
                } // Termine la vérification de la collision d'upsert.
            } // Termine la tentative d'incrément.
        } // Termine les tentatives de résolution d'une collision concurrente.
        throw new Error("Impossible d'incrémenter le compteur de limitation MongoDB."); // Évite un résultat de succès si aucune tentative n'aboutit.
    } // Termine l'incrément atomique.

    async decrement(key) { // Retire du quota les requêtes que le middleware juge réussies.
        const collection = await this.getCollection(); // Attend la disponibilité du store partagé.
        await collection.updateOne({ _id: key, tentatives: { $gt: 0 } }, { $inc: { tentatives: -1 } }); // Empêche le compteur de devenir négatif.
    } // Termine la décrémentation.

    async resetKey(key) { // Réinitialise le compteur d'une seule adresse IP.
        const collection = await this.getCollection(); // Attend la disponibilité du store partagé.
        await collection.deleteOne({ _id: key }); // Supprime le compteur de cette adresse IP.
    } // Termine la réinitialisation d'une clé.

    async resetAll() { // Implémente l'opération de réinitialisation globale du store.
        const collection = await this.getCollection(); // Attend la disponibilité du store partagé.
        await collection.deleteMany({}); // Supprime tous les compteurs de limitation de connexion.
    } // Termine la réinitialisation globale.

    shutdown() { // Respecte l'interface du store sans fermer la connexion Mongo partagée de l'application.
    } // Termine l'arrêt du store sans affecter les autres services.
} // Termine la définition du store MongoDB.

module.exports = MongoRateLimitStore; // Expose le store pour le middleware et les tests.
