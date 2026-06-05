function onRequest(request_body, headers, method, context) {
  context.header.set('X-Dynamic-Mock', 'test.get.js');

  return {
    method,
    path: context.path,
    query_case: context.query.get('case'),
    form_from: context.form.get('from'),
    json_from: context.json.get('from'),
    json_nested_value: context.json.get('nested.value'),
    request_body,
    has_user_agent: Boolean(headers['user-agent']),
  };
}
