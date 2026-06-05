const fs = require('fs/promises');
const path = require('path');
const vm = require('vm');
const { MOCK_DIR, SCRIPT_TIMEOUT_MS } = require('./config');
const { forwardRequest, isForwardResponse } = require('./forward');
const { getHeaderValue, setHeaderValue } = require('./mockHeaders');

const MIME_TYPES = {
  '.csv': 'text/csv; charset=utf-8',
  '.gif': 'image/gif',
  '.html': 'text/html; charset=utf-8',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.json': 'application/json; charset=utf-8',
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.webp': 'image/webp',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.zip': 'application/zip',
};

function createParamAccessor(searchParams) {
  const values = Object.fromEntries(searchParams.entries());
  const accessor = { ...values };

  Object.defineProperties(accessor, {
    get: {
      enumerable: false,
      value(name) {
        return searchParams.get(String(name));
      },
    },
    getAll: {
      enumerable: false,
      value(name) {
        return searchParams.getAll(String(name));
      },
    },
    has: {
      enumerable: false,
      value(name) {
        return searchParams.has(String(name));
      },
    },
    all: {
      enumerable: false,
      value() {
        return Object.fromEntries(searchParams.entries());
      },
    },
    toJSON: {
      enumerable: false,
      value() {
        return Object.fromEntries(searchParams.entries());
      },
    },
  });

  return accessor;
}

function getQueryParams(details) {
  const url = new URL(details.fullPath || '/', 'http://localhost');
  return createParamAccessor(url.searchParams);
}

function getFormParams(rawBody, headers) {
  const contentType = String(headers['content-type'] || '').toLowerCase();

  if (!contentType.includes('application/x-www-form-urlencoded')) {
    return createParamAccessor(new URLSearchParams());
  }

  return createParamAccessor(new URLSearchParams(rawBody || ''));
}

function getValueByPath(value, propertyPath) {
  if (!propertyPath) {
    return value;
  }

  const parts = String(propertyPath).split('.').filter(Boolean);
  let current = value;

  for (const part of parts) {
    if (current === null || current === undefined) {
      return undefined;
    }

    current = current[part];
  }

  return current;
}

function createJsonAccessor(value) {
  const jsonValue = value && typeof value === 'object' ? value : {};
  const accessor = Array.isArray(jsonValue) ? [...jsonValue] : { ...jsonValue };

  Object.defineProperties(accessor, {
    get: {
      enumerable: false,
      value(propertyPath, fallbackValue = null) {
        const nextValue = getValueByPath(jsonValue, propertyPath);
        return nextValue === undefined ? fallbackValue : nextValue;
      },
    },
    has: {
      enumerable: false,
      value(propertyPath) {
        return getValueByPath(jsonValue, propertyPath) !== undefined;
      },
    },
    all: {
      enumerable: false,
      value() {
        return jsonValue;
      },
    },
    toJSON: {
      enumerable: false,
      value() {
        return jsonValue;
      },
    },
  });

  return accessor;
}

function createScriptContext(details, requestHeaders, method) {
  const query = getQueryParams(details);
  const form = getFormParams(details.body, requestHeaders);
  const json = createJsonAccessor(details.bodyJson);
  const forwardRequestOptions = {
    body: details.body,
    headers: requestHeaders,
    method,
  };
  const state = {
    headers: {},
    statusCode: 200,
  };
  const context = {
    request: {
      id: details.requestId,
      path: details.path,
      fullPath: details.fullPath,
      query,
      form,
      json,
      mockFile: details.mockFile,
    },
    query,
    form,
    json,
    path: details.path,
    fullPath: details.fullPath,
    forward(targetUrl) {
      return forwardRequest(targetUrl, forwardRequestOptions);
    },
    header: {
      set(name, value) {
        setHeaderValue(state.headers, String(name), String(value));
      },
      get(name) {
        return getHeaderValue(state.headers, String(name));
      },
      delete(name) {
        const existingName = Object.keys(state.headers).find((key) => key.toLowerCase() === String(name).toLowerCase());

        if (existingName) {
          delete state.headers[existingName];
        }
      },
    },
    status: {
      set(statusCode) {
        const nextStatusCode = Number(statusCode);

        if (Number.isInteger(nextStatusCode) && nextStatusCode >= 100 && nextStatusCode <= 999) {
          state.statusCode = nextStatusCode;
        }
      },
      get() {
        return state.statusCode;
      },
    },
  };

  return {
    context,
    state,
  };
}

