// ========== INITIALISATION DES ÉLÉMENTS DU DOM ==========
// On déclare les variables globales pour le loader et l'overlay
// Elles seront initialisées plus tard une fois que le DOM sera prêt
let loader, overlay;
const infosBoutique = document.querySelector('.infos-boutique');

// Fonction pour initialiser tous les éléments du DOM quand il est complètement chargé
function initDOM() {
    // On récupère les éléments loader et overlay du HTML
    loader = document.getElementById('loader');
    overlay = document.getElementById('overlay');
    
    // On récupère le bouton commande et on ajoute un écouteur pour redirection
  
    
    // Récupération des éléments de navigation
    // ⚠️ CORRECTION : Ces déclarations sont déjà DANS initDOM() et non en global
    // Cela garantit que le DOM est chargé avant d'essayer d'accéder aux éléments
    // Avant, ces déclarations étaient en haut du fichier et causaient une erreur
    // car les éléments n'existaient pas encore quand le script s'exécutait
    const menu = document.getElementById('menu');
    const hist = document.getElementById('hist');
    const compte = document.getElementById('compte');
    const commandepage = document.getElementById('commande');
    const filtreActifs = document.getElementById('filtre-actifs');
    const filtreArchives = document.getElementById('filtre-archives');
    
    // Ajout de l'écouteur au bouton panier pour afficher un message
    // ⚠️ CORRECTION : Vérification 'if (panier)' pour éviter une erreur si l'élément n'existe pas
    // Avant, on essayait d'ajouter un écouteur sur panier sans vérifier s'il existait
    // Cela causait un crash du script : "Cannot read property 'addEventListener' of null"
    if (commandepage) {
        commandepage.addEventListener('click', () => {
           window.location.href = 'commande.html';
        });
    }
    
    // Ajout de l'écouteur au bouton menu pour redirection
    // ⚠️ CORRECTION : Vérification 'if (menu)' pour éviter une erreur
    // Avant, cet écouteur était dupliqué en bas du fichier avec une déclaration redondante
    // Maintenant on le centralise ici avec une vérification de sécurité
    if (menu) {
        menu.addEventListener('click', () => {
            window.location.href = '../../client/html/client.html';
        });
    }

    if (filtreActifs) {
        filtreActifs.addEventListener('click', () => afficherFiltreProduits(false));
    }
    if (filtreArchives) {
        filtreArchives.addEventListener('click', () => afficherFiltreProduits(true));
    }
}

// ========== FONCTIONS DE GESTION DU LOADER (SPINNER) ==========
// Cette fonction affiche le spinner de chargement
function showLoading() {
    // On affiche le loader seulement s'il existe pour éviter les erreurs
    if (loader) loader.style.display = 'block';
    // On affiche aussi l'overlay (arrière-plan semi-transparent)
    if (overlay) overlay.style.display = 'block';
}

// Cette fonction cache le spinner de chargement
function hideLoading() {
    // On cache le loader
    if (loader) loader.style.display = 'none';
    // On cache aussi l'overlay
    if (overlay) overlay.style.display = 'none';
}

