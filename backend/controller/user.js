const User = require("../models/user");//on importe le modèle User pour interagir avec la base de données
const UserHistory = require("../models/userhistorique");//on importe le modèle UserHistory pour interagir avec la base de données
const bcrypt = require("bcryptjs");//on importe bcrypt pour le hachage des mots de passe
const jwt = require("jsonwebtoken");//on importe jsonwebtoken pour la création de tokens d'authentification
const jwtSecret = require("../config/jwt");
const logger = require("../utilitaire/logger");
const { PROJECTION_VENDEUR_PUBLIC, serialiserVendeurPublic } = require("../utilitaire/vendeurpublic");
const {
    inscriptionClientSchema,
    connexionUserSchema,
    updatePasswordSchema,
    devenirVendeurSchema,
    updateProfileClientSchema,
    updateProfileVendeurSchema,
    searchVendeursSchema
} = require("../zodeschema/user");


// Inscription d'un nouvel utilisateur
exports.inscrire = (req, res, next) => {
    const result = inscriptionClientSchema.safeParse(req.body);

    if (!result.success) {
        return res.status(400).json({
            error: result.error.issues[0].message,
            details: result.error.issues.map(issue => ({
                champ: issue.path.join("."),
                message: issue.message
            }))
        });
    }

    const { email, password, nom, prenom } = result.data;

    bcrypt.hash(password, 10)
    .then(hash => {
        const user = new User({
            email,
            password: hash,// on enregistre le mot de passe hashé pour la sécurité
            nom,
            prenom,
            role: 'acheteur', //on force le rôle à "acheteur" pour tous les nouveaux inscrits, même si le frontend envoie autre chose
        
           
            });
            user.save()
            .then(() => res.status(201).json({
                        message: 'Utilisateur créé et connecté !',
                        userId: user._id,
                        role: user.role,// on génère un token dès l'inscription pour connecter directement l'utilisateur après la création de son compte
                        token: jwt.sign(
                            { userId: user._id, role: user.role }, // on inclut aussi le rôle dans le token pour pouvoir l'utiliser dans les middlewares de contrôle d'accès
                            jwtSecret,
                            { expiresIn: '24h' }
                        )
                    }))
            .catch(error => {
                        logger.error('comptes', 'inscription_enregistrer_compte', 'Échec de la sauvegarde du compte nouvellement créé.', {
                            utilisateurId: user._id
                        }, error);
                if (error?.code === 11000 || error?.errors?.email?.kind === 'unique') {
                    return res.status(409).json({ error: 'Cette adresse email est déjà utilisée.' });
                }
                return res.status(500).json({ error: 'Impossible de créer le compte.' });
            });
    })
    .catch(error => {
        logger.error('comptes', 'inscription_hacher_mot_de_passe', 'Échec du hachage du mot de passe pendant l’inscription.', {}, error);
        return res.status(500).json({ error: 'Impossible de créer le compte.' });
    });

};


// Connexion d'un utilisateur existant
exports.seconnecter = (req, res, next) => {
    const result = connexionUserSchema.safeParse(req.body);

    if (!result.success) {
        return res.status(400).json({
            error: result.error.issues[0].message,
            details: result.error.issues.map(issue => ({
                champ: issue.path.join("."),
                message: issue.message
            }))
        });
    }

    const { email, password } = result.data;

    User.findOne({ email })
    .then(user => {
        if (user === null) {
            return res.status(401).json({ error: 'Utilisateur non trouvé !' });
        }
        bcrypt.compare(password, user.password)
        .then(valid => {
            if (!valid) {
                return res.status(401).json({ error: 'Mot de passe incorrect !' });
            }
            res.status(200).json({
                userId: user._id,
                role: user.role,// on renvoie aussi le rôle de l'utilisateur pour que le frontend puisse adapter l'interface
                token: jwt.sign(
                    { userId: user._id, role: user.role }, // on inclut aussi le rôle dans le token pour pouvoir l'utiliser dans les middlewares de contrôle d'accès        
                    jwtSecret,
                    { expiresIn: '24h' }
                )
            });
        })
        .catch(error => {
            logger.error('comptes', 'connexion_verifier_mot_de_passe', 'Échec technique de la vérification du mot de passe.', {
                utilisateurId: user._id
            }, error);
            return res.status(500).json({ error: 'Impossible de se connecter pour le moment.' });
        });
    })
    .catch(error => {
        logger.error('comptes', 'connexion_rechercher_compte', 'Échec de la recherche du compte pendant la connexion.', {}, error);
        return res.status(500).json({ error: 'Impossible de se connecter pour le moment.' });
    });
};


