// @ts-check
/** @typedef {'GET' | 'POST' | 'PUT'} Method */
/** @typedef {{ok?: boolean, waiting?: boolean, error?: string}} Reply */

/**
 * Keep the session token on the local API and never attach a body to GET.
 * @param {string} path
 * @param {unknown} [data]
 * @param {Method} [method]
 * @returns {Promise<Reply>}
 */
export async function send(path, data, method = data === undefined ? 'GET' : 'POST') {
  if (!path.startsWith('/api/')) throw Error('请求路径无效');
  const headers = new Headers({'X-Api-Token': token});
  /** @type {RequestInit} */
  const options = {method, headers, cache: 'no-store'};
  if (method === 'PUT') {
    if (!(data instanceof Blob || data instanceof ArrayBuffer || ArrayBuffer.isView(data)))
      throw Error('请选择要上传的文件');
    headers.set('Content-Type', 'application/octet-stream');
    options.body = ArrayBuffer.isView(data)
      ? new Uint8Array(new Uint8Array(data.buffer, data.byteOffset, data.byteLength))
      : data;
  } else if (method === 'POST' && data !== undefined) {
    headers.set('Content-Type', 'application/json');
    options.body = JSON.stringify(data);
  }
  let response;
  try {
    response = await fetch('.' + path, options);
  } catch {
    throw Error('无法连接 PathPony，请检查本机启动窗口是否仍然打开。');
  }
  /** @type {Reply} */
  const value = await response.json().catch(() => ({}));
  if (!response.ok || (!value.ok && !value.waiting)) {
    const forbidden = response.status === 403;
    if (forbidden && window.workspaceReady && path !== '/api/work/init') void verifySession();
    const message = value.error || (forbidden ? '登录已失效，请重新进入 PathPony。' : '本次请求失败，请稍后再试。');
    throw Object.assign(Error(message), {status: response.status});
  }
  return value;
}
