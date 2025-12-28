# Getting Started with Ghost Browser Service

## Prerequisites

- Node.js 18+
- Chrome browser (Puppeteer will use it)

## Step 1: Install Dependencies

```bash
cd "Ghost GC/browser-service"
npm install
```

## Step 2: Start the Server

```bash
npm start
```

You should see:
```
╔═══════════════════════════════════════════════════════════╗
║           Ghost Browser Service - Running                  ║
╠═══════════════════════════════════════════════════════════╣
║  Server:  http://localhost:4000                           ║
...
```

## Step 3: Initialize Platforms

In a new terminal, run:

```bash
curl -X POST http://localhost:4000/initialize -H "Content-Type: application/json" -d "{\"platforms\": [\"copilot\", \"grok\"]}"
```

Or on Windows PowerShell:
```powershell
Invoke-RestMethod -Uri "http://localhost:4000/initialize" -Method Post -ContentType "application/json" -Body '{"platforms": ["copilot", "grok"]}'
```

Browser windows will open for each platform.

## Step 4: Log In

Log into each AI service in the browser windows:
- **Copilot**: Sign in with Microsoft account
- **Grok**: Sign in with X account
- **Gemini**: Sign in with Google account

## Step 5: Test It!

```bash
curl -X POST http://localhost:4000/send -H "Content-Type: application/json" -d "{\"platform\": \"copilot\", \"message\": \"Hello! What's 2+2?\"}"
```

You should get a JSON response with the AI's reply.

## Using with n8n

1. Keep the browser service running
2. In n8n, use HTTP Request nodes:
   - URL: `http://localhost:4000/send`
   - Method: POST
   - Body: `{"platform": "copilot", "message": "..."}`

3. Parse the response to get routing info:
   - `{{ $json.parsed.action }}` - PASS, REDIRECT, END, or RESPOND
   - `{{ $json.parsed.target }}` - Who to pass to

## Running a Conversation

See `example-client.js` for a full multi-AI conversation:

```bash
node example-client.js
```

## Tips

- **Stay logged in**: Browser data is saved in `./browser-data`
- **Debug issues**: Watch the terminal for logs
- **Reload if stuck**: `POST /reload` with platform name
- **Check status**: `GET /status` to see all platforms
