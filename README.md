# Mock Server

一个零依赖 Node.js mock server，默认监听 `3600`，支持任意路径、任意请求方法、CORS、请求记录 Web UI、WebSocket 实时刷新、文件 mock、动态脚本 mock、响应 header 模拟、文件下载和图片直出。

## 启动

```bash
npm start
```

服务地址：

```text
http://localhost:3600
```

Web UI：

```text
http://localhost:3600/mockserver
```

## 目录结构

```text
mock/                 mock 数据目录
src/                  服务端源码
src/webui/            Web UI 静态资源
server.js             兼容入口
package.json          npm start 入口
```

## 文件 mock 规则

所有 mock 文件都从 `mock` 目录开始查找。

```text
mock/DataCenter/index.txt
```

可访问：

```text
/DataCenter
/DataCenter/index
```

```text
mock/DataCenter/saveFlowData.txt
```

可访问：

```text
/DataCenter/saveFlowData
```

也支持目录形式：

```text
mock/DataCenter/saveFlowData/index.txt
```

可访问：

```text
/DataCenter/saveFlowData
/DataCenter/saveFlowData/index
```

## Method 优先级

支持按请求方法指定 mock：

```text
mock/test.get.txt
mock/test.post.txt
mock/test.put.txt
mock/test.txt
```

优先级：

```text
method .js > method .txt > 普通 .js > 普通 .txt
```

例如：

```text
GET /test    -> mock/test.get.js 或 mock/test.get.txt
POST /test   -> mock/test.post.js 或 mock/test.post.txt
DELETE /test -> mock/test.js / mock/test.txt 兜底
GET /test.put -> mock/test.put.js 或 mock/test.put.txt
```

## 通配文件

单层通配：

```text
mock/xxx/mock_any.txt
```

匹配：

```text
/xxx/abc
```

多层通配：

```text
mock/xxx/mock_any_all.txt
```

匹配：

```text
/xxx/a/b/c
```

精确文件优先于通配文件。

## 响应 Header 模拟

Header sidecar 文件使用 `.header.txt`，每行一个 header：

```text
X-Mock-Source: saveFlowData
Cache-Control: no-store
```

通用 header：

```text
mock/index.header.txt
mock/test.header.txt
```

method header：

```text
mock/index.get.header.txt
mock/test.post.header.txt
```

method header 会覆盖同名通用 header。

## 动态脚本 mock

支持 `.js` mock 文件：

```js
function onRequest(request_body, headers, method, context) {
  context.header.set('X-Dynamic-Mock', 'yes');

  return {
    method,
    query: context.query.get('case'),
    form: context.form.get('name'),
    json: context.json.get('user.name'),
  };
}
```

也支持：

```js
module.exports = function onRequest(request_body, headers, method, context) {
  return 'ok';
};
```

返回值规则：

```text
return "text" -> text/plain
return []     -> application/json
return {}     -> application/json
return Buffer -> application/octet-stream
```

### context

```js
context.query.get('name')
context.query.getAll('name')
context.query.has('name')

context.form.get('name')       // application/x-www-form-urlencoded
context.json.get('user.name')  // JSON body, supports dot path

context.header.set('X-Test', '1')
context.header.get('X-Test')
context.header.delete('X-Test')

context.status.set(201)
context.status.get()
```

## 协议响应

以下协议既可以作为动态脚本的返回值，也可以直接写在 `.txt` mock 文件内容里。

### 文件下载

```text
file://files/sample.txt@rename.txt
```

```js
function onRequest() {
  return 'file://files/sample.txt@rename.txt';
}
```

含义：

```text
mock/files/sample.txt -> attachment 下载，下载名 rename.txt
```

### 图片直出

```text
image://images/sample.svg
```

```js
function onRequest() {
  return 'image://images/sample.svg';
}
```

含义：

```text
mock/images/sample.svg -> inline 图片响应
```

### 跳转

```text
direct://301@https://example.com
direct://301@/xxx/111
```

含义：

```text
返回 301，并设置 Location
```

### 请求转发

```text
forward://https://example.com/api
```

含义：

```text
把当前请求的 method/header/body 转发到目标地址，并把目标响应返回给客户端
```

脚本里也可以使用 `context.forward()`：

```js
async function onRequest(request_body, headers, method, context) {
  const response = await context.forward('https://example.com/api');
  const data = response.json();

  context.header.set('X-Upstream-Status', String(response.statusCode));
  return data;
}
```

如果要原样返回上游响应：

```js
function onRequest(request_body, headers, method, context) {
  return context.forward('https://example.com/api');
}
```

`context.forward()` 返回对象：

```js
response.statusCode
response.headers
response.header.get('content-type')
response.text()
response.json()
```

## Web UI

打开：

```text
http://localhost:3600/mockserver
```

功能：

- 请求记录列表
- WebSocket 实时刷新
- 查看 request headers / body / query
- 查看 response headers / body
- 查看命中的 mock 文件和 header sidecar
- 清空记录
- 在线查看和编辑 `mock/` 下的 mock 文件
- 在线新建静态 `.txt` 或动态 `.js` mock

在线新建 mock 时只需要输入访问路径、请求方式和类型：

```text
路径：/DataCenter/saveFlowData
请求方式：Any / GET / POST / PUT / PATCH / DELETE / OPTIONS / HEAD
类型：静态 / 动态
```

示例：

```text
/test + Any + 静态     -> mock/test.txt
/test + GET + 动态     -> mock/test.get.js
/api/user/ + Any + 静态 -> mock/api/user/index.txt
```

## 热更新

mock 文件不做缓存，每次请求都会重新读取磁盘：

- 修改 `.txt`：下一次请求生效
- 新增 mock 文件：下一次请求生效
- 修改 `.js`：下一次请求生效
- 修改 `.header.txt`：下一次请求生效

不需要重启服务。
