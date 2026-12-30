// =========================================================================
// 🎛️ VARIABLES GLOBALES & NAVIGATION
// =========================================================================
let filtreActuel = 'en-cours';
// Clé utilisée pour conserver les commandes historiques déjà consultées dans le navigateur.
const CLE_HISTORIQUE_LU = 'mes-commandes-historique-lu';
// Liste locale des commandes chargées afin de pouvoir marquer l'historique comme lu au clic.
let commandesAcheteur = [];
let commandesChargees = false;
// Statuts qui doivent apparaître dans l'onglet historique.
const STATUTS_HISTORIQUES = ['annulee par le vendeur', 'annulee par acheteur', 'recue', 'livree'];

let imagesModaleProduit = [];
let declencheurModaleProduit = null;
let minuterieFermetureModale = null;
const detailsProduitsCommande = new Map();
let prochainIdDetailsProduit = 0;

// Lancement automatique dès que la page HTML est prête
document.addEventListener('DOMContentLoaded', () => {
    initialiserModaleProduit();
    chargerMesAchats();
});

// =========================================================================
// 🛠️ FONCTIONS UTILITAIRES
// =========================================================================
function normaliserStatut(statut = '') {
    return (statut || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim();
}

// Échappe les caractères spéciaux avant d’insérer une donnée utilisateur dans un template HTML.
function echapperHTML(valeur = '') {
    return String(valeur).replace(/[&<>"']/g, caractere => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    })[caractere]);
}

function obtenirImageSecurisee(source) {
    if (typeof source !== 'string' || !source.trim()) return null;

    try {
        const url = new URL(source.trim(), document.baseURI);
        return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
    } catch {
        return null;
    }
}

function initialiserModaleProduit() {
    const listeAchats = document.getElementById('liste-achats');
    listeAchats?.addEventListener('click', event => {
        const boutonImage = event.target.closest('.article-image-trigger');
        if (!boutonImage || !listeAchats.contains(boutonImage)) return;

        const details = detailsProduitsCommande.get(boutonImage.dataset.detailsId);
        if (details) {
            ouvrirModaleProduit(details.produit, details.article, boutonImage);
        }
    });

    const modale = document.getElementById('details-produit-modal');
    if (!modale) return;

    modale.querySelector('.details-produit-close').addEventListener('click', fermerModaleProduit);
    modale.addEventListener('keydown', event => {
        if (event.key === 'Escape') {
            event.preventDefault();
            fermerModaleProduit();
        }
    });
    modale.addEventListener('cancel', event => {
        event.preventDefault();
        fermerModaleProduit();
    });
    modale.addEventListener('click', event => {
        if (event.target === modale) {
            fermerModaleProduit();
            return;
        }

        const boutonImage = event.target.closest('[data-gallery-index]');
        if (boutonImage) {
            afficherImageModaleProduit(Number(boutonImage.dataset.galleryIndex));
        }
    });
    modale.addEventListener('close', () => {
        window.clearTimeout(minuterieFermetureModale);
        modale.classList.remove('is-closing');
        if (declencheurModaleProduit?.isConnected) declencheurModaleProduit.focus();
        declencheurModaleProduit = null;
    });
}

function formaterPrixSnapshot(prix, devise) {
    if (prix === null || prix === undefined || prix === '' || !Number.isFinite(Number(prix))) {
        return 'Non disponible';
    }

    return formaterPrix(Number(prix), devise || 'FC');
}

function ouvrirModaleProduit(produit = {}, article = {}, declencheur) {
    const modale = document.getElementById('details-produit-modal');
    if (!modale || typeof modale.showModal !== 'function') return;

    declencheurModaleProduit = declencheur;
    document.getElementById('details-produit-nom').textContent = produit.nom || 'Détails du produit';
    document.getElementById('details-produit-categorie').textContent = produit.categorie || 'Produit commandé';
    document.getElementById('details-produit-description').textContent =
        produit.description || 'Aucune description n’a été enregistrée pour ce produit.';
    document.getElementById('details-produit-prix').textContent =
        formaterPrixSnapshot(produit.prix, produit.devise || article.devise);
    document.getElementById('details-produit-prix-commande').textContent =
        formaterPrixSnapshot(article.prixUnitaire, article.devise || produit.devise);
    document.getElementById('details-produit-quantite').textContent =
        String(Number(article.quantite) > 0 ? article.quantite : 1);
    const taille = article.varianteSnapshot?.taille || article.taille;
    const detailTaille = document.getElementById('details-produit-taille');
    detailTaille.textContent = taille ? String(taille) : 'Aucune';

    imagesModaleProduit = [produit.image, produit.image1, produit.image2, produit.image3]
        .map((source, index) => ({
            source: obtenirImageSecurisee(source),
            libelle: index === 0 ? 'Image principale' : `Image secondaire ${index}`
        }))
        .filter((image, index, images) => image.source
            && images.findIndex(candidate => candidate.source === image.source) === index);

    const listeMiniatures = document.getElementById('details-produit-miniatures');
    listeMiniatures.replaceChildren();
    imagesModaleProduit.forEach((image, index) => {
        const bouton = document.createElement('button');
        bouton.type = 'button';
        bouton.className = 'details-produit-thumbnail';
        bouton.dataset.galleryIndex = String(index);
        bouton.setAttribute('aria-label', `Afficher ${image.libelle.toLowerCase()}`);
        bouton.setAttribute('aria-pressed', 'false');

        const miniature = document.createElement('img');
        miniature.src = image.source;
        miniature.alt = '';
        miniature.loading = 'lazy';
        bouton.append(miniature);
        listeMiniatures.append(bouton);
    });

    afficherImageModaleProduit(0);
    window.clearTimeout(minuterieFermetureModale);
    modale.classList.remove('is-closing');
    modale.showModal();
    modale.querySelector('.details-produit-close').focus();
}

function afficherImageModaleProduit(index) {
    const imagePrincipale = document.getElementById('details-produit-image-principale');
    const texteSansImage = document.getElementById('details-produit-sans-image');
    const image = imagesModaleProduit[index];
    const miniatures = document.getElementById('details-produit-miniatures');

    miniatures.querySelectorAll('[data-gallery-index]').forEach(bouton => {
        bouton.setAttribute('aria-pressed', String(Number(bouton.dataset.galleryIndex) === index));
    });

    if (!image) {
        imagePrincipale.hidden = true;
        texteSansImage.hidden = false;
        imagePrincipale.removeAttribute('src');
        return;
    }

    imagePrincipale.alt = image.libelle;
    imagePrincipale.onerror = () => {
        imagePrincipale.hidden = true;
        texteSansImage.hidden = false;
    };
    imagePrincipale.onload = () => {
        imagePrincipale.hidden = false;
        texteSansImage.hidden = true;
    };
    texteSansImage.hidden = true;
    imagePrincipale.src = image.source;
}

function fermerModaleProduit() {
    const modale = document.getElementById('details-produit-modal');
    if (!modale?.open || modale.classList.contains('is-closing')) return;

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        modale.close();
        return;
    }

    modale.classList.add('is-closing');
    minuterieFermetureModale = window.setTimeout(() => {
        if (modale.open) modale.close();
    }, 240);
}

// Récupère les identifiants historiques déjà consultés sans interrompre la page si le stockage est invalide.
function obtenirHistoriqueLu() {
    try {
        const historiqueLu = JSON.parse(localStorage.getItem(CLE_HISTORIQUE_LU) || '[]');
        return Array.isArray(historiqueLu) ? historiqueLu : [];
    } catch (err) {
        console.warn('Impossible de lire les commandes historiques déjà consultées.', err);
        return [];
    }
}

// Indique si un statut (d'article ou de colis) appartient à l'historique affiché par l'onglet.
function estStatutHistorique(statut) {
    return STATUTS_HISTORIQUES.includes(normaliserStatut(statut));
}

function actualiserEtatVideCommandes() {
    if (!commandesChargees) return;

    const container = document.getElementById('liste-achats');
    if (!container) return;

    let etatVide = document.getElementById('etat-vide-commandes');
    if (!etatVide) {
        container.insertAdjacentHTML('beforeend', `
            <section id="etat-vide-commandes" class="etat-vide-commandes" aria-live="polite">
                <div class="etat-vide-icone" aria-hidden="true"></div>
                <h2></h2>
                <p></p>
                <a href="client.html">Découvrir les produits</a>
            </section>
        `);
        etatVide = document.getElementById('etat-vide-commandes');
    }

    const aucuneCommandeVisible = !Array.from(container.querySelectorAll('.article-ligne-achat'))
        .some(ligne => ligne.style.display !== 'none');
    etatVide.hidden = !aucuneCommandeVisible;

    if (aucuneCommandeVisible) {
        const historique = filtreActuel === 'historique';
        etatVide.querySelector('.etat-vide-icone').textContent = historique ? '📜' : '📦';
        etatVide.querySelector('h2').textContent = historique
            ? "Pas encore d'historique"
            : 'Aucune commande en cours';
        etatVide.querySelector('p').textContent = historique
            ? "Les commandes reçues, terminées ou annulées apparaîtront ici."
            : "Le suivi de vos commandes apparaîtra ici dès que vous aurez passé un achat.";
    }
}

// Actualise le badge historique avec le nombre d'éléments historiques non consultés.
function mettreAJourCompteurHistorique() {
    const historiqueLu = obtenirHistoriqueLu();
    let totalHistoriqueNonLu = 0;

    commandesAcheteur.forEach(commande => {
        (commande.vendorsOrders || []).forEach(sousCommande => {
            (sousCommande.items || []).forEach(item => {
                const statutEffectif = item.statut || sousCommande.statutVendeur;
                const idItem = item._id || `${sousCommande._id}-${item.produitId?._id || item.produitId}`;

                if (estStatutHistorique(statutEffectif) && !historiqueLu.includes(idItem)) {
                    totalHistoriqueNonLu++;
                }
            });
        });
    });

    const badgeHistorique = document.getElementById('compteur-historique');
    if (badgeHistorique) {
        badgeHistorique.textContent = totalHistoriqueNonLu;
        badgeHistorique.style.display = totalHistoriqueNonLu > 0 ? 'inline-block' : 'none';
    }
}

// Marque tous les articles/colis historiques actuellement chargés comme consultés.
function marquerHistoriqueCommeLu() {
    const historiqueLu = obtenirHistoriqueLu();
    const nouveauxIdsLus = [];

    commandesAcheteur.forEach(commande => {
        (commande.vendorsOrders || []).forEach(sousCommande => {
            (sousCommande.items || []).forEach(item => {
                const statutEffectif = item.statut || sousCommande.statutVendeur;
                if (estStatutHistorique(statutEffectif)) {
                    const idItem = item._id || `${sousCommande._id}-${item.produitId?._id || item.produitId}`;
                    nouveauxIdsLus.push(idItem);
                }
            });
        });
    });

    const historiqueMisAJour = [...new Set([...historiqueLu, ...nouveauxIdsLus])];
    localStorage.setItem(CLE_HISTORIQUE_LU, JSON.stringify(historiqueMisAJour));
    mettreAJourCompteurHistorique();
}

// Génère le message et l'icône logistique
function obtenirMessageSuivi(statut) {
    const statutNormalise = normaliserStatut(statut);

    if (statutNormalise === 'en attente') return '⏳ En attente de validation du vendeur.';
    if (statutNormalise === 'en cours' || statutNormalise === 'encours') return '📦 Le vendeur prépare votre colis.';
    if (statutNormalise === 'pret pour ramassage') return '📦 Votre colis est prêt pour ramassage.';
    if (statutNormalise === 'livrée' || statutNormalise === 'livree') return '✅ Article reçu. Merci !';
    if (['annulee par acheteur', 'annulee par l acheteur'].includes(statutNormalise)) return '❌ Vous avez annulé cet article.';
    if (statutNormalise === 'annulee par le vendeur') return '❌ Le vendeur a annulé cet article.';
    if (statutNormalise === 'attribuee a un livreur') return '🚚 Article attribué à un livreur.';
    if (statutNormalise === 'prise en charge') return '📦 Le transporteur a pris en charge votre colis.';
    if (statutNormalise === 'reçue' || statutNormalise === 'recue') return 'Vous avez confirmé la réception du colis.';
    if (statutNormalise === 'echec de livraison') return 'La livraison a échoué.';
    return 'ℹ️ Statut inconnu.';
}

// =========================================================================
// 🔄 FONCTION PRINCIPALE : CHARGEMENT DES ACHATS
// =========================================================================
async function chargerMesAchats() {
    const loader = document.getElementById('loader-mes-commandes');
    if (loader) loader.style.display = 'flex';

    try {
        const response = await fetch(`${CONFIG.API_BASE_URL}/api/orders/acheteur`, {
            method: 'GET',
            headers: {
                'Authorization': `Bearer ${localStorage.getItem('token')}`
            }
        });

        if (!response.ok) {
            const erreurApi = await response.json().catch(() => ({}));
            throw new Error(erreurApi.error || `Impossible de charger vos commandes (${response.status})`);
        }

        const commandes = await response.json();
        if (!Array.isArray(commandes)) {
            throw new Error('Le serveur a renvoyé un format de commandes inattendu.');
        }
        commandesAcheteur = commandes;
        commandesChargees = true;
        const container = document.getElementById('liste-achats');
        container.innerHTML = '';
        detailsProduitsCommande.clear();
        prochainIdDetailsProduit = 0;

        if (!commandes || commandes.length === 0) {
            actualiserEtatVideCommandes();
            const badgeAcheteur = document.getElementById('compteur-acheteur');
            if (badgeAcheteur) badgeAcheteur.style.display = 'none';
            mettreAJourCompteurHistorique();
            if (loader) loader.style.display = 'none';
            return;
        }

        // =========================================================================
        // 🏗️ INJECTION DU CODE HTML (Structure Panier -> Colis Vendeurs -> Articles)
        // =========================================================================
        commandes.forEach(commandeGlobale => {
            const dateCommande = new Date(commandeGlobale.createdAt || commandeGlobale.dateCommande).toLocaleDateString('fr-FR');
            // Une valeur reçue par JSON peut venir d'une ancienne donnée
            // stockée comme texte. Number() garantit que toFixed() fonctionne.
            const totalTTC = Number(commandeGlobale.totalTTCGlobal) || 0;
            // Le nouveau backend renvoie vendorsOrders. Le fallback transforme
            // une ancienne commande plate en colis unique pour préserver l'historique.
            const commandeLegacy = !commandeGlobale.vendorsOrders?.length;
            const vendorsOrders = !commandeLegacy
                ? commandeGlobale.vendorsOrders
                : (commandeGlobale.produitId ? [{
                    _id: commandeGlobale._id,
                    // Les anciennes commandes possèdent le vendeur à la
                    // racine. On le transmet au colis reconstruit afin que
                    // le nom de la boutique puisse être affiché.
                    vendeurId: commandeGlobale.vendeurId || null,
                    colisGroupId: commandeGlobale.colisGroupId || `LEGACY-${commandeGlobale._id}`,
                    statutVendeur: commandeGlobale.statut || 'en attente',
                    items: [{
                        produitId: commandeGlobale.produitId,
                        quantite: commandeGlobale.quantite || 1,
                        prixUnitaire: commandeGlobale.prixUnitaire || 0,
                        totalTTC: commandeGlobale.totalTTC || 0
                    }]
                }] : []);
            const deviseParDefaut = vendorsOrders[0]?.items?.[0]?.devise
                || vendorsOrders[0]?.items?.[0]?.produitId?.devise
                || commandeGlobale.produitId?.devise
                || commandeGlobale.devise
                || 'FC';
            // Les totaux TTC sont convertis et enregistrés en FC par le backend,
            // même si certains produits de la commande sont affichés en USD.
            const affichageTotalCommande = formaterPrix(totalTTC, 'FC');

            let sousCommandesHtml = '';// Conteneur HTML pour les sous-commandes (colis vendeurs)
            const blocsVendeursAffiches = [];

            vendorsOrders.forEach((sousCommande, index) => {
                const idColis = sousCommande.colisGroupId || sousCommande._id || `COLIS-${index + 1}`;
                const statutColis = sousCommande.statutVendeur || 'en attente';
                const vendeur = sousCommande.vendeurId && typeof sousCommande.vendeurId === 'object'
                    ? sousCommande.vendeurId
                    : null;
                const nomBoutique = vendeur?.boutique?.nomBoutique
                    || vendeur?.nomBoutique
                    || [vendeur?.prenom, vendeur?.nom].filter(Boolean).join(' ')
                    || 'Boutique inconnue';
                const articlesAffiches = [];

                // Recherche le code OTP associé au colis (si en prise en charge)
                const codeOtpColis = sousCommande.codeOtp || '';
                const affichageOtpColis = (normaliserStatut(statutColis) === 'prise en charge' && codeOtpColis)
                    ? `<span class="colis-otp">Code OTP : ${codeOtpColis}</span>`
                    : '';
                const boutonRenouvelerOtp = (
                    normaliserStatut(statutColis) === 'prise en charge'
                    && !codeOtpColis
                )
                    ? `<button type="button" class="btn-renouveler-otp" data-colis-id="${echapperHTML(idColis)}" onclick="renouvelerCodeOtpLivraison(this.dataset.colisId, this)">Générer un nouveau code de livraison</button>`
                    : '';

                let articlesHtml = '';

                (sousCommande.items || []).forEach(item => {
                    const produit = item.produitSnapshot
                        || (item.produitId && typeof item.produitId === 'object' ? item.produitId : {});
                    const noteLivreur = String(item.notesLivreur || sousCommande.notesLivreur || '').trim();
                    const detailsId = String(++prochainIdDetailsProduit);
                    detailsProduitsCommande.set(detailsId, { produit, article: item });
                    articlesAffiches.push({
                        nom: produit.nom || 'Article',
                        image: produit.image,
                        noteLivreur
                    });

                    // Statut de l'article individuel s'il existe, sinon celui de sa sous-commande
                    const statutArticle = item.statut || statutColis;
                    const statutArticleNorm = normaliserStatut(statutArticle);
                    const causeEchec = statutArticleNorm === 'echec de livraison' && noteLivreur
                        ? '<span class="article-failure-reason"></span>'
                        : '';
                    const statutClasse = statutArticleNorm;
                    const statutLibelle = statutClasse === 'pret pour ramassage'
                        ? 'Prêt pour ramassage'
                        : (statutClasse === 'attribuee a un livreur'
                            ? 'attribuée a un livreur'
                            : (statutClasse === 'annulee par le vendeur'
                                ? 'annulée par le vendeur'
                                : statutClasse.toUpperCase()));
                    const messageSuivi = obtenirMessageSuivi(statutArticle);
                    const produitId = produit._id || item.produitId;
                    const deviseArticle = echapperHTML(item.devise || produit.devise || deviseParDefaut);
                    const deviseCalcul = echapperHTML(item.deviseCalcul || 'FC');
                    const prixOriginal = Number(item.prixUnitaire ?? produit.prix ?? 0) || 0;
                    const totalTTCArticle = Number(item.totalTTC) || 0;
                    const affichageTaille = item.taille !== undefined && item.taille !== null && item.taille !== ''
                        ? ` | Taille : ${echapperHTML(item.taille)}`
                        : '';
                    const boutonAnnuler = statutArticleNorm === 'en attente' && normaliserStatut(statutColis) === 'en attente'
                        ? `<button class="btn-annuler" onclick="annulerArticleIndividuel('${commandeGlobale._id}', '${commandeLegacy ? '' : idColis}', '${item._id || ''}', '${produitId}')">❌ Annuler cet article</button>`
                        : '';

                    articlesHtml += `
                        <div class="article-ligne-achat" data-statut="${statutArticle}">
                            <button class="article-image-trigger" type="button" data-details-id="${detailsId}" aria-label="Afficher les détails du produit" title="Afficher les détails du produit">
                                <img class="article-image" alt="">
                            </button>
                            <div class="article-details">
                                <div class="article-title-row">
                                    <h4></h4>
                                    <span class="badge statut-${statutClasse.replace(/ /g, '-')}">
                                        statut : ${statutLibelle}
                                    </span>
                                    ${causeEchec}
                                </div>
                                <p class="article-meta">Quantité : <span class="numeric-value">${item.quantite || 1}</span>${affichageTaille} | Prix unitaire : <span class="numeric-value">${formaterPrix(prixOriginal, deviseArticle)}</span> | Total TTC : <span class="numeric-value numeric-value-total">${formaterPrix(totalTTCArticle, deviseCalcul)}</span></p>
                                <span class="article-tracking">${messageSuivi}</span>
                            </div>
                            <div class="article-actions">
                                ${boutonAnnuler}
                            </div>
                        </div>
                    `;
                });

                blocsVendeursAffiches.push({ nomBoutique, articles: articlesAffiches });

                // Bloc du Colis Vendeur
                sousCommandesHtml += `
                    <div class="colis-vendeur-block" data-colis-id="${idColis}">
                        <div class="colis-vendeur-header">
                            <div class="colis-vendeur-info">
                                <span class="colis-label">Colis boutique</span>
                                <p class="colis-store-name">Boutique : <span class="colis-store-name-value"></span></p>
                                <h4 class="colis-number">📦 N° Colis : #<span class="numeric-value">${idColis.toString().substring(0, 15)}</span></h4>
                            </div>
                            <div class="colis-actions">
                                <button onclick="telechargerFacturePDF('${idColis}')" class="btn-pdf">
                                    📥 Facture de ce colis (PDF)
                                </button>
                                ${affichageOtpColis}
                                ${boutonRenouvelerOtp}
                            </div>
                        </div>
                        <div class="colis-articles-list">
                            ${articlesHtml}
                        </div>
                    </div>
                `;
            });

            // Container principal du panier d'achat
            container.innerHTML += `
                <div class="commande-card-wrapper">
                    <div class="commande-header">
                        <div class="commande-summary">
                            <span class="commande-type">Commande groupée</span>
                            <h3>🛒 Total panier : <span class="commande-total-value">${affichageTotalCommande}</span></h3>
                            <p class="date-commande">Passée le : ${dateCommande}</p>
                        </div>
                    </div>
                    <div class="commande-details">
                        ${sousCommandesHtml}
                    </div>
                </div>
            `;

            const wrapper = container.lastElementChild;
            wrapper.querySelectorAll('.colis-vendeur-block').forEach((blocVendeur, index) => {
                const donneesBloc = blocsVendeursAffiches[index];
                if (!donneesBloc) return;

                const nomBoutique = blocVendeur.querySelector('.colis-store-name-value');
                if (nomBoutique) nomBoutique.textContent = String(donneesBloc.nomBoutique);

                blocVendeur.querySelectorAll('.article-ligne-achat').forEach((article, articleIndex) => {
                    const produit = donneesBloc.articles[articleIndex];
                    if (!produit) return;

                    const nom = String(produit.nom || 'Article');
                    const image = article.querySelector('.article-image');
                    const sourceImage = obtenirImageSecurisee(produit.image);
                    image.src = sourceImage || 'placeholder.jpg';
                    image.alt = nom;
                    article.querySelector('.article-title-row h4').textContent = nom;
                    const causeEchec = article.querySelector('.article-failure-reason');
                    if (causeEchec) causeEchec.innerText = `Cause : ${String(produit.noteLivreur)}`;
                });
            });
        });

        // =========================================================================
        // 🟢 COMPTEUR DE NOTIFICATIONS DES ACHATS EN COURS
        // =========================================================================
        let totalArticlesEnCours = 0;

        commandes.forEach(commande => {
            (commande.vendorsOrders || []).forEach(sousCommande => {
                (sousCommande.items || []).forEach(item => {
                    const st = item.statut || sousCommande.statutVendeur;
                    if (!estStatutHistorique(st)) {
                        totalArticlesEnCours++;
                    }
                });
            });
        });

        const badgeAcheteur = document.getElementById('compteur-acheteur');
        if (badgeAcheteur) {
            if (totalArticlesEnCours > 0) {
                badgeAcheteur.textContent = totalArticlesEnCours;
                badgeAcheteur.style.display = 'inline-block';
            } else {
                badgeAcheteur.style.display = 'none';
            }
        }

        // Mise à jour du compteur historique & filtres
        mettreAJourCompteurHistorique();
        if (filtreActuel === 'historique') marquerHistoriqueCommeLu();

        appliquerFiltrageAcheteur();

    } catch (err) {
        commandesChargees = false;
        console.error('Erreur détaillée lors du chargement des achats :', err);
        document.getElementById('liste-achats').innerHTML = `<p style='color:red;'>${echapperHTML(err.message || 'Erreur lors de la récupération des données.')}</p>`;
    } finally {
        if (loader) loader.style.display = 'none';
    }
}

// Une demande répétée après une coupure réseau retrouve le code déjà créé,
// puis recharge l'historique au lieu de générer un autre code.
async function renouvelerCodeOtpLivraison(colisGroupId, bouton) {
    const token = localStorage.getItem('token');
    if (!token) {
        afficherModale('Session expirée. Veuillez vous reconnecter.', { type: 'error', title: 'Session expirée' });
        return;
    }

    if (bouton?.disabled) return;
    if (bouton) bouton.disabled = true;

    try {
        const response = await fetch(
            `${CONFIG.API_BASE_URL}/api/orders/colis/${encodeURIComponent(colisGroupId)}/otp-livraison/regenerer`,
            {
                method: 'POST',
                headers: { 'Authorization': `Bearer ${token}` }
            }
        );
        const data = await response.json().catch(() => ({}));

        if (!response.ok) {
            afficherModale(
                data.error || 'Impossible de renouveler le code de livraison.',
                { type: 'error', title: 'Renouvellement impossible' }
            );
            return;
        }

        afficherToast(data.message || 'Code de livraison actualisé.', { type: 'success' });
        await chargerMesAchats();
    } catch (error) {
        console.error('Erreur réseau lors du renouvellement du code OTP :', error);
        afficherModale(
            'La demande n’a pas pu être confirmée. Actualisez votre historique avant de réessayer.',
            { type: 'error', title: 'Connexion au serveur impossible' }
        );
    } finally {
        if (bouton?.isConnected) bouton.disabled = false;
    }
}

// =========================================================================
// 🎚️ GESTION DES FILTRES ET ONGLET (En cours / Historique)
// =========================================================================
function basculerOnglet(typeOnglet) {
    filtreActuel = typeOnglet;
    document.getElementById('onglet-en-cours').classList.remove('active');
    document.getElementById('onglet-historique').classList.remove('active');

    if (typeOnglet === 'en-cours') {
        document.getElementById('onglet-en-cours').classList.add('active');
    } else {
        document.getElementById('onglet-historique').classList.add('active');
        marquerHistoriqueCommeLu();
    }
    appliquerFiltrageAcheteur();
}

function appliquerFiltrageAcheteur() {
    const lignesArticles = document.querySelectorAll('.article-ligne-achat');

    // 1. Filtrer chaque ligne d'article de façon autonome selon son statut
    lignesArticles.forEach(ligne => {
        const statutRaw = ligne.getAttribute('data-statut') || '';
        const estHistorique = estStatutHistorique(statutRaw);

        if (filtreActuel === 'en-cours') {
            ligne.style.display = estHistorique ? 'none' : 'flex';
        } else if (filtreActuel === 'historique') {
            ligne.style.display = estHistorique ? 'flex' : 'none';
        }
    });

    // 2. Masquer les blocs "Colis Vendeur" si tous leurs articles sont masqués
    document.querySelectorAll('.colis-vendeur-block').forEach(colisBlock => {
        const aDesArticlesVisibles = Array.from(colisBlock.querySelectorAll('.article-ligne-achat'))
            .some(l => l.style.display !== 'none');
        colisBlock.style.display = aDesArticlesVisibles ? 'block' : 'none';
    });

    // 3. Masquer la carte de commande globale si tous ses colis sont masqués
    document.querySelectorAll('.commande-card-wrapper').forEach(wrapper => {
        const aDesColisVisibles = Array.from(wrapper.querySelectorAll('.colis-vendeur-block'))
            .some(c => c.style.display !== 'none');
        wrapper.style.display = aDesColisVisibles ? 'block' : 'none';
    });

    actualiserEtatVideCommandes();
}

// =========================================================================
// 🛫 INTERACTION BACKEND (Annulation d'un article)
// =========================================================================
async function annulerArticleIndividuel(orderId, colisGroupId, itemId, produitId) {
    if (!confirm('⚠️ Êtes-vous sûr de vouloir annuler cet article ? Cette action est irréversible.')) {
        return;
    }

    try {
        const response = await fetch(`${CONFIG.API_BASE_URL}/api/orders/${orderId}/annuler-acheteur`, {
            method: 'PUT',
            headers: {
                'Authorization': `Bearer ${localStorage.getItem('token')}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ colisGroupId, itemId, produitId })
        });

        const contentType = response.headers.get('content-type');
        let data;

        if (contentType && contentType.includes('application/json')) {
            data = await response.json();
        } else {
            const text = await response.text();
            console.error('Réponse non-JSON reçue du serveur:', text);
            throw new Error(`Erreur serveur: ${response.status} - ${response.statusText}`);
        }

        if (!response.ok) {
            throw new Error(data.error || "Erreur lors de l'annulation");
        }

        afficherToast(data.message, { type: 'success' });
        // Rechargement immédiat des données depuis la BD pour actualiser l'IHM
        chargerMesAchats();

    } catch (err) {
        console.error(err);
        afficherModale(err.message, { type: 'error', title: 'Annulation impossible' });
    }
}

// =========================================================================
// 📄 EXPORT ET TÉLÉCHARGEMENT DE LA FACTURE PDF
// =========================================================================
async function telechargerFacturePDF(colisGroupId) {
    const token = localStorage.getItem('token');
    if (!token) {
        afficherModale("Session expirée. Veuillez vous reconnecter.", { type: 'error', title: 'Session expirée' });
        return;
    }

    try {
        const response = await fetch(`${CONFIG.API_BASE_URL}/api/orders/${colisGroupId}/invoice?role=client`, {
            method: 'GET',
            headers: {
                'Authorization': `Bearer ${token}`
            }
        });

        if (!response.ok) {
            throw new Error("Impossible de récupérer le fichier PDF.");
        }

        const blob = await response.blob();
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `Facture-${colisGroupId}.pdf`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.URL.revokeObjectURL(url);

    } catch (error) {
        console.error("Erreur de téléchargement :", error);
        afficherModale("Erreur lors du téléchargement de la facture PDF.", { type: 'error', title: 'Téléchargement impossible' });
    }
}