(function () {
  const state = {
    records: [],
    selectedId: null,
    socket: null,
    reconnectTimer: null,
  };

  const recordsBody = document.getElementById('recordsBody');
  const recordCount = document.getElementById('recordCount');
  const lastUpdated = document.getElementById('lastUpdated');
  const connectionStatus = document.getElementById('connectionStatus');
  const clearButton = document.getElementById('clearButton');
  const closeDetailButton = document.getElementById('closeDetailButton');
  const detailMethod = document.getElementById('detailMethod');
  const detailTitle = document.getElementById('detailTitle');
  const detailEmpty = document.getElementById('detailEmpty');
  const detailContent = document.getElementById('detailContent');
  const detailStatus = document.getElementById('detailStatus');
  const detailMode = document.getElementById('detailMode');
  const detailMock = document.getElementById('detailMock');
  const detailBodySize = document.getElementById('detailBodySize');
  const headersText = document.getElementById('headersText');
  const queryText = document.getElementById('queryText');
  const bodyText = document.getElementById('bodyText');
  const bodyJsonText = document.getElementById('bodyJsonText');
  const responseHeadersText = document.getElementById('responseHeadersText');
  const responseHeaderFilesText = document.getElementById('responseHeaderFilesText');
  const responseBodyText = document.getElementById('responseBodyText');

  function getRequestUrl(record) {
    return record.fullPath || record.path || '/';
  }

  function getMode(record) {
    if (record.response && record.response.mode) {
      return record.response.mode;
    }

    if (record.mockFile && record.mockFile.matchType) {
      return record.mockFile.matchType;
    }

    return 'echo';
  }

  function getMethodClass(method) {
    const normalized = String(method || 'other').toLowerCase();
    const known = ['get', 'post', 'put', 'patch', 'delete', 'options', 'head'];
    return known.includes(normalized) ? `method-${normalized}` : 'method-other';
  }

  function formatTime(timestamp) {
    if (!timestamp) {
      return '--';
    }

    return new Date(timestamp).toLocaleTimeString('zh-CN', {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  }

  function formatBodySize(size) {
    const bytes = Number(size || 0);

    if (bytes < 1024) {
      return `${bytes} B`;
    }

    if (bytes < 1024 * 1024) {
      return `${(bytes / 1024).toFixed(1)} KB`;
    }

    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  }

  function stringify(value) {
    if (value === null || value === undefined || value === '') {
      return '';
    }

    if (typeof value === 'string') {
      return value;
    }

    return JSON.stringify(value, null, 2);
  }

  function setConnection(stateName, label) {
    connectionStatus.dataset.state = stateName;
    connectionStatus.textContent = label;
  }

  function createCell(className, text) {
    const cell = document.createElement('td');
    cell.className = className || '';
    cell.textContent = text;
    return cell;
  }

  function renderRecords() {
    recordsBody.replaceChildren();
    recordCount.textContent = String(state.records.length);

    if (!state.records.length) {
      const row = document.createElement('tr');
      const cell = createCell('empty-cell', '暂无请求记录');
      cell.colSpan = 7;
      row.appendChild(cell);
      recordsBody.appendChild(row);
      lastUpdated.textContent = '--';
      renderDetail();
      return;
    }

    for (const record of state.records) {
      const row = document.createElement('tr');
      row.dataset.requestId = record.requestId;

      if (record.requestId === state.selectedId) {
        row.classList.add('is-selected');
      }

      row.appendChild(createCell('', formatTime(record.timestamp)));

      const methodCell = document.createElement('td');
      const methodBadge = document.createElement('span');
      methodBadge.className = `method-badge ${getMethodClass(record.method)}`;
      methodBadge.textContent = record.method || '--';
      methodCell.appendChild(methodBadge);
      row.appendChild(methodCell);

      const urlCell = createCell('cell-ellipsis', getRequestUrl(record));
      urlCell.title = getRequestUrl(record);
      row.appendChild(urlCell);

      const modeCell = document.createElement('td');
      const modePill = document.createElement('span');
      modePill.className = 'mode-pill cell-ellipsis';
      modePill.textContent = getMode(record);
      modePill.title = getMode(record);
      modeCell.appendChild(modePill);
      row.appendChild(modeCell);

      const mockPath = record.mockFile && record.mockFile.path ? record.mockFile.path : '-';
      const mockCell = createCell('cell-ellipsis', mockPath);
      mockCell.title = mockPath;
      row.appendChild(mockCell);

      row.appendChild(createCell('', formatBodySize(record.bodySize)));

      const actionCell = document.createElement('td');
      const viewButton = document.createElement('button');
      viewButton.className = 'row-button';
      viewButton.type = 'button';
      viewButton.textContent = '查看';
      viewButton.addEventListener('click', () => {
        state.selectedId = record.requestId;
        renderRecords();
        renderDetail();
      });
      actionCell.appendChild(viewButton);
      row.appendChild(actionCell);

      recordsBody.appendChild(row);
    }

    lastUpdated.textContent = `更新 ${formatTime(state.records[0].timestamp)}`;
    renderDetail();
  }

  function renderDetail() {
    const record = state.records.find((item) => item.requestId === state.selectedId);

    if (!record) {
      detailMethod.className = 'method-badge method-empty';
      detailMethod.textContent = '--';
      detailTitle.textContent = '未选择请求';
      detailEmpty.hidden = false;
      detailContent.hidden = true;
      return;
    }

    const mode = getMode(record);
    const mockPath = record.mockFile && record.mockFile.path ? record.mockFile.path : '-';

    detailMethod.className = `method-badge ${getMethodClass(record.method)}`;
    detailMethod.textContent = record.method || '--';
    detailTitle.textContent = getRequestUrl(record);
    detailTitle.title = getRequestUrl(record);
    detailEmpty.hidden = true;
    detailContent.hidden = false;
    detailStatus.textContent = record.response && record.response.statusCode ? String(record.response.statusCode) : '--';
    detailMode.textContent = mode;
    detailMode.title = mode;
    detailMock.textContent = mockPath;
    detailMock.title = mockPath;
    detailBodySize.textContent = formatBodySize(record.bodySize);
    headersText.textContent = stringify(record.headers) || '{}';
    queryText.textContent = stringify(record.query) || '{}';
    bodyText.textContent = stringify(record.body) || '';
    bodyJsonText.textContent = stringify(record.bodyJson) || '';
    responseHeadersText.textContent = stringify(record.response && record.response.headers) || '{}';
    responseHeaderFilesText.textContent = stringify(record.response && record.response.headerFiles) || '[]';
    responseBodyText.textContent = stringify(record.response && record.response.body) || '';
  }

  function addRecord(record) {
    state.records = [record].concat(state.records.filter((item) => item.requestId !== record.requestId));

    if (state.records.length > 500) {
      state.records.length = 500;
    }

    renderRecords();
  }

  async function loadRecords() {
    const response = await fetch('/mockserver/records', { cache: 'no-store' });
    const data = await response.json();
    state.records = Array.isArray(data.records) ? data.records : [];
    renderRecords();
  }

  function connectWebSocket() {
    clearTimeout(state.reconnectTimer);
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = new WebSocket(`${protocol}//${window.location.host}/mockserver/ws`);
    state.socket = socket;
    setConnection('connecting', '连接中');

    socket.addEventListener('open', () => {
      setConnection('open', '已连接');
    });

    socket.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);

      if (message.type === 'init') {
        state.records = Array.isArray(message.records) ? message.records : [];
        renderRecords();
      }

      if (message.type === 'request' && message.record) {
        addRecord(message.record);
      }

      if (message.type === 'clear') {
        state.records = [];
        state.selectedId = null;
        renderRecords();
      }
    });

    socket.addEventListener('close', () => {
      setConnection('closed', '重连中');
      state.reconnectTimer = setTimeout(connectWebSocket, 1200);
    });

    socket.addEventListener('error', () => {
      socket.close();
    });
  }

  clearButton.addEventListener('click', async () => {
    clearButton.disabled = true;

    try {
      await fetch('/mockserver/clear', { method: 'POST' });
    } finally {
      clearButton.disabled = false;
    }
  });

  closeDetailButton.addEventListener('click', () => {
    state.selectedId = null;
    renderRecords();
    renderDetail();
  });

  loadRecords().catch(() => {
    renderRecords();
  });
  connectWebSocket();
})();
