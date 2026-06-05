function getRequestBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;

    req.on('data', (chunk) => {
      chunks.push(chunk);
      size += chunk.length;
    });

    req.on('end', () => {
      const buffer = Buffer.concat(chunks);
      resolve({
        buffer,
        text: buffer.toString('utf8'),
        size,
      });
    });

    req.on('error', reject);
  });
}

function parseBody(text, headers) {
  const contentType = String(headers['content-type'] || '').toLowerCase();

  if (contentType.includes('application/json')) {
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  }

  return null;
}

module.exports = {
  getRequestBody,
  parseBody,
};
