const http = require('http');
const { PORT } = require('./config');
const { setCorsHeaders } = require('./http');
const { createRecordStore } = require('./records');
const { createRequestHandler } = require('./requestHandler');
const { createWebSocketHub } = require('./websocketHub');
const { createWebUiHandler } = require('./webui');

const recordStore = createRecordStore();
const websocketHub = createWebSocketHub(() => recordStore.getRecords());
const handleMockserverRoute = createWebUiHandler(recordStore);
const handleRequest = createRequestHandler({
  handleMockserverRoute,
  recordStore,
});

recordStore.subscribe(websocketHub.broadcast);

const server = http.createServer((req, res) => {
  handleRequest(req, res).catch((error) => {
    console.error('Mock server error:', error);

    if (res.headersSent) {
      res.destroy();
      return;
    }

    setCorsHeaders(res, req);
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(
      JSON.stringify({
        ok: false,
        error: error.message,
      }, null, 2)
    );
  });
});

server.on('upgrade', websocketHub.handleUpgrade);

server.listen(PORT, () => {
  console.log(`Mock server listening on http://localhost:${PORT}`);
  console.log(`Mockserver UI available at http://localhost:${PORT}/mockserver`);
});

module.exports = {
  recordStore,
  server,
  websocketHub,
};