function afficherFiltreProduits(afficherArchives) {
    const catalogue = document.getElementById('catalogue');
    const filtreActifs = document.getElementById('filtre-actifs');
    const filtreArchives = document.getElementById('filtre-archives');
    const compteurActifs = document.getElementById('nombre-actifs');
    const compteurArchives = document.getElementById('nombre-archives');
    const cartes = catalogue.querySelectorAll('.carte');
    let nombreActifs = 0;
    let nombreArchives = 0;
    let nombreAffiche = 0;

    cartes.forEach(carte => {
        const estArchive = carte.dataset.archive === 'true';
        nombreArchives += estArchive ? 1 : 0;
        nombreActifs += estArchive ? 0 : 1;
        carte.hidden = estArchive !== afficherArchives;
        nombreAffiche += carte.hidden ? 0 : 1;
    });

    compteurActifs.textContent = nombreActifs;
    compteurArchives.textContent = nombreArchives;
    filtreActifs.classList.toggle('is-active', !afficherArchives);
    filtreArchives.classList.toggle('is-active', afficherArchives);
    filtreActifs.setAttribute('aria-pressed', String(!afficherArchives));
    filtreArchives.setAttribute('aria-pressed', String(afficherArchives));

    const messageVidePrecedent = catalogue.querySelector('.produits-vides');
    if (messageVidePrecedent) messageVidePrecedent.remove();

    if (nombreAffiche === 0) {
        const messageVide = document.createElement('p');
        messageVide.className = 'produits-vides';
        messageVide.textContent = afficherArchives
            ? 'Aucun produit archivé.'
            : 'Aucun produit actif.';
        catalogue.appendChild(messageVide);
    }
}

