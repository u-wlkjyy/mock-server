const fs = require('fs');
const fsp = require('fs/promises');
const { randomUUID } = require('crypto');
const { setCorsHeaders } = require('./http');
const { getHeaderValue, readMockResponseHeaders, setHeaderValue } = require('./mockHeaders');
const { findMockFile, getMockContentType } = require('./mockResolver');
const { getRequestBody, parseBody } = require('./requestBody');
const { normalizeProtocolStringResult, runMockScript } = require('./scriptRunner');

function logRequestRecord(record) {
  console.log('--- Mock Request ---');
  console.log(JSON.stringify(record, null, 2));
  console.log('---------------------');
}

function createRequestDetails(requestId, req, url, body, bodyJson, mockFile) {
  return {
    requestId,
    timestamp: new Date().toISOString(),
    method: req.method,
    path: url.pathname,
    fullPath: `${url.pathname}${url.search}`,
    query: Object.fromEntries(url.searchParams.entries()),
    headers: req.headers,
    body: body.text,
    bodyJson,
    bodySize: body.size,
    mockFile: mockFile
      ? {
          path: mockFile.relativePath,
          matchType: mockFile.matchType,
          responseType: mockFile.responseType,
        }
      : null,
  };
}

function applyHeaders(res, headers) {
  for (const [name, value] of Object.entries(headers)) {
    res.setHeader(name, value);
  }
}

function sendBody(req, res, body) {
  if (req.method === 'HEAD') {
    res.end();
    return;
  }

  res.end(body);
}

function sendResponse(req, res, response) {
  if (typeof response.bodySize === 'number' && !res.hasHeader('Content-Length')) {
    res.setHeader('Content-Length', response.bodySize);
  }

  if (req.method === 'HEAD') {
    res.end();
    return;
  }

  if (response.streamPath) {
    const stream = fs.createReadStream(response.streamPath);

    stream.on('error', (error) => {
      console.error('Stream response error:', error);

      if (!res.headersSent) {
        res.statusCode = 500;
      }

      res.end();
    });

    stream.pipe(res);
    return;
  }

  sendBody(req, res, response.buffer);
}

function getResponseBodySize(response) {
  if (typeof response.bodySize === 'number') {
    return response.bodySize;
  }

  return response.buffer ? response.buffer.length : 0;
}

function createRequestHandler({ handleMockserverRoute, recordStore }) {
  return async function handleRequest(req, res) {
    const requestId = randomUUID();
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

    setCorsHeaders(res, req);

    if (await handleMockserverRoute(req, res, url)) {
      return;
    }

    const body = await getRequestBody(req);
    const bodyJson = parseBody(body.text, req.headers);
    const mockFile = await findMockFile(url.pathname, req.method);
    const details = createRequestDetails(requestId, req, url, body, bodyJson, mockFile);

    if (mockFile) {
      const mockHeaders = await readMockResponseHeaders(mockFile, req.method);

      if (mockFile.responseType === 'script') {
        try {
          const requestBody = bodyJson !== null ? bodyJson : body.text;
          const scriptResponse = await runMockScript(mockFile, details, requestBody, req.headers, req.method);
          const responseHeaders = {
            'Content-Type': scriptResponse.contentType,
          };

          for (const [name, value] of Object.entries(mockHeaders.headers)) {
            setHeaderValue(responseHeaders, name, value);
          }

          for (const [name, value] of Object.entries(scriptResponse.headers)) {
            setHeaderValue(responseHeaders, name, value);
          }

          const record = {
            ...details,
            response: {
              mode: 'script',
              statusCode: scriptResponse.statusCode,
              contentType: getHeaderValue(responseHeaders, 'content-type'),
              headers: responseHeaders,
              headerFiles: mockHeaders.headerFiles,
              body: scriptResponse.bodyText,
              bodySize: getResponseBodySize(scriptResponse),
            },
          };

          logRequestRecord(record);
          recordStore.add(record);
          res.statusCode = scriptResponse.statusCode;
          applyHeaders(res, responseHeaders);
          sendResponse(req, res, scriptResponse);
          return;
        } catch (error) {
          const responseBody = JSON.stringify(
            {
              ok: false,
              error: error.message,
            },
            null,
            2
          );
          const responseHeaders = {
            'Content-Type': 'application/json; charset=utf-8',
          };
          const record = {
            ...details,
            response: {
              mode: 'script-error',
              statusCode: 500,
              contentType: responseHeaders['Content-Type'],
              headers: responseHeaders,
              headerFiles: mockHeaders.headerFiles,
              body: responseBody,
              bodySize: Buffer.byteLength(responseBody),
            },
          };

          logRequestRecord(record);
          recordStore.add(record);
          res.statusCode = 500;
          applyHeaders(res, responseHeaders);
          sendBody(req, res, responseBody);
          return;
        }
      }

      const mockBuffer = await fsp.readFile(mockFile.filePath);
      const mockText = mockBuffer.toString('utf8');
      const protocolResponse = await normalizeProtocolStringResult(mockText, {
        body: body.text,
        headers: req.headers,
        method: req.method,
      });
      const responseBody = protocolResponse ? protocolResponse.bodyText : mockText;
      const responseHeaders = {
        'Content-Type': protocolResponse ? protocolResponse.contentType : getMockContentType(mockBuffer),
      };

      for (const [name, value] of Object.entries(mockHeaders.headers)) {
        setHeaderValue(responseHeaders, name, value);
      }

      if (protocolResponse) {
        for (const [name, value] of Object.entries(protocolResponse.headers)) {
          setHeaderValue(responseHeaders, name, value);
        }
      }

      const statusCode = protocolResponse ? protocolResponse.statusCode : 200;
      const responsePayload = protocolResponse || {
        buffer: mockBuffer,
      };
      const record = {
        ...details,
        response: {
          mode: protocolResponse ? `protocol:${protocolResponse.protocol}` : 'mock-file',
          statusCode,
          contentType: getHeaderValue(responseHeaders, 'content-type'),
          headers: responseHeaders,
          headerFiles: mockHeaders.headerFiles,
          body: responseBody,
          bodySize: getResponseBodySize(responsePayload),
        },
      };

      logRequestRecord(record);
      recordStore.add(record);
      res.statusCode = statusCode;
      applyHeaders(res, responseHeaders);
      sendResponse(req, res, responsePayload);
      return;
    }

    if (req.method === 'OPTIONS') {
      const record = {
        ...details,
        response: {
          mode: 'preflight',
          statusCode: 204,
          contentType: null,
          headers: {},
          headerFiles: [],
          body: '',
          bodySize: 0,
        },
      };

      logRequestRecord(record);
      recordStore.add(record);
      res.statusCode = 204;
      res.end();
      return;
    }

    const echoPayload = {
      ok: true,
      ...details,
    };
    const responseBody = JSON.stringify(echoPayload, null, 2);
    const responseHeaders = {
      'Content-Type': 'application/json; charset=utf-8',
    };
    const record = {
      ...details,
      response: {
        mode: 'echo',
        statusCode: 200,
        contentType: responseHeaders['Content-Type'],
        headers: responseHeaders,
        headerFiles: [],
        body: responseBody,
        bodySize: Buffer.byteLength(responseBody),
      },
    };

    logRequestRecord(record);
    recordStore.add(record);
    res.statusCode = 200;
    applyHeaders(res, responseHeaders);
    sendBody(req, res, responseBody);
  };
}

module.exports = {
  createRequestHandler,
};
