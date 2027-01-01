// Remplace les alertes et confirmations natives des pages vendeur par une modale accessible.
(() => {
    // La file conserve l'ordre des messages et confirmations simultanés.
    const notificationsEnAttente = [];
    let notificationActive = null;
    let dialogue;
    let titreDialogue;
    let messageDialogue;
    let boutonFermer;
    let boutonAnnuler;

    // Construit une seule modale et insère le texte comme contenu, jamais comme HTML.
    function creerDialogueNotification() {
        dialogue = document.createElement('dialog');
        dialogue.className = 'notification-dialog';
        dialogue.setAttribute('aria-labelledby', 'notification-titre');
        dialogue.setAttribute('aria-describedby', 'notification-message');

        const carte = document.createElement('div');
        carte.className = 'notification-dialog__carte';

        const entete = document.createElement('div');
        entete.className = 'notification-dialog__entete';

        const icone = document.createElement('span');
        icone.className = 'notification-dialog__icone';
        icone.setAttribute('aria-hidden', 'true');
        icone.textContent = 'i';

        titreDialogue = document.createElement('h2');
        titreDialogue.id = 'notification-titre';
        titreDialogue.className = 'notification-dialog__titre';
        titreDialogue.textContent = 'Notification';

        messageDialogue = document.createElement('p');
        messageDialogue.id = 'notification-message';
        messageDialogue.className = 'notification-dialog__message';

        const actions = document.createElement('div');
        actions.className = 'notification-dialog__actions';

        boutonAnnuler = document.createElement('button');
        boutonAnnuler.className = 'notification-dialog__annuler';
        boutonAnnuler.type = 'button';
        boutonAnnuler.textContent = 'Annuler';
        boutonAnnuler.hidden = true;

        boutonFermer = document.createElement('button');
        boutonFermer.className = 'notification-dialog__fermer';
        boutonFermer.type = 'button';
        boutonFermer.textContent = 'Compris';
        boutonFermer.setAttribute('autofocus', '');

        entete.append(icone, titreDialogue);
        actions.append(boutonAnnuler, boutonFermer);
        carte.append(entete, messageDialogue, actions);
        dialogue.appendChild(carte);
        document.body.appendChild(dialogue);

        // Le bouton principal accepte la confirmation; pour un message, il ne fait que fermer.
        boutonFermer.addEventListener('click', () => {
            if (notificationActive?.type === 'confirmation') notificationActive.resultat = true;
            dialogue.close();
        });

        // Le bouton secondaire et Échap annulent toujours une confirmation.
        boutonAnnuler.addEventListener('click', () => {
            if (notificationActive) notificationActive.resultat = false;
            dialogue.close();
        });

        // Un clic sur le fond ferme le message ou annule la confirmation en cours.
        dialogue.addEventListener('click', evenement => {
            if (evenement.target === dialogue) {
                if (notificationActive) notificationActive.resultat = false;
                dialogue.close();
            }
        });

        // La fermeture résout l'appel courant puis affiche l'élément suivant de la file.
        dialogue.addEventListener('close', () => {
            if (!notificationActive) return;

            const notificationFermee = notificationActive;
            notificationActive = null;
            if (notificationFermee.focusPrecedent?.isConnected) {
                notificationFermee.focusPrecedent.focus();
            }
            notificationFermee.resoudre(
                notificationFermee.type === 'confirmation'
                    ? notificationFermee.resultat === true
                    : undefined
            );
            afficherNotificationSuivante();
        });
    }

    // Configure le mode message ou confirmation et place le focus sur l'action sûre.
    function afficherNotificationSuivante() {
        if (notificationActive || notificationsEnAttente.length === 0) return;

        notificationActive = notificationsEnAttente.shift();
        notificationActive.focusPrecedent = document.activeElement;
        const estConfirmation = notificationActive.type === 'confirmation';
        titreDialogue.textContent = estConfirmation ? 'Confirmer cette action' : 'Notification';
        messageDialogue.textContent = notificationActive.message;
        boutonAnnuler.hidden = !estConfirmation;
        boutonFermer.textContent = estConfirmation ? 'Confirmer' : 'Compris';
        dialogue.showModal();
        (estConfirmation ? boutonAnnuler : boutonFermer).focus();
    }

    // Ajoute un message à la file et renvoie le résultat choisi dans la modale.
    function ajouterAlaFile(type, message) {
        return new Promise(resoudre => {
            notificationsEnAttente.push({
                type,
                message: String(message ?? ''),
                resultat: false,
                resoudre
            });
            afficherNotificationSuivante();
        });
    }

    // Affiche un message d'information et attend sa fermeture.
    function afficherNotification(message) {
        return ajouterAlaFile('notification', message);
    }

    // Demande une décision explicite et renvoie false si elle est annulée ou fermée.
    function confirmerAction(message) {
        return ajouterAlaFile('confirmation', message);
    }

    // Le script est chargé avec defer : le corps et ses pages sont déjà disponibles ici.
    creerDialogueNotification();
    window.afficherNotification = afficherNotification;
    window.confirmerAction = confirmerAction;
})();
