# QueryLoop — Research Tool-Loop API

Multi-tool agentic research REST API and developer workbench integrating DuckDuckGo Search, Wikipedia, ArXiv, and PubMed with flat `chat_history` + `internal_history` state tracking.

## Deploying to Vercel via GitHub

1. **Create a private GitHub repository** and push this project:
   ```bash
   git init
   git add .
   git commit -m "Initial commit: QueryLoop API"
   git branch -M main
   git remote add origin https://github.com/<your-username>/<your-private-repo>.git
   git push -u origin main
   ```
   `.env*` files are excluded by `.gitignore`; only `.env.example` is tracked.

2. **Import into Vercel**:
   - In the Vercel Dashboard, click **Add New → Project** and select your private GitHub repository.
   - Vercel automatically detects `vercel.json` (Vite frontend built to `dist/` + Serverless Functions under `api/`).

3. **Set Environment Variables in Vercel**:
   - Under **Settings → Environment Variables**, add:
     - `GEMINI_API_KEY` — your Gemini API key (server-side only; never prefixed with `VITE_`).

4. **Deploy**:
   - Click **Deploy**. Every subsequent push to `main` automatically deploys to Vercel.

## API Endpoints

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` | `/api/tool-loop` | Runs the multi-tool research loop and returns `{ terminated, response, internal_history, chat_history, trace }`. |
| `POST` | `/api/tools/:toolName` | Executes a single tool (`duckduckgo_search`, `wikipedia_query`, `arxiv_query`, `pubmed_query`). |
| `GET` | `/api/tools` | Lists all registered tools and endpoint specs. |
| `GET` | `/api/health` | Returns API availability status. |

## Local Development

```bash
npm install
cp .env.example .env
# Add GEMINI_API_KEY to .env
npm run dev
```

Open `http://localhost:3000`.
