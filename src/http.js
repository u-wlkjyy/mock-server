function setCorsHeaders(res, req) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS,HEAD');
  res.setHeader('Access-Control-Allow-Headers', req.headers['access-control-request-headers'] || '*');
}

function sendJson(req, res, statusCode, payload) {
  const responseBody = JSON.stringify(payload, null, 2);
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method === 'HEAD') {
    res.end();
    return responseBody;
  }

  res.end(responseBody);
  return responseBody;
}

module.exports = {
  sendJson,
  setCorsHeaders,
};
