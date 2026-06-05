(function () {
  const TEMPLATE_GROUPS = {
    static: [
      {
        value: 'json',
        label: 'JSON',
        content: '{\n  "ok": true\n}\n',
      },
      {
        value: 'text',
        label: '纯文本',
        content: 'ok\n',
      },
      {
        value: 'file',
        label: '文件下载',
        content: 'file://files/sample.txt@download.txt',
      },
      {
        value: 'image',
        label: '图片直出',
        content: 'image://images/sample.png',
      },
      {
        value: 'redirect',
        label: '跳转',
        content: 'direct://301@/target/path',
      },
      {
        value: 'forward',
        label: '转发',
        content: 'forward://https://example.com/api',
      },
    ],
    dynamic: [
      {
        value: 'json',
        label: 'JSON 脚本',
        content: [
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
        ].join('\n'),
      },
      {
        value: 'text',
        label: '文本脚本',
        content: [
          'function onRequest(request_body, headers, method, context) {',
          "  context.header.set('X-Mock-Source', 'dynamic');",
          "  return 'ok';",
          '}',
          '',
        ].join('\n'),
      },
      {
        value: 'forward',
        label: '转发脚本',
        content: [
          'async function onRequest(request_body, headers, method, context) {',
          "  const response = await context.forward('https://example.com/api');",
          "  context.header.set('X-Upstream-Status', String(response.statusCode));",
          '  return response.json();',
          '}',
          '',
        ].join('\n'),
      },
      {
        value: 'file',
        label: '文件脚本',
        content: [
          'function onRequest(request_body, headers, method, context) {',
          "  return 'file://files/sample.txt@download.txt';",
          '}',
          '',
        ].join('\n'),
      },
    ],
  };

  const METHOD_SUFFIXES = ['get', 'post', 'put', 'patch', 'delete', 'options', 'head'];

  const state = {
    activeView: 'records',
    isEditorDirty: false,
    mockFiles: [],
    records: [],
    searchText: '',
    selectedId: null,
    selectedMockAccessPath: null,
    selectedMockOpenPath: null,
    selectedMockOriginContent: '',
    selectedMockPath: null,
    socket: null,
    reconnectTimer: null,
  };

  const recordsViewButton = document.getElementById('recordsViewButton');
  const editorViewButton = document.getElementById('editorViewButton');
  const recordsView = document.getElementById('recordsView');
  const editorView = document.getElementById('editorView');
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
  const refreshMockFilesButton = document.getElementById('refreshMockFilesButton');
  const mockFileCount = document.getElementById('mockFileCount');
  const mockFilesList = document.getElementById('mockFilesList');
  const mockSearchInput = document.getElementById('mockSearchInput');
  const focusCreateButton = document.getElementById('focusCreateButton');
  const createPreview = document.getElementById('createPreview');
  const createPathInput = document.getElementById('createPathInput');
  const createMethodSelect = document.getElementById('createMethodSelect');
  const createTypeSelect = document.getElementById('createTypeSelect');
  const createTemplateSelect = document.getElementById('createTemplateSelect');
  const createMockButton = document.getElementById('createMockButton');
  const selectedMockType = document.getElementById('selectedMockType');
  const selectedMockPath = document.getElementById('selectedMockPath');
  const selectedAccessPath = document.getElementById('selectedAccessPath');
  const editorStatus = document.getElementById('editorStatus');
  const copyMockUrlButton = document.getElementById('copyMockUrlButton');
  const openMockUrlButton = document.getElementById('openMockUrlButton');
  const saveMockButton = document.getElementById('saveMockButton');
  const mockEditor = document.getElementById('mockEditor');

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

  function setActiveView(viewName) {
    state.activeView = viewName;
    const isRecordsView = viewName === 'records';

    recordsView.hidden = !isRecordsView;
    editorView.hidden = isRecordsView;
    recordsViewButton.classList.toggle('is-active', isRecordsView);
    editorViewButton.classList.toggle('is-active', !isRecordsView);
    clearButton.hidden = !isRecordsView;

    if (!isRecordsView) {
      loadMockFiles().catch((error) => {
        setEditorStatus(error.message, 'error');
      });
    }
  }

  function setEditorStatus(message, stateName) {
    editorStatus.textContent = message;
    editorStatus.dataset.state = stateName || 'idle';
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

  function getFileInfo(filePath) {
    const lowerPath = String(filePath || '').toLowerCase();
    const info = {
      accessPath: '',
      method: 'ANY',
      openPath: '',
      type: '静态',
      typeClass: 'file-badge-static',
    };

    let basePath = String(filePath || '');

    if (lowerPath.endsWith('.header.txt')) {
      basePath = basePath.slice(0, -'.header.txt'.length);
      info.type = 'Header';
      info.typeClass = 'file-badge-header';
    } else if (lowerPath.endsWith('.js')) {
      basePath = basePath.slice(0, -'.js'.length);
      info.type = '动态';
      info.typeClass = 'file-badge-dynamic';
    } else if (lowerPath.endsWith('.txt')) {
      basePath = basePath.slice(0, -'.txt'.length);
    }

    const segments = basePath.split('/').filter(Boolean);
    const lastSegment = segments[segments.length - 1] || '';
    const dotParts = lastSegment.split('.');
    const maybeMethod = dotParts.length > 1 ? dotParts[dotParts.length - 1].toLowerCase() : '';

    const hasMethodSuffix = METHOD_SUFFIXES.includes(maybeMethod);

    if (hasMethodSuffix) {
      info.method = maybeMethod.toUpperCase();
      dotParts.pop();
      segments[segments.length - 1] = dotParts.join('.');
    }

    const displaySegments = [...segments];

    if (segments[segments.length - 1] === 'index') {
      segments.pop();
    }

    info.accessPath = `/${segments.join('/')}`;
    info.openPath = `/${displaySegments.join('/')}`;

    if (info.accessPath === '/') {
      info.accessPath = '/';
    }

    if (info.openPath === '/') {
      info.openPath = '/';
    }

    if (hasMethodSuffix && info.method !== 'GET') {
      const methodLiteralSegments = [...displaySegments];
      const lastIndex = methodLiteralSegments.length - 1;

      if (lastIndex >= 0) {
        methodLiteralSegments[lastIndex] = `${methodLiteralSegments[lastIndex]}.${maybeMethod}`;
        info.openPath = `/${methodLiteralSegments.join('/')}`;
      }
    }

    return info;
  }

  function getCreateRelativePath() {
    const rawPath = createPathInput.value.trim();

    if (!rawPath) {
      return '';
    }

    const segments = rawPath.split('?')[0].replace(/^\/+/, '').split('/').filter(Boolean);

    if (!segments.length) {
      return '';
    }

    const type = createTypeSelect.value;
    const method = createMethodSelect.value.toLowerCase();
    const extension = type === 'dynamic' ? '.js' : '.txt';
    const useIndex = rawPath.endsWith('/') || segments[segments.length - 1].toLowerCase() === 'index';
    const baseSegments = useIndex
      ? rawPath.endsWith('/')
        ? segments.concat('index')
        : segments.slice(0, -1).concat('index')
      : segments;
    const fileName = baseSegments[baseSegments.length - 1];
    const directorySegments = baseSegments.slice(0, -1);
    const methodSuffix = method === 'any' ? '' : `.${method}`;

    return directorySegments.concat(`${fileName}${methodSuffix}${extension}`).join('/');
  }

  function updateCreatePreview() {
    const relativePath = getCreateRelativePath();
    createPreview.textContent = relativePath ? `将创建 mock/${relativePath}` : '输入路径后预览文件名';
  }

  function updateTemplateOptions() {
    const templates = TEMPLATE_GROUPS[createTypeSelect.value] || TEMPLATE_GROUPS.static;
    createTemplateSelect.replaceChildren();

    for (const template of templates) {
      const option = document.createElement('option');
      option.value = template.value;
      option.textContent = template.label;
      createTemplateSelect.appendChild(option);
    }
  }

  function getSelectedTemplateContent() {
    const templates = TEMPLATE_GROUPS[createTypeSelect.value] || TEMPLATE_GROUPS.static;
    const selected = templates.find((item) => item.value === createTemplateSelect.value) || templates[0];
    return selected ? selected.content : '';
  }

  function getFilteredMockFiles() {
    const searchText = state.searchText.trim().toLowerCase();

    if (!searchText) {
      return state.mockFiles;
    }

    return state.mockFiles.filter((file) => {
      const info = getFileInfo(file.path);
      return [file.path, info.accessPath, info.method, info.type].join(' ').toLowerCase().includes(searchText);
    });
  }

  function renderMockFiles() {
    const files = getFilteredMockFiles();
    mockFilesList.replaceChildren();
    mockFileCount.textContent = state.searchText
      ? `${files.length} / ${state.mockFiles.length} 个`
      : `${state.mockFiles.length} 个`;

    if (!files.length) {
      const empty = document.createElement('div');
      empty.className = 'mock-files-empty';
      empty.textContent = state.searchText ? '没有匹配的 mock 文件' : '暂无 mock 文件';
      mockFilesList.appendChild(empty);
      return;
    }

    for (const file of files) {
      const info = getFileInfo(file.path);
      const button = document.createElement('button');
      button.className = 'mock-file-item';
      button.type = 'button';
      button.title = `${file.path}\n${info.accessPath}`;

      if (file.path === state.selectedMockPath) {
        button.classList.add('is-selected');
      }

      const topLine = document.createElement('div');
      topLine.className = 'mock-file-line';

      const name = document.createElement('span');
      name.className = 'mock-file-name';
      name.textContent = file.path;

      const size = document.createElement('span');
      size.className = 'mock-file-meta';
      size.textContent = formatBodySize(file.size);

      const bottomLine = document.createElement('div');
      bottomLine.className = 'mock-file-line';

      const access = document.createElement('span');
      access.className = 'mock-file-subtitle';
      access.textContent = `${info.method} ${info.accessPath}`;

      const type = document.createElement('span');
      type.className = `file-badge ${info.typeClass}`;
      type.textContent = info.type;

      topLine.appendChild(name);
      topLine.appendChild(size);
      bottomLine.appendChild(access);
      bottomLine.appendChild(type);
      button.appendChild(topLine);
      button.appendChild(bottomLine);
      button.addEventListener('click', () => {
        openMockFile(file.path).catch((error) => {
          setEditorStatus(error.message, 'error');
        });
      });
      mockFilesList.appendChild(button);
    }
  }

  async function requestJson(url, options) {
    const response = await fetch(url, {
      cache: 'no-store',
      ...options,
      headers: {
        'content-type': 'application/json',
        ...(options && options.headers ? options.headers : {}),
      },
    });
    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || `HTTP ${response.status}`);
    }

    return data;
  }

  async function loadMockFiles() {
    const data = await requestJson('/mockserver/mock-files');
    state.mockFiles = Array.isArray(data.files) ? data.files : [];
    renderMockFiles();
  }

  function setEditorDirty(isDirty) {
    state.isEditorDirty = isDirty;

    if (!state.selectedMockPath) {
      saveMockButton.disabled = true;
      saveMockButton.textContent = '保存';
      return;
    }

    saveMockButton.disabled = false;
    saveMockButton.textContent = isDirty ? '保存*' : '保存';

    if (isDirty) {
      setEditorStatus('未保存', 'dirty');
    }
  }

  function updateSelectedFileUi(filePath) {
    const info = filePath ? getFileInfo(filePath) : null;
    state.selectedMockAccessPath = info ? info.accessPath : null;
    state.selectedMockOpenPath = info ? info.openPath : null;

    selectedMockPath.textContent = filePath || '未选择文件';
    selectedMockPath.title = filePath || '';
    selectedAccessPath.textContent = info ? `${info.method} ${info.accessPath}` : '--';
    selectedAccessPath.title = info ? info.accessPath : '';
    selectedMockType.textContent = info ? info.type : '--';
    selectedMockType.className = `file-badge ${info ? info.typeClass : 'file-badge-muted'}`;
    copyMockUrlButton.disabled = !info;
    openMockUrlButton.disabled = !info;
  }

  async function openMockFile(filePath) {
    const data = await requestJson(`/mockserver/mock-file?path=${encodeURIComponent(filePath)}`);
    state.selectedMockPath = data.path;
    state.selectedMockOriginContent = data.content || '';
    mockEditor.value = state.selectedMockOriginContent;
    mockEditor.disabled = false;
    saveMockButton.disabled = false;
    updateSelectedFileUi(data.path);
    setEditorDirty(false);
    setEditorStatus('已加载', 'success');
    renderMockFiles();
  }

  async function createMockFile() {
    const mockPath = createPathInput.value.trim();

    if (!mockPath) {
      setEditorStatus('请输入访问路径', 'error');
      createPathInput.focus();
      return;
    }

    createMockButton.disabled = true;

    try {
      const data = await requestJson('/mockserver/mock-file/create', {
        method: 'POST',
        body: JSON.stringify({
          content: getSelectedTemplateContent(),
          mockPath,
          method: createMethodSelect.value,
          type: createTypeSelect.value,
        }),
      });

      await loadMockFiles();
      await openMockFile(data.path);
      setEditorStatus('已创建并打开', 'success');
    } finally {
      createMockButton.disabled = false;
    }
  }

  async function saveMockFile() {
    if (!state.selectedMockPath) {
      return;
    }

    saveMockButton.disabled = true;

    try {
      const data = await requestJson('/mockserver/mock-file', {
        method: 'POST',
        body: JSON.stringify({
          path: state.selectedMockPath,
          content: mockEditor.value,
        }),
      });

      await loadMockFiles();
      state.selectedMockPath = data.path;
      state.selectedMockOriginContent = data.content || '';
      updateSelectedFileUi(data.path);
      setEditorDirty(false);
      setEditorStatus('已保存', 'success');
      renderMockFiles();
    } catch (error) {
      saveMockButton.disabled = false;
      throw error;
    }
  }

  async function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return;
    }

    const tempInput = document.createElement('textarea');
    tempInput.value = text;
    tempInput.style.position = 'fixed';
    tempInput.style.left = '-9999px';
    document.body.appendChild(tempInput);
    tempInput.select();
    document.execCommand('copy');
    tempInput.remove();
  }

  function getSelectedAccessUrl() {
    if (!state.selectedMockAccessPath) {
      return '';
    }

    return `${window.location.origin}${state.selectedMockAccessPath}`;
  }

  function getSelectedOpenUrl() {
    if (!state.selectedMockOpenPath && !state.selectedMockAccessPath) {
      return '';
    }

    return `${window.location.origin}${state.selectedMockOpenPath || state.selectedMockAccessPath}`;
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

  recordsViewButton.addEventListener('click', () => {
    setActiveView('records');
  });

  editorViewButton.addEventListener('click', () => {
    setActiveView('editor');
  });

  refreshMockFilesButton.addEventListener('click', () => {
    loadMockFiles()
      .then(() => setEditorStatus('已刷新', 'success'))
      .catch((error) => setEditorStatus(error.message, 'error'));
  });

  mockSearchInput.addEventListener('input', () => {
    state.searchText = mockSearchInput.value;
    renderMockFiles();
  });

  focusCreateButton.addEventListener('click', () => {
    createPathInput.focus();
    createPathInput.select();
  });

  createPathInput.addEventListener('input', updateCreatePreview);
  createMethodSelect.addEventListener('change', updateCreatePreview);
  createTypeSelect.addEventListener('change', () => {
    updateTemplateOptions();
    updateCreatePreview();
  });

  createMockButton.addEventListener('click', () => {
    createMockFile().catch((error) => {
      setEditorStatus(error.message, 'error');
      createMockButton.disabled = false;
    });
  });

  mockEditor.addEventListener('input', () => {
    setEditorDirty(mockEditor.value !== state.selectedMockOriginContent);
  });

  saveMockButton.addEventListener('click', () => {
    saveMockFile().catch((error) => {
      setEditorStatus(error.message, 'error');
    });
  });

  copyMockUrlButton.addEventListener('click', () => {
    const url = getSelectedAccessUrl();

    if (!url) {
      return;
    }

    copyText(url)
      .then(() => setEditorStatus('URL 已复制', 'success'))
      .catch((error) => setEditorStatus(error.message, 'error'));
  });

  openMockUrlButton.addEventListener('click', () => {
    const url = getSelectedOpenUrl();

    if (url) {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  });

  updateTemplateOptions();
  updateCreatePreview();
  updateSelectedFileUi(null);
  loadRecords().catch(() => {
    renderRecords();
  });
  connectWebSocket();
})();