// on automatise le placement des produits sur le site
async function chargerproduit() {
    showLoading(); // On lance le spinner dès le début
    try {
    const response = await fetch(`${CONFIG.API_BASE_URL}/api/products/me`, {
        method: 'GET',
        headers: getHeaders() // le token est ajouté automatiquement !
    });
    console.log("URL appelée :", response.url); // Ajoute ce log pour voir l'URL réelle
    const produits = await response.json();

    const container = document.getElementById('catalogue')

    //on vide le container avant de le remplir
    container.replaceChildren();

    produits.forEach(produit => {//html pour chaque produit dans la liste des produits

        // 🔍 On récupère la quantité (adapte le nom du champ s'il s'appelle 'quantity' ou 'stock')
    const stock = produit.stock;
    const estArchive = produit.estArchive === true;

    const carte = document.createElement('article');
    carte.className = 'carte';
    carte.dataset.archive = String(estArchive);

    const imageContainer = document.createElement('div');
    imageContainer.className = 'produit-image';
    const imageTrigger = document.createElement('button');
    imageTrigger.className = 'produit-image__ouvrir';
    imageTrigger.type = 'button';
    imageTrigger.setAttribute('aria-label', `Afficher les détails de ${produit.nom || 'ce produit'}`);
    imageTrigger.addEventListener('click', () => ouvrirDetailsProduit(produit));
    const image = document.createElement('img');
    image.src = produit.image || '';
    image.alt = produit.nom || 'Image du produit';
    const texteDetails = document.createElement('span');
    texteDetails.className = 'produit-image__voir-details';
    texteDetails.textContent = 'Voir les détails';
    imageTrigger.append(image, texteDetails);
    imageContainer.appendChild(imageTrigger);

    const infos = document.createElement('div');
    infos.className = 'produit-info';
    const nom = document.createElement('h3');
    nom.className = 'nom';
    nom.textContent = produit.nom || '';
    const prix = document.createElement('p');
    prix.className = 'prix';
    prix.textContent = `${produit.prix ?? ''} ${produit.devise ?? ''}`;
    const description = document.createElement('p');
    description.className = 'description';
    description.textContent = produit.description || '';

    const stockStatus = document.createElement('div');
    stockStatus.className = 'stock-status';
    const badge = document.createElement('span');
    const iconeStock = document.createElement('i');
    iconeStock.setAttribute('aria-hidden', 'true');
    const texteStock = document.createElement('span');
    if (estArchive) {
        badge.className = 'archive-badge';
        iconeStock.className = 'fa-solid fa-box-archive';
        const dateArchive = produit.archiveLe
            ? new Date(produit.archiveLe).toLocaleDateString('fr-FR')
            : '';
        texteStock.textContent = `Produit archivé${dateArchive ? ` le ${dateArchive}` : ''}`;
    } else if (stock === 0) {
        badge.className = 'stock-badge stock-badge--out';
        iconeStock.className = 'fa-solid fa-circle-xmark';
        texteStock.textContent = 'Rupture de stock';
    } else if (stock <= 5) {
        badge.className = 'stock-badge stock-badge--low';
        iconeStock.className = 'fa-solid fa-triangle-exclamation';
        texteStock.textContent = `Stock critique : ${stock} restants`;
    } else {
        badge.className = 'stock-badge stock-badge--available';
        iconeStock.className = 'fa-solid fa-box';
        texteStock.textContent = `En stock : ${stock} unités`;
    }
    badge.append(iconeStock, texteStock);
    stockStatus.appendChild(badge);

    const variantes = Array.isArray(produit.variantes)
        ? produit.variantes.filter(variante => variante && typeof variante === 'object')
        : [];
    let affichageVariantes;
    if (variantes.length > 0) {
        affichageVariantes = document.createElement('div');
        affichageVariantes.className = 'variantes-stock';
        affichageVariantes.setAttribute('aria-label', 'Tailles et stocks');
        const titreVariantes = document.createElement('p');
        titreVariantes.className = 'variantes-stock__titre';
        titreVariantes.textContent = 'Tailles et stocks';
        const listeVariantes = document.createElement('ul');
        listeVariantes.className = 'variantes-stock__liste';

        variantes.forEach(variante => {
            const stockVariante = Number(variante.stock);
            const stockValide = variante.stock !== null
                && variante.stock !== ''
                && Number.isFinite(stockVariante);
            const stockClasse = !stockValide
                ? 'inconnu'
                : stockVariante <= 0 ? 'epuise' : 'disponible';
            const stockTexte = !stockValide
                ? 'Stock indisponible'
                : stockVariante <= 0 ? 'Épuisé' : `${stockVariante} en stock`;
            const ligne = document.createElement('li');
            ligne.className = 'variante-stock';
            const taille = document.createElement('span');
            taille.className = 'variante-stock__taille';
            taille.textContent = variante.taille || 'Taille';
            const quantite = document.createElement('span');
            quantite.className = `variante-stock__quantite variante-stock__quantite--${stockClasse}`;
            quantite.textContent = stockTexte;
            ligne.append(taille, quantite);
            listeVariantes.appendChild(ligne);
        });

        affichageVariantes.append(titreVariantes, listeVariantes);
    } else {
        affichageVariantes = document.createElement('p');
        affichageVariantes.className = 'variantes-stock variantes-stock--unique';
        affichageVariantes.textContent = 'Taille unique';
    }

    const actionsProduit = document.createElement('div');
    if (estArchive) {
        const restaurer = document.createElement('button');
        restaurer.className = 'restaurer';
        restaurer.type = 'button';
        restaurer.addEventListener('click', () => restoreProduct(produit._id));
        const iconeRestaurer = document.createElement('i');
        iconeRestaurer.className = 'fa-solid fa-rotate-left';
        iconeRestaurer.setAttribute('aria-hidden', 'true');
        const texteRestaurer = document.createElement('span');
        texteRestaurer.textContent = 'Restaurer';
        restaurer.append(iconeRestaurer, texteRestaurer);
        actionsProduit.appendChild(restaurer);
    } else {
        const modifier = document.createElement('a');
        modifier.className = 'modifier';
        modifier.href = `modifier.html?id=${encodeURIComponent(produit._id)}`;
        const iconeModifier = document.createElement('i');
        iconeModifier.className = 'fa-solid fa-pen-to-square';
        iconeModifier.setAttribute('aria-hidden', 'true');
        const texteModifier = document.createElement('span');
        texteModifier.textContent = 'Modifier';
        modifier.append(iconeModifier, texteModifier);

        const archiver = document.createElement('button');
        archiver.className = 'supprimer';
        archiver.type = 'button';
        archiver.addEventListener('click', () => archiveProduct(produit._id));
        const iconeArchiver = document.createElement('i');
        iconeArchiver.className = 'fa-solid fa-box-archive';
        iconeArchiver.setAttribute('aria-hidden', 'true');
        const texteArchiver = document.createElement('span');
        texteArchiver.textContent = 'Archiver';
        archiver.append(iconeArchiver, texteArchiver);
        actionsProduit.append(modifier, archiver);
    }

    infos.append(nom, prix, description, stockStatus, affichageVariantes, actionsProduit);
    carte.append(imageContainer, infos);
    container.appendChild(carte);
});
    afficherFiltreProduits(false);
} catch (error) {
    console.error("Erreur chargement :", error);
    } finally {
        hideLoading(); // On l'arrête dès que les produits sont là ou en cas d'erreur
    }
}




