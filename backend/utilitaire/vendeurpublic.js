// LISTE BLANCHE ET SÉRIALISEUR DES INFORMATIONS VENDEUR EXPOSÉES PUBLIQUEMENT.
const CHAMPS_BOUTIQUE_PUBLICS = [
    'nomBoutique',
    'descriptionBoutique',
    'categorieBoutique',
    'villeBoutique',
    'communeBoutique',
    'photoBoutique'
];

const PROJECTION_VENDEUR_PUBLIC = [
    'nom',
    ...CHAMPS_BOUTIQUE_PUBLICS.map(champ => `boutique.${champ}`)
].join(' ');

const serialiserVendeurPublic = vendeur => {
    if (!vendeur) return null;

    const donnees = typeof vendeur.toObject === 'function' ? vendeur.toObject() : vendeur;
    const boutiqueSource = donnees.boutique || {};
    const boutique = {};

    for (const champ of CHAMPS_BOUTIQUE_PUBLICS) {
        if (boutiqueSource[champ] !== undefined) {
            boutique[champ] = boutiqueSource[champ];
        }
    }

    return {
        _id: donnees._id,
        nom: donnees.nom,
        boutique
    };
};

module.exports = { PROJECTION_VENDEUR_PUBLIC, serialiserVendeurPublic };
