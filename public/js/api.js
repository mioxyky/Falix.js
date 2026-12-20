/** Client de l'API du panel. Les erreurs portent le message à afficher. */
export class ApiError extends Error {
  constructor(status, body) {
    super(body?.error || 'Le panel a renvoyé une réponse inattendue');
    this.status = status;
    Object.assign(this, body);
  }
}

const parse = text => { try { return JSON.parse(text); } catch { return null; } };

export async function api(method, url, body) {
  let response;
  try {
    response = await fetch(`/api${url}`, {
      method,
      headers: body && { 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body)
    });
  } catch {
    throw new ApiError(0, { error: 'Le panel ne répond pas' });
  }
  const data = parse(await response.text());
  if (!response.ok) throw new ApiError(response.status, data);
  return data;
}

/** Envoi de fichiers. XMLHttpRequest est le seul à exposer la progression. */
export function upload(url, entries, fields = {}, onProgress = () => {}) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.append(key, value);
  data.append('paths', JSON.stringify(entries.map(entry => entry.path)));
  for (const { file } of entries) data.append('files', file);

  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('POST', `/api${url}`);
    request.upload.onprogress = event => event.lengthComputable && onProgress(event.loaded / event.total);
    request.onerror = () => reject(new ApiError(0, { error: 'Envoi interrompu' }));
    request.onload = () => {
      const body = parse(request.responseText);
      if (request.status < 300) resolve(body);
      else reject(new ApiError(request.status, body));
    };
    request.send(data);
  });
}