// Déconnexion d'un utilisateur
exports.sedeconnecter = (req, res, next) => {};




//recuperer tout les vendeurs
exports.getAllVendeurs = async (req, res) => {
    try {
        const vendeurs = await User.find({ role: 'vendeur' }, PROJECTION_VENDEUR_PUBLIC);
        return res.status(200).json(vendeurs.map(serialiserVendeurPublic));
    } catch (error) {
        logger.error('comptes', 'recuperer_vendeurs', 'Échec de la récupération de la liste des vendeurs.', {}, error);
        return res.status(500).json({ error: 'Impossible de récupérer les vendeurs.' });
    }
};


// 🟢 Fonction pour récupérer le profil de l'utilisateur connecté pour affichage en cliquant sur le bouton "profile"
exports.getProfile = async (req, res, next) => {
    try {
        // req.auth.userId a été injecté au préalable par le middleware "auth" !
        // Le ".select('-password')" permet de ne JAMAIS renvoyer le mot de passe sur le réseau.
        const user = await User.findById(req.auth.userId).select('-password');
        
        if (!user) {
            return res.status(404).json({ message: "Utilisateur introuvable dans la base de données !" });
        }

        // On renvoie les infos de l'utilisateur (id, email, etc.)
        res.status(200).json(user);
    } catch (error) {
        logger.error('comptes', 'recuperer_profil', 'Échec de la récupération du profil de l’utilisateur connecté.', {
            utilisateurId: req.auth?.userId
        }, error);
        res.status(500).json({ error: "Une erreur est survenue lors de la récupération du profil." });
    }
};




