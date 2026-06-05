const path = require('path');

const ROOT_DIR = path.join(__dirname, '..');

module.exports = {
  ROOT_DIR,
  PORT: Number(process.env.PORT || 3600),
  MOCK_DIR: path.join(ROOT_DIR, 'mock'),
  WEBUI_DIR: path.join(__dirname, 'webui'),
  TEXT_EXTENSION: '.txt',
  SCRIPT_EXTENSION: '.js',
  SCRIPT_TIMEOUT_MS: 5000,
  MAX_RECORDS: 500,
  WS_GUID: '258EAFA5-E914-47DA-95CA-C5AB0DC85B11',
};
