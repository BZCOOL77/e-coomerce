const http = require('http');
const logger = require('./utilitaire/logger');

logger.info('serveur', 'demarrage', 'Démarrage du serveur HTTP.');
const app = require('./app');

const normalizePort = val => {
  const port = parseInt(val, 10);

  if (isNaN(port)) {
    return val;
  }
  if (port >= 0) {
    return port;
  }
  return false;
};
const port = normalizePort(process.env.PORT ||'3000');
app.set('port', port);

const errorHandler = error => {
  if (error.syscall !== 'listen') {
    throw error;
  }
  const address = server.address();
  const bind = typeof address === 'string' ? 'pipe ' + address : 'port: ' + port;
  switch (error.code) {
    case 'EACCES':
      logger.error('serveur', 'ecoute_port_refusee', 'Droits insuffisants pour écouter sur le point de démarrage demandé.', {
        pointEcoute: bind,
        identifiantErreur: error.code
      }, error);
      process.exit(1);
      break;
    case 'EADDRINUSE':
      logger.error('serveur', 'ecoute_port_occupee', 'Le point de démarrage demandé est déjà utilisé.', {
        pointEcoute: bind,
        identifiantErreur: error.code
      }, error);
      process.exit(1);
      break;
    default:
      throw error;
  }
};

const server = http.createServer(app);

server.on('error', errorHandler);
server.on('listening', () => {
  const address = server.address();
  const bind = typeof address === 'string' ? 'pipe ' + address : 'port ' + port;
  logger.info('serveur', 'ecoute_active', 'Le serveur HTTP est prêt à recevoir des requêtes.', {
    pointEcoute: bind
  });
});

// Journalise le signal et la fermeture, avec un délai de secours si les connexions restent ouvertes.
process.on('SIGTERM', () => {
  logger.info('serveur', 'arret_sigterm_demarre', 'Signal SIGTERM reçu ; fermeture du serveur HTTP.');
  server.close(() => {
    logger.info('serveur', 'arret_sigterm_termine', 'Serveur HTTP fermé après SIGTERM.');
    process.exit(0);
  });
  // Force shutdown after 10 seconds
  setTimeout(() => {
    logger.error('serveur', 'arret_sigterm_force', 'Le délai de fermeture après SIGTERM est dépassé ; arrêt forcé.');
    process.exit(1);
  }, 10000);
});

process.on('SIGINT', () => {
  logger.info('serveur', 'arret_sigint_demarre', 'Signal SIGINT reçu ; fermeture du serveur HTTP.');
  server.close(() => {
    logger.info('serveur', 'arret_sigint_termine', 'Serveur HTTP fermé après SIGINT.');
    process.exit(0);
  });
  // Force shutdown after 10 seconds
  setTimeout(() => {
    logger.error('serveur', 'arret_sigint_force', 'Le délai de fermeture après SIGINT est dépassé ; arrêt forcé.');
    process.exit(1);
  }, 10000);
});

server.listen(port);
