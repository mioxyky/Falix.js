/** Chargé avec --import : remplace GitHub par le contenu du dossier FAKE_GITHUB. */
import fs from 'node:fs/promises';
import path from 'node:path';
import { c as createArchive } from 'tar';

const root = process.env.FAKE_GITHUB;

globalThis.fetch = async url => {
  const { sha, checks } = JSON.parse(await fs.readFile(path.join(root, 'state.json'), 'utf8'));
  if (url.includes('/check-runs')) return Response.json({ check_runs: checks });
  if (url.includes('/commits')) return Response.json([{ sha }]);
  if (url.includes('/compare/')) return Response.json({ status: 'ahead' });
  const chunks = [];
  for await (const chunk of createArchive({ cwd: path.join(root, sha), gzip: true }, ['repo'])) chunks.push(chunk);
  return new Response(Buffer.concat(chunks));
};
