//MODELE POUR PRODUIT 

const mongoose = require('mongoose');


//VARIANTES DES TAILLES POUR LES VÊTEMENTS
const varianteSchema = new mongoose.Schema({
    taille: { type: String, required: true }, // Ex: "M", "42", "XL"
    stock: { type: Number, required: true, min: 0, default: 0 }
});

const thingSchema = mongoose.Schema({
    nom : { type: String, required: true },
    description : { type: String, required: true },
    image : { type: String, required: true },
    image1: { type: String, },
    image2: { type: String, },
    image3: { type: String, },
    prix : { type: Number, required: true },
    vendeurId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },

    variantes: [varianteSchema], // Liste des variantes de taille
    devise: { type: String, required: true, trim: true, default: 'FC',
        enum: ['FC', 'USD'] // Ex: 'FC' (Franc congolais), 'USD' (Dollar US)
    },
    
    stock: { type: Number, required: true, default: 10 },
    categorie: { 
        type: String, 
        required: [true, 'La catégorie est obligatoire'],
        trim: true,
        //  catégories autorisées
        enum: ['Électronique', 'Vêtements', 'Alimentation', 'Maison', 'Autres','téléphone', 'chaussures', 'accessoires', 'bijoux', 'beauté', 'accessoire de mode',
             'parfum', 'decorations', 'électronique', 'informatique', 'meubles', 'sport', 'loisirs', 'jardinage', 'outils', 'jouets', 'livres','vêtements pour enfants',
              'vêtements pour femmes', 'vêtements pour hommes', 'pièces de rechange', 'épicerie', 'complement alimentaire', 'fournitures scolaires', 'bureau'] 
    },

    // Archive une fiche sans supprimer les références des commandes, favoris et avis.
    estArchive: { type: Boolean, default: false, index: true },
    archiveLe: { type: Date, default: null },

    // 📊 CHAMPS COMPTEURS (Optimisation) pour avis 
    totalRatingSum: { type: Number, default: 0 }, // somme_notes (ex: 85)
    numReviews: { type: Number, default: 0 },     // nombre_avis (ex: 20)
    averageRating: { type: Number, default: 0 }   // moyenne direct (ex: 4.25)
    
});                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         

module.exports = mongoose.model('Thing', thingSchema);