//========== VÉRIFICATION DE SÉCURITÉ DE ACCÈS À LA PAGE VENDEUR ==========
// 1. CONTRÔLE IMMÉDIAT (Pas d'attente du DOM pour bloquer les intrus rapidement)
(function () {
    // On récupère le rôle de l'utilisateur depuis le localStorage
    const role = localStorage.getItem('role');
    // On récupère le token d'authentification depuis le localStorage
    const token = localStorage.getItem('token');

    // Logs de debug pour voir la valeur du rôle et si le token existe
    console.log("🔍 DEBUG - Role:", role);
    console.log("🔍 DEBUG - Token présent:", !!token);

    // ========== VÉRIFICATION 1 : Token manquant ==========
    if (!token) {
        // Le token n'existe pas, donc l'utilisateur n'est pas connecté
        console.error("❌ Token manquant ! Redirection vers login...");
        // Révèle uniquement la modale, puis redirige après sa fermeture.
        document.body.style.display = 'block';
        document.body.classList.add('notification-page-blocked');
        afficherNotification("Vous devez d'abord vous connecter !")
            .then(() => window.location.replace('login.html'));
        return;
    }
    // ========== VÉRIFICATION 2 : Rôle non-vendeur ==========
    if (!role || role !== 'vendeur') {
        // Le rôle n'existe pas OU le rôle n'est pas 'vendeur'
        console.error("❌ Accès refusé ! Rôle requis: 'vendeur', rôle actuel:", role);
        // On arrête l'exécution du script
        window.stop();
        // Garde le contenu vendeur masqué jusqu'à la fermeture de la modale.
        document.body.style.display = 'block';
        document.body.classList.add('notification-page-blocked');
        afficherNotification("Accès refusé ! Vous n'êtes pas vendeur.")
            .then(() => window.location.replace('../client/html/client.html'));
        return;
    }

    // ========== VÉRIFICATION 3 : Accès autorisé (l'utilisateur est vendeur) ==========
    console.log("✅ Accès vendeur autorisé !");

    // Fonction qui affiche la page et charge les produits
    function displayAndLoad() {
        // On affiche la page en mettant display à 'block' (elle était cachée par défaut dans le CSS)
        document.body.style.display = 'block';
        console.log("✅ Page affichée");
        // On initialise tous les éléments du DOM (loader, overlay, bouton commande, etc.)
        initDOM();
        // On charge les produits du vendeur depuis l'API
        chargerproduit();
        // On charge les infos boutique seulement après la déclaration de infosBoutique
        if (typeof fetchInfosBoutique === 'function') {
            fetchInfosBoutique();
        }
    }

    // CORRECTION DU BUG PRINCIPAL : Vérification du statut du DOM
    // =========================================================================
    // Le problème : Si le script s'exécutait APRÈS que DOMContentLoaded soit déclenché,
    // l'écouteur addEventListener('DOMContentLoaded') ne s'exécutait JAMAIS
    // car cet événement ne se déclenche qu'une seule fois au démarrage de la page.
    // Résultat : document.body.style.display restait à 'none' et la page restait cachée !
    //
    // La solution : On utilise 'document.readyState' pour vérifier l'état actuel du DOM :
    // - 'loading' : Le DOM est encore en cours de chargement
    // - 'interactive' ou 'complete' : Le DOM est déjà entièrement chargé
    // =========================================================================
    if (document.readyState === 'loading') {
        // ✅ CAS 1 : Le DOM n'est PAS encore complètement chargé
        // On ATTEND que DOMContentLoaded soit déclenché avant d'afficher la page
        // C'est la situation normale quand le script est chargé avant la fin du HTML
        document.addEventListener('DOMContentLoaded', displayAndLoad);
    } else {
        // ✅ CAS 2 : Le DOM EST DÉJÀ complètement chargé
        // C'est le cas quand :
        // - Le script a l'attribut 'defer' et s'exécute après la fin du HTML
        // - ou le script est chargé dynamiquement après le chargement complet
        // Dans ce cas, on appelle displayAndLoad() IMMÉDIATEMENT sans attendre
        displayAndLoad();
    }
})();









