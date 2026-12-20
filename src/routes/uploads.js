import fs from 'node:fs/promises';
import multer from 'multer';
import { badRequest, HttpError } from '../lib/errors.js';

const MAX_FILES = 1000;
const MAX_FILE_SIZE = 20 * 1024 * 1024;
const MESSAGES = {
  LIMIT_FILE_SIZE: 'Un fichier dépasse 20 Mo',
  LIMIT_FILE_COUNT: '1 000 fichiers maximum par envoi'
};

/**
 * Reçoit les fichiers dans le dossier temporaire puis remplit `req.uploads` avec
 * `{ source, path }`. Les chemins arrivent à part, dans le champ `paths`, car les
 * navigateurs retirent les dossiers des noms de fichiers.
 */
export function receiveFiles(directory) {
  const parse = multer({
    dest: directory,
    limits: { fileSize: MAX_FILE_SIZE, files: MAX_FILES, fieldSize: 1024 * 1024 }
  }).array('files');

  return (req, res, next) => {
    res.on('close', () => {
      for (const file of req.files || []) fs.rm(file.path, { force: true }).catch(console.error);
    });
    parse(req, res, error => {
      if (error) return next(MESSAGES[error.code] ? new HttpError(413, MESSAGES[error.code]) : error);
      let paths;
      try { paths = JSON.parse(req.body?.paths); } catch { /* vérifié juste après */ }
      if (!Array.isArray(paths) || !paths.length || paths.length !== req.files?.length) {
        return next(badRequest('Liste de fichiers invalide'));
      }
      req.uploads = paths.map((path, index) => ({ source: req.files[index].path, path }));
      next();
    });
  };
}
