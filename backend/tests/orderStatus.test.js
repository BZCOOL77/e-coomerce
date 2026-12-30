const assert = require("node:assert/strict"); // Importe les assertions strictes du testeur intégré à Node.js.
const { test } = require("node:test"); // Importe le lanceur de tests natif de Node.js.
process.env.OTP_ENCRYPTION_KEY = process.env.OTP_ENCRYPTION_KEY || Buffer.alloc(32, 7).toString("hex"); // Fournit une clé de test avant le chargement du contrôleur.
const Order = require("../models/Order"); // Charge le modèle sans ouvrir de connexion à MongoDB.
const Expedition = require("../models/expedition"); // Charge le modèle de suivi des colis sans ouvrir de connexion.
const Thing = require("../models/Thing"); // Permet de simuler un produit sans stock sans contacter MongoDB.
const { updateColisStatutBodySchema, confirmerRemiseRamassageBodySchema } = require("../zodeschema/order"); // Charge les validations de statut et de remise.
const orderController = require("../controller/order"); // Charge le contrôleur pour vérifier les refus avant toute connexion à MongoDB.

test("accepte les nouveaux statuts canoniques dans le modèle et le schéma API", () => { // Vérifie que les changements peuvent être persistés.
    const vendorSchema = Order.schema.path("vendorsOrders").schema; // Récupère le schéma Mongoose des sous-commandes vendeur.
    const itemSchema = vendorSchema.path("items").schema; // Récupère le schéma des articles de commande.
    const statutsCommande = vendorSchema.path("statutVendeur").enumValues; // Lit les statuts autorisés pour le colis vendeur.
    const statutsArticle = itemSchema.path("statut").enumValues; // Lit les statuts autorisés pour un article.
    const statutsExpedition = Expedition.schema.path("statut").enumValues; // Lit les statuts autorisés pour le suivi logistique.
    const statutsAttendus = ["Prêt pour ramassage", "attribuée a un livreur", "annulée par le vendeur"]; // Définit les nouveaux libellés demandés.

    for (const statut of statutsAttendus) { // Vérifie chaque statut dans les deux niveaux du modèle.
        assert.ok(statutsCommande.includes(statut)); // Confirme la persistance sur le colis vendeur.
        assert.ok(statutsArticle.includes(statut)); // Confirme la persistance sur l'article.
        assert.ok(statutsExpedition.includes(statut)); // Confirme la persistance dans le suivi logistique.
    } // Termine les vérifications du modèle.

    for (const statut of statutsAttendus.slice(0, 2)) { // Les deux statuts de progression sont modifiables via le schéma API.
        const resultat = updateColisStatutBodySchema.safeParse({ statut }); // Valide chaque nouveau statut de progression.
        assert.equal(resultat.success, true); // Confirme son acceptation par l'API.
        assert.equal(resultat.data.statut, statut); // Confirme qu'il est conservé sous sa forme canonique.
    } // Termine les vérifications du schéma API.
}); // Termine le test des nouveaux statuts.

test("refuse les anciens noms de statuts", () => { // Vérifie que les valeurs retirées ne passent plus la validation API ou modèle.
    const anciensStatuts = ["expédiée", "attribuéeAlivreur", "annulée"]; // Liste les valeurs dont la compatibilité a été retirée.
    const vendorSchema = Order.schema.path("vendorsOrders").schema; // Récupère le schéma du colis vendeur.
    const itemSchema = vendorSchema.path("items").schema; // Récupère le schéma de l'article.
    const enumStatuts = [vendorSchema.path("statutVendeur").enumValues, itemSchema.path("statut").enumValues, Expedition.schema.path("statut").enumValues]; // Regroupe les énumérations pertinentes.

    for (const ancienStatut of anciensStatuts) { // Vérifie que chaque ancienne valeur est absente.
        assert.equal(updateColisStatutBodySchema.safeParse({ statut: ancienStatut }).success, false); // Refuse l'ancien nom à l'entrée de l'API.
        for (const statutsAutorises of enumStatuts) { // Vérifie l'ensemble des modèles concernés.
            assert.equal(statutsAutorises.includes(ancienStatut), false); // Refuse l'ancien nom lors de la validation du modèle.
        } // Termine la vérification des énumérations.
    } // Termine la vérification des anciens noms.
}); // Termine le test de suppression de compatibilité.

