const fs = require('fs/promises');
const path = require('path');
const { MOCK_DIR } = require('./config');

const METHOD_SUFFIXES = new Set(['get', 'post', 'put', 'patch', 'delete', 'options', 'head']);

function safeDecode(segment) {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function isInsideMockDir(filePath) {
  const relativePath = path.relative(MOCK_DIR, filePath);
  return relativePath === '' || (!relativePath.startsWith('..') && !path.isAbsolute(relativePath));
}

function assertSafeSegment(segment) {
  const nextSegment = safeDecode(String(segment || '').trim());

  if (
    !nextSegment ||
    nextSegment === '.' ||
    nextSegment === '..' ||
    nextSegment.includes('/') ||
    nextSegment.includes('\\') ||
    nextSegment.includes('\0')
  ) {
    throw new Error(`Invalid path segment: ${segment}`);
  }

  return nextSegment;
}

function getPathSegments(inputPath) {
  const pathname = String(inputPath || '').split('?')[0].replace(/^\/+/, '');

  if (!pathname) {
    throw new Error('Mock path is required');
  }

  return pathname.split('/').filter(Boolean).map(assertSafeSegment);
}

function getExtension(type) {
  if (type === 'dynamic') {
    return '.js';
  }

  if (type === 'header') {
    return '.header.txt';
  }

  return '.txt';
}

function getCreateRelativePath(inputPath, method = 'ANY', type = 'static') {
  const segments = getPathSegments(inputPath);
  const normalizedMethod = String(method || 'ANY').toLowerCase();
  const extension = getExtension(type);
  const lastSegment = segments[segments.length - 1];
  const useTrailingIndex = String(inputPath).endsWith('/');
  const useNamedIndex = lastSegment.toLowerCase() === 'index';
  const fileBaseSegments = useTrailingIndex
    ? segments.concat('index')
    : useNamedIndex
      ? segments.slice(0, -1).concat('index')
      : segments;
  const fileBaseName = fileBaseSegments[fileBaseSegments.length - 1];
  const directorySegments = fileBaseSegments.slice(0, -1);
  const methodSuffix = normalizedMethod === 'any' ? '' : `.${normalizedMethod}`;

  if (methodSuffix && !METHOD_SUFFIXES.has(normalizedMethod)) {
    throw new Error(`Unsupported method: ${method}`);
  }

  return path.posix.join(...directorySegments, `${fileBaseName}${methodSuffix}${extension}`);
}

function getSafeMockFilePath(relativePath) {
  const segments = String(relativePath || '').split('/').filter(Boolean).map(assertSafeSegment);

  if (!segments.length) {
    throw new Error('Mock file path is required');
  }

  const filePath = path.join(MOCK_DIR, ...segments);

  if (!isInsideMockDir(filePath)) {
    throw new Error(`Path is outside mock directory: ${relativePath}`);
  }

  return {
    filePath,
    relativePath: segments.join('/'),
  };
}

async function listMockFiles() {
  const files = [];

  async function walk(directory) {
    let entries = [];

    try {
      entries = await fs.readdir(directory, { withFileTypes: true });
    } catch (error) {
      if (error.code === 'ENOENT') {
        return;
      }

      throw error;
    }

    for (const entry of entries) {
      const fullPath = path.join(directory, entry.name);

      if (entry.isDirectory()) {
        await walk(fullPath);
        continue;
      }

      if (!entry.isFile()) {
        continue;
      }

      const stat = await fs.stat(fullPath);
      const relativePath = path.relative(MOCK_DIR, fullPath).split(path.sep).join('/');

      files.push({
        path: relativePath,
        size: stat.size,
        updatedAt: stat.mtime.toISOString(),
      });
    }
  }

  await walk(MOCK_DIR);
  files.sort((a, b) => a.path.localeCompare(b.path));
  return files;
}

async function readMockFile(relativePath) {
  const safePath = getSafeMockFilePath(relativePath);
  const content = await fs.readFile(safePath.filePath, 'utf8');

  return {
    path: safePath.relativePath,
    content,
  };
}

async function writeMockFile(relativePath, content) {
  const safePath = getSafeMockFilePath(relativePath);
  await fs.mkdir(path.dirname(safePath.filePath), { recursive: true });
  await fs.writeFile(safePath.filePath, content === undefined || content === null ? '' : String(content), 'utf8');

  return readMockFile(safePath.relativePath);
}

async function assertFileDoesNotExist(relativePath) {
  const safePath = getSafeMockFilePath(relativePath);

  try {
    await fs.access(safePath.filePath);
  } catch (error) {
    if (error.code === 'ENOENT') {
      return;
    }

    throw error;
  }

  const error = new Error(`Mock file already exists: ${safePath.relativePath}`);
  error.code = 'EEXIST';
  throw error;
}

function getDefaultContent(type) {
  if (type === 'dynamic') {
    return [
      'function onRequest(request_body, headers, method, context) {',
      "  context.header.set('Content-Type', 'application/json; charset=utf-8');",
      '  return {',
      '    ok: true,',
      '    method,',
      '    query: context.query.all(),',
      '    body: request_body,',
      '  };',
      '}',
      '',
    ].join('\n');
  }

  return '';
}

async function createMockFile({ mockPath, method, type, content }) {
  const relativePath = getCreateRelativePath(mockPath, method, type);
  await assertFileDoesNotExist(relativePath);
  return writeMockFile(relativePath, content === undefined ? getDefaultContent(type) : content);
}

module.exports = {
  createMockFile,
  listMockFiles,
  readMockFile,
  writeMockFile,
};