// FONCTION POUR CHANGER LES INFOS DU PROFIL UTILISATEUR (nom, prenom, email, boutique) ET ENREGISTRER L'HISTORIQUE
exports.updateProfile = async (req, res) => {
    try {
        const userId = req.auth.userId; // ID sécurisé via le token JWT

        // 1. Chercher l'utilisateur actuel en BDD
        const currentUser = await User.findById(userId);
        if (!currentUser) {
            return res.status(404).json({ message: "Utilisateur introuvable !" });
        }

        const isVendeur = currentUser.role === 'vendeur';
        const profileSchema = isVendeur
            ? updateProfileVendeurSchema
            : updateProfileClientSchema;
        const validation = profileSchema.safeParse(req.body);

        if (!validation.success) {
            return res.status(400).json({
                error: validation.error.issues[0].message,
                details: validation.error.issues.map(issue => ({
                    champ: issue.path.join("."),
                    message: issue.message
                }))
            });
        }

        const profileData = validation.data;

        // 2. Définition dynamique des champs autorisés selon le rôle
        const allowedUserFields = ["prenom", "nom", "email"];
        const allowedBoutiqueFields = isVendeur ? [
            "nomBoutique", "descriptionBoutique", "categorieBoutique", 
            "solutionPaiement", "moyenPaiement", "coordonneesPaiement", "communeBoutique", "quartierBoutique",
            "avenueBoutique", "numeroadresseBoutique", "telephoneBoutique",
            "villeBoutique", "typeLocalBoutique", "latitudeBoutique",
            "longitudeBoutique", "photoBoutique"
        ] : [];

        const allowedFields = [...allowedUserFields, ...allowedBoutiqueFields];
        const requestedFields = Object.keys(profileData).filter((key) => allowedFields.includes(key));
        const hasRequestedFields = requestedFields.length > 0;

        // 3. Préparation des objets pour l'historique
        const oldValues = {};
        const newValues = {};
        let hasChanges = false;

        // --- ANALYSE DES CHAMPS UTILISATEUR DE BASE ---
        const { prenom, nom, email } = profileData;

        if (prenom && prenom !== currentUser.prenom) {
            oldValues.prenom = currentUser.prenom;
            newValues.prenom = prenom;
            currentUser.prenom = prenom;
            hasChanges = true;
        }

        if (nom && nom !== currentUser.nom) {
            oldValues.nom = currentUser.nom;
            newValues.nom = nom;
            currentUser.nom = nom;
            hasChanges = true;
        }

        if (email && email !== currentUser.email) {
            const emailExists = await User.findOne({ email: email });
            if (emailExists) {
                return res.status(400).json({ error: "Cette adresse email est déjà utilisée par un autre compte ! 🛑" });
            }
            oldValues.email = currentUser.email;
            newValues.email = email;
            currentUser.email = email;
            hasChanges = true;
        }

        // --- ANALYSE DES CHAMPS BOUTIQUE (SI VENDEUR) ---
        if (isVendeur) {
            // Initialiser l'objet boutique si absurde/vide en BDD
            if (!currentUser.boutique) {
                currentUser.boutique = {};
            }

            allowedBoutiqueFields.forEach((field) => {
                if (profileData[field] !== undefined) {// On vérifie que le champ est bien présent dans la requête
                    let newValue = profileData[field];

                    if (field === 'moyenPaiement' && typeof newValue === 'string') {
                        newValue = newValue.split(':', 1)[0].trim().toUpperCase();
                    }

                    // 🎯 Normalisation pour l'enum commune (majuscules + retrait des espaces)
                    if (field === 'communeBoutique' && typeof newValue === 'string') {
                        newValue = newValue.toUpperCase().trim();
                    }

                    const oldValue = currentUser.boutique[field] || null;

                    if (newValue !== oldValue) {
                        oldValues[`boutique.${field}`] = oldValue;
                        newValues[`boutique.${field}`] = newValue;
                        currentUser.boutique[field] = newValue;
                        hasChanges = true;
                    }
                }
            });
        }

        // --- ÉTAPE 4 : ENREGISTREMENT & LOG ---
        if (hasChanges) {
            const historyLog = new UserHistory({
                userId: currentUser._id,
                modifierId: req.auth.userId,
                modifierName: `${currentUser.prenom || ''} ${currentUser.nom || ''}`.trim(),
                oldValues: oldValues,
                newValues: newValues
            });

            await historyLog.save();
            await currentUser.save();

            // Construction de la réponse propre
            const responseData = {
                prenom: currentUser.prenom,
                nom: currentUser.nom,
                email: currentUser.email,
                role: currentUser.role
            };

            if (isVendeur) {
                responseData.boutique = currentUser.boutique;
            }

            return res.status(200).json({ 
                message: "Profil et boutique mis à jour avec succès ! 📑",
                user: responseData
            });
        }

        if (hasRequestedFields) {
            return res.status(400).json({ message: "Aucune modification détectée. Les valeurs envoyées sont identiques à celles déjà enregistrées." });
        }

        return res.status(400).json({ message: "Aucune donnée de profil à mettre à jour n'a été fournie." });

    } catch (error) {
        logger.error('comptes', 'modifier_profil', 'Échec de la mise à jour du profil utilisateur.', {
            utilisateurId: req.auth?.userId
        }, error);
        res.status(500).json({ error: "Une erreur est survenue lors de la mise à jour du profil." });
    }
};