// Archive le produit sans effacer sa fiche ni les références de ses commandes.
async function archiveProduct(id) {
    // Toute fermeture de la confirmation (bouton, Échap ou fond) annule l'archivage.
    if (!(await confirmerAction("Archiver ce produit ? Il ne sera plus visible ni achetable, mais restera dans vos archives."))) return;

    showLoading();
    try {
        const response = await fetch(`${CONFIG.API_BASE_URL}/api/products/${id}/archiver`, {
            method: 'PATCH',
            headers: getHeaders()
        });
        const data = await response.json();
        if (!response.ok) {
            throw new Error(data.error || data.message || 'Impossible d’archiver le produit.');
        }

        // Attend la confirmation avant de recharger la liste actualisée.
        await afficherNotification(data.message);
        window.location.reload();
    } catch (error) {
        console.error('Erreur lors de l’archivage du produit :', error);
        await afficherNotification(error.message || 'Impossible d’archiver le produit.');
    } finally {
        hideLoading();
    }
}

// Réactive une fiche archivée et la rend de nouveau visible dans le catalogue.
async function restoreProduct(id) {
    // La restauration ne démarre qu'après une confirmation explicite dans la modale.
    if (!(await confirmerAction('Restaurer ce produit et le rendre de nouveau visible dans le catalogue ?'))) return;

    showLoading();
    try {
        const response = await fetch(`${CONFIG.API_BASE_URL}/api/products/${id}/restaurer`, {
            method: 'PATCH',
            headers: getHeaders()
        });
        const data = await response.json();
        if (!response.ok) {
            throw new Error(data.error || data.message || 'Impossible de restaurer le produit.');
        }

        // Attend la confirmation avant de recharger la liste actualisée.
        await afficherNotification(data.message);
        window.location.reload();
    } catch (error) {
        console.error('Erreur lors de la restauration du produit :', error);
        await afficherNotification(error.message || 'Impossible de restaurer le produit.');
    } finally {
        hideLoading();
    }
}


