import {
  handleHealth,
  sendServerlessJson,
  type ServerlessRequest,
  type ServerlessResponse,
} from '../src/server/handlers.ts';

export default function handler(req: ServerlessRequest, res: ServerlessResponse) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    sendServerlessJson(res, 405, { error: 'Method not allowed. Use GET.' });
    return;
  }

  const result = handleHealth();
  sendServerlessJson(res, result.status, result.body);
}