//FONCTION POUR CHANGER LE MOT DE PASSE DU PROFILE UTILISATEUR ET ENREGISTRER L'HISTORIQUE DES MODIFICATIONS
exports.updatePassword = async (req, res) => {
    try {
        const validation = updatePasswordSchema.safeParse(req.body);

        if (!validation.success) {
            return res.status(400).json({
                error: validation.error.issues[0].message,
                details: validation.error.issues.map(issue => ({
                    champ: issue.path.join("."),
                    message: issue.message
                }))
            });
        }

        const { oldPassword, newPassword } = validation.data;
        const userId = req.auth.userId;

        // --- 🔍 ÉTAPE 2 : VÉRIFICATION DU COMPTE EN BDD ---

        const user = await User.findById(userId);
        if (!user) {
            return res.status(404).json({ message: "Utilisateur introuvable !" });
        }

        // 🛑 Sécurité fournisseur tiers (Google, Apple...)
        if (user.authProvider && user.authProvider !== 'local') {
            return res.status(400).json({ 
                error: `Votre compte étant géré par ${user.authProvider}, vous ne pouvez pas modifier ce mot de passe ici.` 
            });
        }

        // --- 🔑 ÉTAPE 3 : LES SÉCURITÉS BCRYPT (HASH) ---

        // 🛑 L'ancien mot de passe est-il le bon ?
        const isPasswordValid = await bcrypt.compare(oldPassword, user.password);
        if (!isPasswordValid) {
            return res.status(401).json({ error: "Le mot de passe actuel est incorrect. Modification refusée ! 🛡️" });
        }

        // 🛑 Le nouveau est-il identique à l'ancien ?
        const isSamePassword = await bcrypt.compare(newPassword, user.password);
        if (isSamePassword) {
            return res.status(400).json({ error: "Le nouveau mot de passe doit être différent de l'ancien !" });
        }

        // --- 📑 ÉTAPE 4 : ARCHIVAGE & ENREGISTREMENT ---

        // On crée le log (sans stocker de mot de passe)
        const historyLog = new UserHistory({
            userId: user._id,
            modifierId: req.auth.userId,
            modifierName: `${user.prenom} ${user.nom}`.trim(),
            oldValues: { passwordChanged: true },
            newValues: { passwordChanged: true }
        });
        await historyLog.save();

        // Hachage et mise à jour
        const salt = await bcrypt.genSalt(10);
        user.password = await bcrypt.hash(newPassword, salt);
        await user.save();

        res.status(200).json({ message: "Votre mot de passe a été modifié avec succès ! 🔒" });

    } catch (error) {
        logger.error('comptes', 'modifier_mot_de_passe', 'Échec de la modification du mot de passe utilisateur.', {
            utilisateurId: req.auth?.userId
        }, error);
        res.status(500).json({ error: "Impossible de modifier le mot de passe." });
    }
};


