import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  handleDirectTool,
  handleHealth,
  handleListTools,
  handleToolLoop,
} from './src/server/handlers.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    const result = handleHealth();
    res.status(result.status).json(result.body);
  });

  app.get('/api/tools', (_req: Request, res: Response) => {
    const result = handleListTools();
    res.status(result.status).json(result.body);
  });

  app.post('/api/tools/:toolName', async (req: Request, res: Response) => {
    const toolName = Array.isArray(req.params.toolName)
      ? req.params.toolName[0]
      : req.params.toolName;
    const result = await handleDirectTool(toolName ?? '', req.body);
    res.status(result.status).json(result.body);
  });

  app.post('/api/tool-loop', async (req: Request, res: Response) => {
    const result = await handleToolLoop(req.body);
    res.status(result.status).json(result.body);
  });

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`QueryLoop API server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start QueryLoop server:', err);
  process.exit(1);
});
