// config.js
const CONFIG = {
    //adresse api 
    API_BASE_URL: "http://localhost:3000"
    

};


//price formater
window.formaterPrix = function (montant, devise = 'FC') {
    const valeurNumerique = Number(montant);
    if (!Number.isFinite(valeurNumerique)) {
        throw new TypeError('Le prix doit être un nombre fini.');
    }

    const valeurFormatee = new Intl.NumberFormat('de-DE', {
        maximumFractionDigits: 2
    }).format(valeurNumerique);

    return `${valeurFormatee} ${devise}`;
};
