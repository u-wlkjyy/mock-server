const fs = require('fs/promises');
const path = require('path');
const { MOCK_DIR, SCRIPT_EXTENSION, TEXT_EXTENSION } = require('./config');

const MOCK_EXTENSIONS = [
  { extension: SCRIPT_EXTENSION, responseType: 'script' },
  { extension: TEXT_EXTENSION, responseType: 'file' },
];

function safeDecode(segment) {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function getSafePathSegments(pathname) {
  const segments = [];

  for (const rawSegment of pathname.split('/')) {
    if (!rawSegment) {
      continue;
    }

    const segment = safeDecode(rawSegment);
    const isUnsafe =
      segment === '.' ||
      segment === '..' ||
      segment.includes('/') ||
      segment.includes('\\') ||
      segment.includes('\0');

    if (isUnsafe) {
      return null;
    }

    segments.push(segment);
  }

  return segments;
}

function isInsideMockDir(filePath) {
  const relativePath = path.relative(MOCK_DIR, filePath);
  return relativePath === '' || (!relativePath.startsWith('..') && !path.isAbsolute(relativePath));
}

function joinMockPath(segments) {
  const filePath = path.join(MOCK_DIR, ...segments);
  return isInsideMockDir(filePath) ? filePath : null;
}

function getKnownExtension(basePath) {
  const lowerBasePath = basePath.toLowerCase();
  return MOCK_EXTENSIONS.find((item) => lowerBasePath.endsWith(item.extension));
}

function pushMockCandidates(candidates, basePath, matchType, method) {
  if (!basePath || !isInsideMockDir(basePath)) {
    return;
  }

  const knownExtension = getKnownExtension(basePath);
  const headerBasePath = knownExtension
    ? basePath.slice(0, -knownExtension.extension.length)
    : basePath;

  if (knownExtension) {
    candidates.push({
      filePath: basePath,
      headerBasePath,
      responseType: knownExtension.responseType,
      matchType,
    });
    return;
  }

  for (const item of MOCK_EXTENSIONS) {
    candidates.push({
      filePath: `${basePath}.${method}${item.extension}`,
      headerBasePath,
      responseType: item.responseType,
      matchType: `${matchType}:method`,
    });
  }

  for (const item of MOCK_EXTENSIONS) {
    candidates.push({
      filePath: `${basePath}${item.extension}`,
      headerBasePath,
      responseType: item.responseType,
      matchType: `${matchType}:fallback`,
    });
  }
}

function buildMockCandidates(pathname, method) {
  const segments = getSafePathSegments(pathname);

  if (!segments) {
    return [];
  }

  const candidates = [];
  const basePath = joinMockPath(segments);

  if (!basePath) {
    return candidates;
  }

  if (segments.length > 0) {
    pushMockCandidates(candidates, basePath, 'exact', method);
  }

  pushMockCandidates(candidates, path.join(basePath, 'index'), 'index', method);

  if (segments.length > 0) {
    const parentPath = joinMockPath(segments.slice(0, -1));
    pushMockCandidates(candidates, path.join(parentPath, 'mock_any'), 'wildcard', method);

    for (let prefixLength = segments.length - 1; prefixLength >= 0; prefixLength -= 1) {
      const prefixPath = joinMockPath(segments.slice(0, prefixLength));
      pushMockCandidates(candidates, path.join(prefixPath, 'mock_any_all'), 'wildcard_all', method);
    }
  }

  return candidates;
}

async function findMockFile(pathname, reqMethod) {
  const method = String(reqMethod || 'GET').toLowerCase();
  const candidates = buildMockCandidates(pathname, method);

  for (const candidate of candidates) {
    try {
      const stat = await fs.stat(candidate.filePath);

      if (stat.isFile()) {
        return {
          ...candidate,
          relativePath: path.relative(MOCK_DIR, candidate.filePath).split(path.sep).join('/'),
        };
      }
    } catch {
      // Try the next candidate.
    }
  }

  return null;
}

function getMockContentType(buffer) {
  const text = buffer.toString('utf8');
  const trimmed = text.trim();

  if (trimmed) {
    try {
      JSON.parse(trimmed);
      return 'application/json; charset=utf-8';
    } catch {
      // Fall back to plain text below.
    }
  }

  return 'text/plain; charset=utf-8';
}

module.exports = {
  findMockFile,
  getMockContentType,
};