// devenir vendeur (Mise à jour PUT)
exports.devenirVendeur = async (req, res, next) => {
    try {
        const userId = req.auth.userId;
        const validation = devenirVendeurSchema.safeParse(req.body);

        if (!validation.success) {
            return res.status(400).json({
                error: validation.error.issues[0].message,
                details: validation.error.issues.map(issue => ({
                    champ: issue.path.join("."),
                    message: issue.message
                }))
            });
        }

        // 1. Utiliser uniquement les données validées et normalisées.
        const {
            nomBoutique,
            descriptionBoutique,
            categorieBoutique,
            moyenPaiement,
            solutionPaiement,
            coordonneesPaiement,
            communeBoutique,
            quartierBoutique,
            avenueBoutique,
            numeroadresseBoutique,
            telephoneBoutique,
            villeBoutique,
            typeLocalBoutique,
            latitudeBoutique,
            longitudeBoutique,
            photoBoutique
        } = validation.data;

        // 2. Récupérer l'utilisateur existant en BDD
        const user = await User.findById(userId);
        if (!user) {
            return res.status(404).json({ error: "Utilisateur non trouvé." });
        }

        // 3. Mettre à jour son rôle et affecter le sous-objet boutique
        user.role = 'vendeur';
        user.boutique = {
            
            nomBoutique: String(nomBoutique || '').trim(),
            descriptionBoutique: String(descriptionBoutique || '').trim(),
            categorieBoutique: String(categorieBoutique || '').trim(),
            moyenPaiement: String(moyenPaiement || '').trim(),
            solutionPaiement: String(solutionPaiement || '').trim(),
            coordonneesPaiement: String(coordonneesPaiement || '').trim(),
            villeBoutique: String(villeBoutique || '').trim().toUpperCase(),
            communeBoutique: String(communeBoutique || '').trim().toUpperCase(),
            quartierBoutique: String(quartierBoutique || '').trim(),
            avenueBoutique: String(avenueBoutique || '').trim(),
            numeroadresseBoutique: String(numeroadresseBoutique || '').trim(),
            telephoneBoutique: String(telephoneBoutique || '').trim(),
            typeLocalBoutique: String(typeLocalBoutique || '').trim(),
            latitudeBoutique: latitudeBoutique !== undefined && latitudeBoutique !== null ? latitudeBoutique : null,
            longitudeBoutique: longitudeBoutique !== undefined && longitudeBoutique !== null ? longitudeBoutique : null,
            photoBoutique: String(photoBoutique || '').trim()
            
        };

        // La requête brute n'est jamais journalisée car elle peut contenir des coordonnées privées.
        logger.info('comptes', 'activation_vendeur_demarrage', 'Début de la sauvegarde du profil vendeur.', {
            utilisateurId: user._id
        });
        await user.save();
        logger.info('comptes', 'activation_vendeur_terminee', 'Sauvegarde du profil vendeur terminée.', {
            utilisateurId: user._id
        });

        // 4. Générer le nouveau Token JWT rafraîchi avec role: 'vendeur'
        const token = jwt.sign(
            { userId: user._id, role: user.role },
            jwtSecret,
            { expiresIn: '24h' }
        );

        // 5. Renvoyer la réponse
        return res.status(200).json({
            message: 'Félicitations ! Vous êtes maintenant un vendeur sur notre plateforme ! 🎉',
            userId: user._id,
            role: user.role,
            token: token
        });

    } catch (error) {
        logger.error('comptes', 'activer_role_vendeur', 'Échec de la mise à jour du profil et du rôle vendeur.', {
            utilisateurId: req.auth?.userId
        }, error);
        return res.status(500).json({ error: "Impossible de devenir vendeur pour le moment." });
    }
};


// Recherche les vendeurs par nom, prénom ou nom de boutique.
exports.searchVendeurs = async (req, res, next) => {
    const validation = searchVendeursSchema.safeParse(req.query);

    if (!validation.success) {
        return res.status(400).json({
            error: validation.error.issues[0].message,
            details: validation.error.issues.map(issue => ({
                champ: issue.path.join("."),
                message: issue.message
            }))
        });
    }

    // Un terme vide conserve le comportement de la liste complète des vendeurs.
    const query = validation.data.q || '';
    // Le rôle est toujours imposé pour qu'aucun autre type d'utilisateur ne soit retourné.
    const vendeurFilter = { role: 'vendeur' };

    if (query) {
        // Traite la saisie comme du texte littéral et non comme une expression régulière.
        const escapedQuery = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const searchRegex = new RegExp(escapedQuery, 'i');
        // Recherche le terme dans les champs personnels et dans le nom de la boutique.
        vendeurFilter.$or = [
            { nom: searchRegex },
            { prenom: searchRegex },
            { 'boutique.nomBoutique': searchRegex }
        ];
    }

    try {
        // La projection et le DTO empêchent l'envoi des coordonnées privées du vendeur.
        const vendeurs = await User.find(vendeurFilter, PROJECTION_VENDEUR_PUBLIC);
        return res.status(200).json(vendeurs.map(serialiserVendeurPublic));
    } catch (error) {
        logger.error('comptes', 'rechercher_vendeurs', 'Échec de la recherche des vendeurs.', {
            termeRecherchePresent: Boolean(query)
        }, error);
        return res.status(500).json({ error: 'Impossible de rechercher les vendeurs.' });
    }
};
