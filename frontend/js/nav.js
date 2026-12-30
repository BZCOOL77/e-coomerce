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

// Échappe les tailles avant de les insérer dans le HTML généré.
function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, character => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    })[character]);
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
    container.innerHTML = '';

    produits.forEach(produit => {//html pour chaque produit dans la liste des produits

        // 🔍 On récupère la quantité (adapte le nom du champ s'il s'appelle 'quantity' ou 'stock')
    const stock = produit.stock;
    const estArchive = produit.estArchive === true;

    // Affiche le stock de chaque taille sur la carte vendeur, ou la taille unique.
    const variantes = Array.isArray(produit.variantes)
        ? produit.variantes.filter(variante => variante && typeof variante === 'object')
        : [];
    const variantesMarkup = variantes.length > 0
        ? `
            <div class="variantes-stock" aria-label="Tailles et stocks">
                <p class="variantes-stock__titre">Tailles et stocks</p>
                <ul class="variantes-stock__liste">
                    ${variantes.map(variante => {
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

                        return `
                            <li class="variante-stock">
                                <span class="variante-stock__taille">${escapeHtml(variante.taille || 'Taille')}</span>
                                <span class="variante-stock__quantite variante-stock__quantite--${stockClasse}">${stockTexte}</span>
                            </li>
                        `;
                    }).join('')}
                </ul>
            </div>
        `
        : '<p class="variantes-stock variantes-stock--unique">Taille unique</p>';
    
    // 🎨 On crée un petit affichage intelligent selon le stock disponible
    let badgeStock = '';
    if (estArchive) {
           const dateArchive = produit.archiveLe
               ? new Date(produit.archiveLe).toLocaleDateString('fr-FR')
               : '';
           badgeStock = `<span class="archive-badge"><i class="fa-solid fa-box-archive" aria-hidden="true"></i><span>Produit archivé${dateArchive ? ` le ${escapeHtml(dateArchive)}` : ''}</span></span>`;
    } else if (stock === 0) {
           badgeStock = `<span class="stock-badge stock-badge--out"><i class="fa-solid fa-circle-xmark" aria-hidden="true"></i><span>Rupture de stock</span></span>`;
    } else if (stock <= 5) {
           badgeStock = `<span class="stock-badge stock-badge--low"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i><span>Stock critique : ${stock} restants</span></span>`;
    } else {
           badgeStock = `<span class="stock-badge stock-badge--available"><i class="fa-solid fa-box" aria-hidden="true"></i><span>En stock : ${stock} unités</span></span>`;
    }

    const actionsProduit = estArchive
        ? `<button onclick="restoreProduct('${produit._id}')" class="restaurer"><i class="fa-solid fa-rotate-left" aria-hidden="true"></i><span>Restaurer</span></button>`
        : `
            <a href="modifier.html?id=${produit._id}"><button class="modifier"><i class="fa-solid fa-pen-to-square" aria-hidden="true"></i><span>Modifier</span></button></a>
            <button onclick="archiveProduct('${produit._id}')" class="supprimer"><i class="fa-solid fa-box-archive" aria-hidden="true"></i><span>Archiver</span></button>
        `;

        container.innerHTML += `
        <article class="carte">
            <div class="produit-image">
                <img src="${produit.image}" alt="${produit.nom}">
            </div>
            <div class="produit-info">
            <h3 class="nom">${produit.nom}</h3>
            <p class="prix">${produit.prix} ${produit.devise}</p>
            <p class="description">${produit.description}</p>
            <div class="stock-status">
                ${badgeStock}
            </div>
            ${variantesMarkup}
            ${actionsProduit}
            </div>
        </article>
    `;
});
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
        alert("Vous devez d'abord vous connecter !");
        // Redirection vers la page de login
        window.location.replace('login.html');
        return;
    }
    // ========== VÉRIFICATION 2 : Rôle non-vendeur ==========
    if (!role || role !== 'vendeur') {
        // Le rôle n'existe pas OU le rôle n'est pas 'vendeur'
        console.error("❌ Accès refusé ! Rôle requis: 'vendeur', rôle actuel:", role);
        // On arrête l'exécution du script
        window.stop();
        alert("Accès refusé ! Vous n'êtes pas vendeur.");
        // Redirection vers la page client
        window.location.replace('../client/html/client.html');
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
    if (!confirm("Archiver ce produit ? Il ne sera plus visible ni achetable, mais restera dans vos archives.")) return;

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

        alert(data.message);
        window.location.reload();
    } catch (error) {
        console.error('Erreur lors de l’archivage du produit :', error);
        alert(error.message || 'Impossible d’archiver le produit.');
    } finally {
        hideLoading();
    }
}

// Réactive une fiche archivée et la rend de nouveau visible dans le catalogue.
async function restoreProduct(id) {
    if (!confirm('Restaurer ce produit et le rendre de nouveau visible dans le catalogue ?')) return;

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

        alert(data.message);
        window.location.reload();
    } catch (error) {
        console.error('Erreur lors de la restauration du produit :', error);
        alert(error.message || 'Impossible de restaurer le produit.');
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
        const ville = "ville : " + (boutique.villeBoutique || boutique.ville?.Boutique || boutique.ville || "");
        const commune = "commune : " + (boutique.communeBoutique || boutique.commune || "");
        const quartier = "quartier : " + (boutique.quartierBoutique || boutique.quartier?.boutique || boutique.quartier || "");
        const avenue = "avenue : " + (boutique.avenueBoutique || boutique.avenue || "");
        const numero = "numéro : " + (boutique.numeroadresseBoutique || boutique.numeroAdresse || "");
        const telephone = "téléphone : " + (boutique.telephoneBoutique || boutique.telephone || "");

        // Afficher les informations de la boutique dans le DOM
        infosBoutique.innerHTML = `
            <img src="${boutique.photoBoutique || 'default-logo.png'}" alt="Logo de la boutique" class="logo-boutique">
            <h3>${boutique.nomBoutique || "Boutique"}</h3>
            <p>${boutique.descriptionBoutique || "Aucune description"}</p>
            <p class="boutique-categorie"><i class="fa-solid fa-tag" aria-hidden="true"></i><span>${boutique.categorieBoutique || "Catégorie non renseignée"}</span></p>
            <p>${[ville, commune, quartier, avenue, numero, telephone].filter(Boolean).join(", ") || "Adresse non renseignée"}</p>
        `;
    } catch (error) {
        console.error("Erreur lors de la récupération des informations de la boutique :", error);
    }
}