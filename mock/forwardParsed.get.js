async function onRequest(request_body, headers, method, context) {
  const response = await context.forward('http://localhost:3600/DataCenter/saveFlowData');
  context.header.set('X-Forward-Status', String(response.statusCode));

  return {
    status: response.statusCode,
    content_type: response.header.get('content-type'),
    text: response.text(),
  };
}
