const fs = require('fs/promises');
const path = require('path');
const { WEBUI_DIR } = require('./config');
const { sendJson } = require('./http');
const { createMockFile, listMockFiles, readMockFile, writeMockFile } = require('./mockFileManager');
const { getRequestBody } = require('./requestBody');

const WEBUI_FILES = new Map([
  ['/mockserver', { fileName: 'mockserver.html', contentType: 'text/html; charset=utf-8' }],
  ['/mockserver/', { fileName: 'mockserver.html', contentType: 'text/html; charset=utf-8' }],
  ['/mockserver/app.css', { fileName: 'mockserver.css', contentType: 'text/css; charset=utf-8' }],
  ['/mockserver/app.js', { fileName: 'mockserver.js', contentType: 'application/javascript; charset=utf-8' }],
]);

function isMockserverPath(pathname) {
  return pathname === '/mockserver' || pathname.startsWith('/mockserver/');
}

async function serveWebUiFile(req, res, fileName, contentType) {
  const filePath = path.join(WEBUI_DIR, fileName);
  const buffer = await fs.readFile(filePath);
  res.statusCode = 200;
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', contentType);

  if (req.method === 'HEAD') {
    res.end();
    return;
  }

  res.end(buffer);
}

async function getJsonPayload(req) {
  const body = await getRequestBody(req);

  if (!body.text.trim()) {
    return {};
  }

  try {
    return JSON.parse(body.text);
  } catch {
    throw new Error('Request body must be valid JSON');
  }
}

function getErrorStatusCode(error) {
  if (error.code === 'EEXIST') {
    return 409;
  }

  if (error.code === 'ENOENT') {
    return 404;
  }

  return 400;
}

async function sendWebUiJson(req, res, action) {
  try {
    sendJson(req, res, 200, await action());
  } catch (error) {
    sendJson(req, res, getErrorStatusCode(error), {
      ok: false,
      error: error.message,
    });
  }
}

function createWebUiHandler(recordStore) {
  return async function handleMockserverRoute(req, res, url) {
    if (!isMockserverPath(url.pathname)) {
      return false;
    }

    if (req.method === 'OPTIONS') {
      res.statusCode = 204;
      res.end();
      return true;
    }

    if (url.pathname === '/mockserver/records') {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        sendJson(req, res, 405, { ok: false, error: 'Method not allowed' });
        return true;
      }

      sendJson(req, res, 200, { records: recordStore.getRecords() });
      return true;
    }

    if (url.pathname === '/mockserver/clear') {
      if (req.method !== 'POST' && req.method !== 'DELETE') {
        sendJson(req, res, 405, { ok: false, error: 'Method not allowed' });
        return true;
      }

      recordStore.clear();
      sendJson(req, res, 200, { ok: true, records: recordStore.getRecords() });
      return true;
    }

    if (url.pathname === '/mockserver/mock-files') {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        sendJson(req, res, 405, { ok: false, error: 'Method not allowed' });
        return true;
      }

      await sendWebUiJson(req, res, async () => ({ files: await listMockFiles() }));
      return true;
    }

    if (url.pathname === '/mockserver/mock-file') {
      if (req.method === 'GET' || req.method === 'HEAD') {
        const filePath = url.searchParams.get('path');
        await sendWebUiJson(req, res, () => readMockFile(filePath));
        return true;
      }

      if (req.method === 'POST' || req.method === 'PUT') {
        await sendWebUiJson(req, res, async () => {
          const payload = await getJsonPayload(req);
          return writeMockFile(payload.path, payload.content);
        });
        return true;
      }

      sendJson(req, res, 405, { ok: false, error: 'Method not allowed' });
      return true;
    }

    if (url.pathname === '/mockserver/mock-file/create') {
      if (req.method !== 'POST') {
        sendJson(req, res, 405, { ok: false, error: 'Method not allowed' });
        return true;
      }

      await sendWebUiJson(req, res, async () => {
        const payload = await getJsonPayload(req);
        return createMockFile(payload);
      });
      return true;
    }

    const webUiFile = WEBUI_FILES.get(url.pathname);

    if (webUiFile) {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        sendJson(req, res, 405, { ok: false, error: 'Method not allowed' });
        return true;
      }

      await serveWebUiFile(req, res, webUiFile.fileName, webUiFile.contentType);
      return true;
    }

    sendJson(req, res, 404, { ok: false, error: 'Mockserver UI route not found' });
    return true;
  };
}

module.exports = {
  createWebUiHandler,
};
