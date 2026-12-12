import {
  handleDirectTool,
  readServerlessJsonBody,
  sendServerlessJson,
  type ServerlessRequest,
  type ServerlessResponse,
} from '../../src/server/handlers.ts';

export default async function handler(
  req: ServerlessRequest,
  res: ServerlessResponse,
) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    sendServerlessJson(res, 405, { error: 'Method not allowed. Use POST.' });
    return;
  }

  const queryParam = req.query?.toolName;
  let toolName = Array.isArray(queryParam) ? queryParam[0] : queryParam;

  if (!toolName && req.url) {
    try {
      const parsedUrl = new URL(req.url, 'http://localhost');
      toolName = parsedUrl.pathname.split('/').filter(Boolean).pop() ?? '';
    } catch {
      toolName = '';
    }
  }

  const parsedBody = await readServerlessJsonBody(req);
  if (!parsedBody.ok) {
    sendServerlessJson(res, parsedBody.status, { error: parsedBody.error });
    return;
  }

  const result = await handleDirectTool(toolName ?? '', parsedBody.data);
  sendServerlessJson(res, result.status, result.body);
}
