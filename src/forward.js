const FORWARD_RESPONSE_MARKER = '__mockServerForwardResponse';

const HOP_BY_HOP_HEADERS = new Set([
  'connection',
  'content-length',
  'expect',
  'host',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'upgrade',
]);
const UNSAFE_RESPONSE_HEADERS = new Set(['content-encoding', 'content-length', 'transfer-encoding']);

function getHeaderValue(headers, name) {
  const lowerName = String(name).toLowerCase();
  const entry = Object.entries(headers).find(([key]) => key.toLowerCase() === lowerName);
  return entry ? entry[1] : null;
}

function getForwardHeaders(headers) {
  const nextHeaders = {};

  for (const [name, value] of Object.entries(headers || {})) {
    if (!HOP_BY_HOP_HEADERS.has(name.toLowerCase())) {
      nextHeaders[name] = value;
    }
  }

  return nextHeaders;
}

function assertForwardUrl(targetUrl) {
  const url = new URL(targetUrl);

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`Forward target must be http or https: ${targetUrl}`);
  }

  return url.toString();
}

function createForwardResponse({ statusCode, headers, buffer, targetUrl }) {
  const bodyText = buffer.toString('utf8');

  return {
    [FORWARD_RESPONSE_MARKER]: true,
    buffer,
    bodyText,
    contentType: getHeaderValue(headers, 'content-type') || 'application/octet-stream',
    headers,
    protocol: 'forward',
    statusCode,
    targetUrl,
    text() {
      return bodyText;
    },
    json() {
      return JSON.parse(bodyText);
    },
    header: {
      get(name) {
        return getHeaderValue(headers, name);
      },
    },
  };
}

async function forwardRequest(targetUrl, request) {
  const url = assertForwardUrl(targetUrl);
  const method = String(request.method || 'GET').toUpperCase();
  const init = {
    headers: getForwardHeaders(request.headers),
    method,
    redirect: 'manual',
  };

  if (method !== 'GET' && method !== 'HEAD' && request.body) {
    init.body = request.body;
  }

  const response = await fetch(url, init);
  const headers = {};

  response.headers.forEach((value, name) => {
    if (!UNSAFE_RESPONSE_HEADERS.has(name.toLowerCase())) {
      headers[name] = value;
    }
  });

  const buffer = Buffer.from(await response.arrayBuffer());

  return createForwardResponse({
    buffer,
    headers,
    statusCode: response.status,
    targetUrl: url,
  });
}

function isForwardResponse(value) {
  return Boolean(value && value[FORWARD_RESPONSE_MARKER]);
}

module.exports = {
  forwardRequest,
  isForwardResponse,
};
