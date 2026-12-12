import {
  handleToolLoop,
  readServerlessJsonBody,
  sendServerlessJson,
  type ServerlessRequest,
  type ServerlessResponse,
} from '../src/server/handlers.ts';

export default async function handler(
  req: ServerlessRequest,
  res: ServerlessResponse,
) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    sendServerlessJson(res, 405, { error: 'Method not allowed. Use POST.' });
    return;
  }

  const parsedBody = await readServerlessJsonBody(req);
  if (!parsedBody.ok) {
    sendServerlessJson(res, parsedBody.status, { error: parsedBody.error });
    return;
  }

  const result = await handleToolLoop(parsedBody.data);
  sendServerlessJson(res, result.status, result.body);
}
