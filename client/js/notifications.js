(function () {
    let toastRegion;
    let modal;
    let modalQueue = [];
    let modalActive = false;

    function getToastRegion() {
        if (toastRegion) return toastRegion;

        toastRegion = document.createElement('div');
        toastRegion.className = 'notification-toasts';
        toastRegion.setAttribute('aria-label', 'Notifications');
        document.body.appendChild(toastRegion);
        return toastRegion;
    }

    function afficherToast(message, options = {}) {
        const type = options.type || 'success';
        const duration = Number.isFinite(options.duration) ? options.duration : 4500;
        const toast = document.createElement('div');
        const icon = document.createElement('span');
        const text = document.createElement('p');
        const closeButton = document.createElement('button');
        const progress = document.createElement('span');
        const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        let timeoutId;
        let isClosing = false;

        toast.className = `notification-toast notification-toast--${type}`;
        toast.setAttribute('role', type === 'error' ? 'alert' : 'status');
        toast.setAttribute('aria-live', type === 'error' ? 'assertive' : 'polite');
        toast.setAttribute('aria-atomic', 'true');

        icon.className = 'notification-toast__icon';
        icon.setAttribute('aria-hidden', 'true');
        icon.textContent = type === 'success' ? '✓' : type === 'error' ? '!' : 'i';

        text.className = 'notification-toast__message';
        text.textContent = String(message);

        closeButton.className = 'notification-toast__close';
        closeButton.type = 'button';
        closeButton.setAttribute('aria-label', 'Fermer la notification');
        closeButton.textContent = '×';

        progress.className = 'notification-toast__progress';
        progress.setAttribute('aria-hidden', 'true');
        progress.style.animationDuration = `${Math.max(0, duration)}ms`;

        function fermer() {
            if (isClosing) return;
            isClosing = true;
            window.clearTimeout(timeoutId);
            if (prefersReducedMotion) {
                toast.remove();
                return;
            }

            toast.classList.add('is-leaving');
            window.setTimeout(() => toast.remove(), 180);
        }

        closeButton.addEventListener('click', fermer);
        toast.append(icon, text, closeButton, progress);
        getToastRegion().appendChild(toast);

        if (duration > 0) timeoutId = window.setTimeout(fermer, duration);
    }

    function creerModale() {
        if (modal) return modal;

        const dialog = document.createElement('dialog');
        const panel = document.createElement('div');
        const icon = document.createElement('span');
        const heading = document.createElement('h2');
        const message = document.createElement('p');
        const closeButton = document.createElement('button');

        dialog.className = 'notification-modal';
        dialog.setAttribute('aria-labelledby', 'notification-modal-title');
        dialog.setAttribute('aria-describedby', 'notification-modal-message');

        panel.className = 'notification-modal__panel';
        icon.className = 'notification-modal__icon';
        icon.setAttribute('aria-hidden', 'true');
        heading.className = 'notification-modal__title';
        heading.id = 'notification-modal-title';
        message.className = 'notification-modal__message';
        message.id = 'notification-modal-message';
        closeButton.className = 'notification-modal__close';
        closeButton.type = 'button';
        closeButton.textContent = 'Fermer';

        closeButton.addEventListener('click', () => dialog.close());
        dialog.addEventListener('click', event => {
            if (event.target === dialog) dialog.close();
        });
        dialog.addEventListener('close', () => {
            modalActive = false;
            const current = modalQueue.shift();
            if (current) current.resolve();
            window.setTimeout(afficherProchaineModale, 0);
        });

        panel.append(icon, heading, message, closeButton);
        dialog.appendChild(panel);
        document.body.appendChild(dialog);
        modal = { dialog, icon, heading, message, closeButton };
        return modal;
    }

    function afficherProchaineModale() {
        if (modalActive || modalQueue.length === 0) return;

        const current = modalQueue[0];
        const elements = creerModale();
        const type = current.options.type || 'info';

        elements.dialog.className = `notification-modal notification-modal--${type}`;
        elements.icon.textContent = type === 'error' ? '!' : type === 'success' ? '✓' : 'i';
        elements.heading.textContent = current.options.title || 'Information';
        elements.message.textContent = String(current.message);
        elements.closeButton.textContent = current.options.closeLabel || 'Fermer';
        modalActive = true;
        elements.dialog.showModal();
        elements.closeButton.focus();
    }

    function afficherModale(message, options = {}) {
        return new Promise(resolve => {
            modalQueue.push({ message, options, resolve });
            afficherProchaineModale();
        });
    }

    window.afficherToast = afficherToast;
    window.afficherModale = afficherModale;
})();
