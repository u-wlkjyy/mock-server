const fs = require('fs/promises');
const path = require('path');
const { MOCK_DIR, TEXT_EXTENSION } = require('./config');

function setHeaderValue(headers, name, value) {
  const existingName = Object.keys(headers).find((key) => key.toLowerCase() === name.toLowerCase());

  if (existingName) {
    delete headers[existingName];
  }

  headers[name] = value;
}

function getHeaderValue(headers, name) {
  const entry = Object.entries(headers).find(([key]) => key.toLowerCase() === name.toLowerCase());
  return entry ? entry[1] : null;
}

function parseHeaderText(text) {
  const headers = {};

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();

    if (!line || line.startsWith('#')) {
      continue;
    }

    const separatorIndex = line.indexOf(':');

    if (separatorIndex <= 0) {
      continue;
    }

    const name = line.slice(0, separatorIndex).trim();
    const value = line.slice(separatorIndex + 1).trim();

    if (name) {
      setHeaderValue(headers, name, value);
    }
  }

  return headers;
}

async function readMockResponseHeaders(mockFile, reqMethod) {
  const method = String(reqMethod || 'GET').toLowerCase();
  const candidates = [
    { filePath: `${mockFile.headerBasePath}.header${TEXT_EXTENSION}`, matchType: 'fallback' },
    { filePath: `${mockFile.headerBasePath}.${method}.header${TEXT_EXTENSION}`, matchType: 'method' },
  ];
  const headers = {};
  const headerFiles = [];

  for (const candidate of candidates) {
    try {
      const text = await fs.readFile(candidate.filePath, 'utf8');
      const parsedHeaders = parseHeaderText(text);

      for (const [name, value] of Object.entries(parsedHeaders)) {
        setHeaderValue(headers, name, value);
      }

      headerFiles.push({
        path: path.relative(MOCK_DIR, candidate.filePath).split(path.sep).join('/'),
        matchType: candidate.matchType,
      });
    } catch {
      // Header sidecar files are optional.
    }
  }

  return {
    headers,
    headerFiles,
  };
}

module.exports = {
  getHeaderValue,
  readMockResponseHeaders,
  setHeaderValue,
};
