// product-reviews.js

// ID du produit affiché sur la page actuelle, dans l'URL : /product.html?id=12345
 const urlParams = new URLSearchParams(window.location.search);
        const currentProductId = urlParams.get('id');



/**
 * FONCTION 1 : Charger et afficher la moyenne et la liste des avis
 */
async function fetchAndDisplayReviews() {
  try {
    const response = await fetch(`/api/reviews/product/${currentProductId}`);
    const data = await response.json();

    // 1. Mise à jour de la note moyenne sur la page (Ex: "4.3 / 5")
    document.getElementById('average-score').innerText = data.moyenne;
    document.getElementById('total-reviews-count').innerText = data.totalAvis;

    // 2. Affichage des commentaires
    const container = document.getElementById('reviews-container');
    
    if (data.reviews.length === 0) {
      container.innerHTML = "<p>Aucun avis pour le moment sur ce produit.</p>";
      return;
    }

    const reviewCards = data.reviews.map(review => { // Construit les avis comme des nœuds DOM pour que les données restent du texte.
      const stars = '★'.repeat(review.rating) + '☆'.repeat(5 - review.rating); // Prépare l'affichage des étoiles depuis la note validée.
      const authorName = review.userId ? `${review.userId.prenom || ''} ${review.userId.nom || ''}`.trim() || 'Client NSOKO' : 'Client NSOKO'; // Prépare le nom sans l'insérer comme HTML.
      const card = document.createElement('div'); // Crée la carte de l'avis sans parser de chaîne HTML.
      card.className = 'review-card'; // Applique la classe visuelle existante.
      card.style.borderBottom = '1px solid #ccc'; // Conserve la bordure de l'ancien affichage.
      card.style.padding = '10px 0'; // Conserve l'espacement de l'ancien affichage.
      const author = document.createElement('strong'); // Crée le conteneur du nom de l'auteur.
      author.textContent = authorName; // Affiche le nom comme texte inerte.
      const verified = document.createElement('span'); // Crée le badge d'achat vérifié.
      verified.style.color = 'green'; // Conserve sa couleur visuelle.
      verified.textContent = ' ✔ Achat Vérifié'; // Affiche un texte fixe sans interprétation HTML.
      const starsDisplay = document.createElement('div'); // Crée le conteneur des étoiles.
      starsDisplay.style.color = '#f5b301'; // Conserve la couleur des étoiles.
      starsDisplay.textContent = stars; // Affiche les étoiles comme texte.
      const commentDisplay = document.createElement('p'); // Crée le conteneur du commentaire.
      commentDisplay.textContent = review.comment || ''; // Affiche tout commentaire soumis comme texte inerte.
      card.append(author, verified, starsDisplay, commentDisplay); // Assemble les éléments sans innerHTML.
      return card; // Renvoie la carte prête à être affichée.
    }); // Termine la construction des cartes d'avis.
    container.replaceChildren(...reviewCards); // Remplace les anciens avis par les nœuds DOM sécurisés.

  } catch (error) {
    console.error("Erreur chargement avis :", error);
  }
}

/**
 * FONCTION 2 : Envoyer la note choisie par le client au Backend
 */
document.getElementById('submit-review-btn').addEventListener('click', async (e) => {
  e.preventDefault();

  // Récupérer la note sélectionnée (bouton radio 1 à 5 étoiles)
  const selectedStar = document.querySelector('input[name="rating"]:checked');
  const commentText = document.getElementById('review-comment-text').value;

  if (!selectedStar) {
    afficherModale("Veuillez cliquer sur une étoile pour attribuer une note.", { type: 'info', title: 'Note manquante' });
    return;
  }

  // Préparation des données à envoyer
  const payload = {
    productId: currentProductId,
    rating: parseInt(selectedStar.value), // Convertit "5" en chiffre 5
    comment: commentText
  };

  // Envoi de la requête au serveur Node.js
  const response = await fetch('/api/reviews', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${localStorage.getItem('token')}` // Token JWT d'authentification
    },
    body: JSON.stringify(payload)
  });

  const result = await response.json();

  if (response.ok) {
    afficherToast("Merci ! " + result.message, { type: 'success' });
    // On rafraîchit la moyenne et les avis affichés à l'écran
    fetchAndDisplayReviews();
  } else {
    // Si l'utilisateur n'a PAS acheté le produit, le backend renvoie l'erreur 403 ici !
    afficherModale("Erreur : " + result.error, { type: 'error', title: 'Envoi de l’avis impossible' });
  }
});

// Lancer le chargement au démarrage de la page
fetchAndDisplayReviews();