// ========== RÉCUPÉRATION DES INFOS DE LA BOUTIQUE ==========
async function fetchInfosBoutique() {
    if (!infosBoutique) {
        console.warn("⚠️ .infos-boutique introuvable, la récupération est ignorée.");
        return;
    }

    try {
        const response = await fetch(`${CONFIG.API_BASE_URL}/api/auth/me`, {
            method: 'GET',
            headers: getHeaders() // le token est ajouté automatiquement !
        });
        const data = await response.json();
        const boutique = data?.boutique ?? {};
        const ville = boutique.villeBoutique || boutique.ville?.Boutique || boutique.ville || "";
        const commune = boutique.communeBoutique || boutique.commune || "";
        const quartier = boutique.quartierBoutique || boutique.quartier?.boutique || boutique.quartier || "";
        const avenue = boutique.avenueBoutique || boutique.avenue || "";
        const numero = boutique.numeroadresseBoutique || boutique.numeroAdresse || "";
        const telephone = boutique.telephoneBoutique || boutique.telephone || "";

        const logo = document.createElement('img');
        logo.src = boutique.photoBoutique || 'default-logo.png';
        logo.alt = 'Logo de la boutique';
        logo.className = 'logo-boutique';

        const nomBoutique = document.createElement('h3');
        nomBoutique.textContent = boutique.nomBoutique || 'Boutique';
        const descriptionBoutique = document.createElement('p');
        descriptionBoutique.textContent = boutique.descriptionBoutique || 'Aucune description';

        const categorieBoutique = document.createElement('p');
        categorieBoutique.className = 'boutique-categorie';
        const iconeCategorie = document.createElement('i');
        iconeCategorie.className = 'fa-solid fa-tag';
        iconeCategorie.setAttribute('aria-hidden', 'true');
        const texteCategorie = document.createElement('span');
        texteCategorie.textContent = boutique.categorieBoutique || 'Catégorie non renseignée';
        categorieBoutique.append(iconeCategorie, texteCategorie);

        const adresseBoutique = document.createElement('div');
        adresseBoutique.className = 'adresse-boutique';
        const iconeAdresse = document.createElement('i');
        iconeAdresse.className = 'fa-solid fa-location-dot';
        iconeAdresse.setAttribute('aria-hidden', 'true');
        const resumeAdresse = document.createElement('span');
        resumeAdresse.className = 'adresse-boutique__resume';
        resumeAdresse.textContent = [ville, commune].filter(Boolean).join(', ') || 'Adresse non renseignée';

        const adresseDetails = document.createElement('details');
        adresseDetails.className = 'adresse-boutique__details';
        const resumeDetails = document.createElement('summary');
        resumeDetails.textContent = 'Adresse complète';
        const contenuAdresse = document.createElement('p');
        contenuAdresse.textContent = [
            ville && `Ville : ${ville}`,
            commune && `Commune : ${commune}`,
            quartier && `Quartier : ${quartier}`,
            avenue && `Avenue : ${avenue}`,
            numero && `Numéro : ${numero}`,
            telephone && `Téléphone : ${telephone}`
        ].filter(Boolean).join(', ') || 'Aucune adresse détaillée renseignée.';
        adresseDetails.append(resumeDetails, contenuAdresse);
        adresseBoutique.append(iconeAdresse, resumeAdresse, adresseDetails);

        infosBoutique.replaceChildren(
            logo,
            nomBoutique,
            descriptionBoutique,
            categorieBoutique,
            adresseBoutique
        );
    } catch (error) {
        console.error("Erreur lors de la récupération des informations de la boutique :", error);
    }
}

let compteurDetailsProduit = 0;