function getOnRequest(module, sandbox) {
  if (typeof module.exports === 'function') {
    return module.exports;
  }

  if (module.exports && typeof module.exports.onRequest === 'function') {
    return module.exports.onRequest;
  }

  if (typeof sandbox.onRequest === 'function') {
    return sandbox.onRequest;
  }

  return null;
}

function withTimeout(promise, timeoutMs) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`Script timed out after ${timeoutMs}ms`));
    }, timeoutMs);
  });

  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function isInsideMockDir(filePath) {
  const relativePath = path.relative(MOCK_DIR, filePath);
  return relativePath === '' || (!relativePath.startsWith('..') && !path.isAbsolute(relativePath));
}

function safeDecode(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function resolveMockFilePath(relativeFilePath) {
  const cleanPath = relativeFilePath.replace(/^\/+/, '');
  const segments = cleanPath.split('/').filter(Boolean).map(safeDecode);
  const isUnsafe = segments.some(
    (segment) =>
      segment === '.' ||
      segment === '..' ||
      segment.includes('/') ||
      segment.includes('\\') ||
      segment.includes('\0')
  );

  if (isUnsafe || !segments.length) {
    throw new Error(`Invalid file download path: ${relativeFilePath}`);
  }

  const filePath = path.join(MOCK_DIR, ...segments);

  if (!isInsideMockDir(filePath)) {
    throw new Error(`File download path is outside mock directory: ${relativeFilePath}`);
  }

  return filePath;
}

function getDownloadParts(fileReturnValue) {
  const spec = fileReturnValue.slice('file://'.length);
  const renameIndex = spec.lastIndexOf('@');
  const sourcePath = renameIndex >= 0 ? spec.slice(0, renameIndex) : spec;
  const downloadName = renameIndex >= 0 ? safeDecode(spec.slice(renameIndex + 1)) : path.basename(sourcePath);

  return {
    sourcePath,
    downloadName: path.basename(downloadName || path.basename(sourcePath)),
  };
}

function getContentType(filePath) {
  return MIME_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
}

function getContentDisposition(downloadName) {
  const safeName = downloadName.replace(/["\\\r\n]/g, '_');
  return `attachment; filename="${safeName}"`;
}

function getRedirectParts(redirectReturnValue) {
  const spec = redirectReturnValue.slice('direct://'.length);
  const separatorIndex = spec.indexOf('@');

  if (separatorIndex <= 0) {
    throw new Error(`Invalid direct redirect value: ${redirectReturnValue}`);
  }

  const statusCode = Number(spec.slice(0, separatorIndex));
  const target = spec.slice(separatorIndex + 1).trim();

  if (!Number.isInteger(statusCode) || statusCode < 300 || statusCode > 399 || !target) {
    throw new Error(`Invalid direct redirect value: ${redirectReturnValue}`);
  }

  return {
    statusCode,
    target,
  };
}

async function normalizeProtocolStringResult(result, forwardRequestOptions) {
  const value = result.trim();

  if (value.startsWith('file://')) {
    const { sourcePath, downloadName } = getDownloadParts(value);
    const filePath = resolveMockFilePath(sourcePath);
    const stat = await fs.stat(filePath);

    return {
      bodySize: stat.size,
      bodyText: `[file download] ${sourcePath}`,
      contentType: getContentType(filePath),
      headers: {
        'Content-Disposition': getContentDisposition(downloadName),
      },
      protocol: 'file',
      statusCode: 200,
      streamPath: filePath,
    };
  }

  if (value.startsWith('image://')) {
    const sourcePath = value.slice('image://'.length);
    const filePath = resolveMockFilePath(sourcePath);
    const stat = await fs.stat(filePath);

    return {
      bodySize: stat.size,
      bodyText: `[image] ${sourcePath}`,
      contentType: getContentType(filePath),
      headers: {},
      protocol: 'image',
      statusCode: 200,
      streamPath: filePath,
    };
  }

  if (value.startsWith('direct://')) {
    const { statusCode, target } = getRedirectParts(value);

    return {
      buffer: Buffer.from(''),
      bodyText: `[redirect] ${target}`,
      contentType: 'text/plain; charset=utf-8',
      headers: {
        Location: target,
      },
      protocol: 'direct',
      statusCode,
    };
  }

  if (value.startsWith('forward://')) {
    const targetUrl = value.slice('forward://'.length).trim();
    return forwardRequest(targetUrl, forwardRequestOptions);
  }

  return null;
}

async function normalizeScriptResult(result, forwardRequestOptions) {
  if (isForwardResponse(result)) {
    return result;
  }

  if (Buffer.isBuffer(result)) {
    return {
      buffer: result,
      bodyText: result.toString('utf8'),
      contentType: 'application/octet-stream',
      headers: {},
    };
  }

  if (typeof result === 'string') {
    const protocolResult = await normalizeProtocolStringResult(result, forwardRequestOptions);

    if (protocolResult) {
      return protocolResult;
    }

    return {
      buffer: Buffer.from(result),
      bodyText: result,
      contentType: 'text/plain; charset=utf-8',
      headers: {},
    };
  }

  if (result === undefined) {
    return {
      buffer: Buffer.from(''),
      bodyText: '',
      contentType: 'text/plain; charset=utf-8',
      headers: {},
    };
  }

  const bodyText = JSON.stringify(result, null, 2);

  return {
    buffer: Buffer.from(bodyText),
    bodyText,
    contentType: 'application/json; charset=utf-8',
    headers: {},
  };
}

async function runMockScript(mockFile, details, requestBody, requestHeaders, method) {
  const source = await fs.readFile(mockFile.filePath, 'utf8');
  const module = { exports: {} };
  const sandbox = {
    Buffer,
    URL,
    URLSearchParams,
    clearTimeout,
    console,
    module,
    require,
    setTimeout,
  };
  sandbox.exports = module.exports;
  sandbox.global = sandbox;
  sandbox.globalThis = sandbox;

  const vmContext = vm.createContext(sandbox);
  const script = new vm.Script(source, {
    filename: mockFile.filePath,
  });

  script.runInContext(vmContext, {
    timeout: SCRIPT_TIMEOUT_MS,
  });

  const onRequest = getOnRequest(module, sandbox);

  if (!onRequest) {
    throw new Error('Mock script must define onRequest(request_body, headers, method, context)');
  }

  const forwardRequestOptions = {
    body: details.body,
    headers: requestHeaders,
    method,
  };
  const { context, state } = createScriptContext(details, requestHeaders, method);
  const result = await withTimeout(
    Promise.resolve(onRequest(requestBody, requestHeaders, method, context)),
    SCRIPT_TIMEOUT_MS
  );
  const normalized = await normalizeScriptResult(result, forwardRequestOptions);
  const responseHeaders = { ...normalized.headers };

  for (const [name, value] of Object.entries(state.headers)) {
    setHeaderValue(responseHeaders, name, value);
  }

  return {
    ...normalized,
    headers: responseHeaders,
    statusCode: state.statusCode === 200 && normalized.statusCode ? normalized.statusCode : state.statusCode,
  };
}

module.exports = {
  normalizeProtocolStringResult,
  runMockScript,
};