test("valide le code de remise et stocke séparément les confirmations des deux parties", () => { // Vérifie la structure du nouveau protocole de remise.
    const vendorSchema = Order.schema.path("vendorsOrders").schema; // Récupère la sous-commande vendeur.
    const remiseSchema = vendorSchema.path("remiseRamassage").schema; // Récupère les champs dédiés à la remise vendeur-livreur.

    assert.equal(confirmerRemiseRamassageBodySchema.safeParse({ codeRamassage: "123456" }).success, true); // Accepte un code au format attendu.
    assert.equal(confirmerRemiseRamassageBodySchema.safeParse({ codeRamassage: "12345" }).success, false); // Refuse un code trop court.
    assert.equal(confirmerRemiseRamassageBodySchema.safeParse({ codeRamassage: "12345a" }).success, false); // Refuse un code qui contient autre chose que des chiffres.
    assert.ok(remiseSchema.path("vendeurConfirmePar")); // Garde l'identité du vendeur ayant validé le code.
    assert.ok(remiseSchema.path("vendeurConfirmeLe")); // Garde l'heure de la confirmation vendeur.
    assert.ok(remiseSchema.path("livreurConfirmePar")); // Garde l'identité du livreur ayant confirmé la réception.
    assert.ok(remiseSchema.path("livreurConfirmeLe")); // Garde l'heure de la confirmation livreur.
}); // Termine le test de validation de remise.

test("refuse les changements directs vers l'attribution et la prise en charge", async () => { // Vérifie que l'ancienne route ne contourne pas la remise à deux confirmations.
    for (const statut of ["attribuée a un livreur", "prise en charge"]) { // Teste les deux états qui doivent passer par leur flux dédié.
        const response = {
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
        await orderController.updateColisStatut({
            params: { colisGroupId: "SC-TEST-123" },
            body: { statut },
            auth: { userId: "0123456789abcdef01234567", role: "livreur" }
        }, response);
        assert.equal(response.statusCode, 409); // La transition directe est rejetée avant d'ouvrir une session MongoDB.
        assert.match(response.body.error, /processus|réservation/i); // Le message oriente vers le flux métier autorisé.
    }

    const response = {
        statusCode: null,
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(body) {
            this.body = body;
            return this;
        }
    };
    await orderController.updateColisStatut({
        params: { colisGroupId: "SC-TEST-123" },
        body: { statut: "Prêt pour ramassage" },
        auth: { userId: "0123456789abcdef01234567", role: "livreur" }
    }, response);
    assert.equal(response.statusCode, 403); // Le statut accentué reste réservé au vendeur après normalisation.
}); // Termine le test de blocage des transitions directes.

test("inclut le nom du produit dans l'erreur quand le stock est épuisé", async () => { // Vérifie le message affiché à l'acheteur quand le dernier stock est parti.
    const originalFindById = Thing.findById; // Conserve la méthode Mongoose pour restaurer le test après son exécution.
    const productId = "0123456789abcdef01234567"; // Utilise un identifiant valide sans créer de document en base.
    Thing.findById = async () => ({
        _id: productId,
        nom: "Lampe de bureau",
        devise: "FC",
        prix: 100,
        vendeurId: "abcdef012345678901234567",
        stock: 0,
        variantes: [],
        save: async () => {}
    });

    const response = {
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
    try {
        await orderController.createOrder({
            body: {
                articles: [{ produitId: productId, quantite: 1, taille: null }],
                adresseLivraison: {
                    commune: "LUBUMBASHI",
                    quartier: "Centre",
                    avenue: "Avenue test",
                    telephone: "+243000000000"
                }
            }
        }, response);
    } finally {
        Thing.findById = originalFindById; // Évite que le faux produit affecte les autres tests.
    }

    assert.equal(response.statusCode, 400); // La commande reste refusée lorsque le stock est à zéro.
    assert.match(response.body.error, /Lampe de bureau/); // Le nom précis du produit figure dans l'erreur.
    assert.match(response.body.error, /stock insuffisant/i); // Le motif du refus reste explicite.
}); // Termine le test du nom de produit dans l'erreur de stock.