// ========== FONCTION POUR OUVRIR LE DIALOGUE DE DÉTAILS DU PRODUIT ==========
function ouvrirDetailsProduit(produit) {
    const dialogue = document.createElement('dialog');
    dialogue.className = 'produit-modal';
    const declencheur = document.activeElement;

    const contenu = document.createElement('div');
    contenu.className = 'produit-modal__contenu';

    const entete = document.createElement('div');
    entete.className = 'produit-modal__entete';

    const titre = document.createElement('h2');
    titre.id = `details-produit-titre-${++compteurDetailsProduit}`;
    titre.textContent = produit.nom || 'Détails du produit';
    dialogue.setAttribute('aria-labelledby', titre.id);

    const boutonFermer = document.createElement('button');
    boutonFermer.className = 'produit-modal__fermer';
    boutonFermer.type = 'button';
    boutonFermer.setAttribute('aria-label', 'Fermer les détails du produit');
    boutonFermer.textContent = '×';
    boutonFermer.addEventListener('click', () => dialogue.close());
    entete.append(titre, boutonFermer);

    const corps = document.createElement('div');
    corps.className = 'produit-modal__corps';

    const galerie = document.createElement('div');
    galerie.className = 'produit-modal__galerie';
    galerie.setAttribute('aria-label', 'Images du produit');

    const images = [produit.image, produit.image1, produit.image2, produit.image3]
        .filter((url) => typeof url === 'string' && url.trim());

    if (images.length) {
        images.forEach((url) => {
            const image = document.createElement('img');
            image.src = url;
            image.alt = produit.nom || 'Image du produit';
            image.addEventListener('error', () => image.remove(), { once: true });
            galerie.appendChild(image);
        });
    } else {
        const sansImage = document.createElement('p');
        sansImage.className = 'produit-modal__sans-image';
        sansImage.textContent = 'Aucune image disponible.';
        galerie.appendChild(sansImage);
    }

    const informations = document.createElement('div');
    informations.className = 'produit-modal__informations';

    const prix = document.createElement('p');
    prix.className = 'produit-modal__prix';
    prix.textContent = produit.prix !== undefined && produit.prix !== null
        ? `${produit.prix} ${produit.devise || ''}`.trim()
        : 'Prix non renseigné';

    const descriptionTitre = document.createElement('h3');
    descriptionTitre.textContent = 'Description';
    const description = document.createElement('p');
    description.className = 'produit-modal__description';
    description.textContent = produit.description || 'Aucune description renseignée.';

    const listeInformations = document.createElement('dl');
    listeInformations.className = 'produit-modal__infos';

    const ajouterInformation = (libelle, valeur) => {
        const ligne = document.createElement('div');
        const terme = document.createElement('dt');
        terme.textContent = libelle;
        const definition = document.createElement('dd');
        definition.textContent = valeur;
        ligne.append(terme, definition);
        listeInformations.appendChild(ligne);
    };

    ajouterInformation('Catégorie', produit.categorie || 'Non renseignée');
    ajouterInformation(
        'Stock total',
        produit.stock !== undefined && produit.stock !== null ? String(produit.stock) : 'Non renseigné'
    );
    ajouterInformation('Statut', produit.estArchive ? 'Archivé' : 'Actif');
    if (produit.estArchive && produit.archiveLe) {
        const dateArchive = new Date(produit.archiveLe);
        if (Number.isFinite(dateArchive.getTime())) {
            ajouterInformation('Date d’archivage', dateArchive.toLocaleDateString('fr-FR'));
        }
    }

    const sectionVariantes = document.createElement('section');
    sectionVariantes.className = 'produit-modal__variantes';
    const titreVariantes = document.createElement('h3');
    titreVariantes.textContent = 'Tailles et stocks';
    sectionVariantes.appendChild(titreVariantes);

    const variantes = Array.isArray(produit.variantes)
        ? produit.variantes.filter((variante) => variante && typeof variante === 'object')
        : [];
    if (variantes.length) {
        const listeVariantes = document.createElement('ul');
        variantes.forEach((variante) => {
            const element = document.createElement('li');
            const taille = variante.taille || 'Variante';
            const stock = variante.stock !== undefined && variante.stock !== null
                ? variante.stock
                : 'Non renseigné';
            element.textContent = `${taille} — stock : ${stock}`;
            listeVariantes.appendChild(element);
        });
        sectionVariantes.appendChild(listeVariantes);
    } else {
        const sansVariante = document.createElement('p');
        sansVariante.textContent = 'Aucune variante renseignée.';
        sectionVariantes.appendChild(sansVariante);
    }

    informations.append(
        prix,
        descriptionTitre,
        description,
        listeInformations,
        sectionVariantes
    );
    corps.append(galerie, informations);
    contenu.append(entete, corps);
    dialogue.appendChild(contenu);

    dialogue.addEventListener('click', (event) => {
        if (event.target === dialogue) dialogue.close();
    });
    dialogue.addEventListener('close', () => {
        dialogue.remove();
        if (declencheur instanceof HTMLElement) declencheur.focus();
    }, { once: true });

    document.body.appendChild(dialogue);
    dialogue.showModal();
}
// ========== FIN DE LA FONCTION POUR OUVRIR LE DIALOGUE DE DÉTAILS DU PRODUIT ==========