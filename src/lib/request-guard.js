import { isIP } from 'node:net';
import { HttpError } from './errors.js';

const LOCAL_NAME = /^[^.]+$|\.(?:local|localhost|lan|home|internal|home\.arpa)$/;

/**
 * Le panel n'a pas de compte : sans cette protection, n'importe quel site ouvert
 * dans le navigateur pourrait lui envoyer des commandes.
 *
 * - `Host` doit être une adresse IP ou un nom local (contre le DNS rebinding) ;
 * - les requêtes qui modifient quelque chose doivent venir du panel (contre le CSRF).
 */
export function requestGuard(allowedHosts) {
  return (req, _res, next) => {
    const host = req.headers.host || '';
    const name = (URL.parse(`http://${host}`)?.hostname || '').replace(/^\[|\]$/g, '');
    if (!name || !(isIP(name) || LOCAL_NAME.test(name) || allowedHosts.includes(name))) {
      throw new HttpError(403, `Domaine non autorisé : ajoutez « ${name} » à FALIX_ALLOWED_HOSTS`);
    }
    if (!['GET', 'HEAD'].includes(req.method)) {
      const site = req.headers['sec-fetch-site'];
      const { origin } = req.headers;
      const foreign = site ? !['same-origin', 'none'].includes(site) : origin && URL.parse(origin)?.host !== host;
      if (foreign) throw new HttpError(403, 'Requête refusée : elle provient d’un autre site');
    }
    next();
  };
}
