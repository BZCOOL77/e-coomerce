// UTILITAIRE CENTRALISÉ POUR JOURNALISER LES ÉVÉNEMENTS ET ERREURS DU BACKEND EN JSON.
const CLE_SENSIBLE = /password|mot.?de.?passe|secret|token|authorization|cookie|otp|(?:^|[^a-z])code(?:$|[^a-z]|otp|ramassage|livraison|verification|reset|auth)|email|telephone|phone|adresse|address|paiement|payment|body/i;

const masquerTexteSensible = valeur => String(valeur)
    .replace(/(mongodb(?:\+srv)?:\/\/[^:\s/@]+:)[^@\s]+@/gi, '$1[MASKED]@')
    .replace(/(["']?(?:password|passwd|mot.?de.?passe|secret|token|authorization|api[_-]?key|otp|code(?:otp|ramassage|livraison|verification|reset|auth)|email|telephone|phone|adresse|address|paiement|payment|body)["']?\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s,;&]+)/gi, '$1[MASKED]');

// Masque les champs sensibles même si un appelant les ajoute par mégarde au contexte.
const nettoyerContexte = (valeur, cle = '') => {
    if (CLE_SENSIBLE.test(cle)) {
        return '[MASKED]';
    }

    if (typeof valeur === 'string') {
        return masquerTexteSensible(valeur);
    }
    if (valeur instanceof Date) {
        return valeur.toISOString();
    }
    if (Array.isArray(valeur)) {
        return valeur.map(element => nettoyerContexte(element));
    }
    if (valeur && typeof valeur.toHexString === 'function') {
        return valeur.toHexString();
    }
    if (valeur && Object.getPrototypeOf(valeur) === Object.prototype) {
        return Object.fromEntries(
            Object.entries(valeur).map(([cleEnfant, valeurEnfant]) => [
                cleEnfant,
                nettoyerContexte(valeurEnfant, cleEnfant)
            ])
        );
    }

    return valeur;
};

const detailsErreur = error => {
    const erreurNormalisee = error instanceof Error ? error : new Error(String(error));

    return {
        nom: erreurNormalisee.name,
        message: masquerTexteSensible(erreurNormalisee.message),
        code: erreurNormalisee.code,
        pile: erreurNormalisee.stack
            ? masquerTexteSensible(erreurNormalisee.stack)
            : undefined
    };
};

// Chaque appel écrit une seule ligne JSON horodatée, exploitable par un terminal
// ou un collecteur de logs. Ne jamais fournir un corps de requête ou un secret.
const ecrireJournal = (niveau, module, operation, message, contexte, error) => {
    const entree = {
        timestamp: new Date().toISOString(),
        level: niveau,
        module,
        operation,
        message: masquerTexteSensible(message),
        contexte: nettoyerContexte(contexte || {})
    };

    if (error !== undefined && error !== null) {
        entree.erreur = detailsErreur(error);
    }

    const ligne = JSON.stringify(entree);
    if (niveau === 'error') {
        console.error(ligne);
    } else if (niveau === 'warn') {
        console.warn(ligne);
    } else {
        console.log(ligne);
    }
};

module.exports = {
    info: (module, operation, message, contexte = {}) =>
        ecrireJournal('info', module, operation, message, contexte),
    warn: (module, operation, message, contexte = {}) =>
        ecrireJournal('warn', module, operation, message, contexte),
    error: (module, operation, message, contexte = {}, error) =>
        ecrireJournal('error', module, operation, message, contexte, error)
};
