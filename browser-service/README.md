# Ghost Browser Service

HTTP API service for browser-based AI automation. Control Copilot, Grok, and Gemini programmatically.

## Quick Start

```bash
cd browser-service
npm install
npm start
```

Then initialize platforms:
```bash
curl -X POST http://localhost:4000/initialize \
  -H "Content-Type: application/json" \
  -d '{"platforms": ["copilot", "grok"]}'
```

Log into the browser windows that open, then send messages:
```bash
curl -X POST http://localhost:4000/send \
  -H "Content-Type: application/json" \
  -d '{"platform": "copilot", "message": "Hello!"}'
```

## API Reference

### `POST /initialize`

Start browser sessions for specified platforms.

**Request:**
```json
{
  "platforms": ["copilot", "grok", "gemini"]
}
```

**Response:**
```json
{
  "success": true,
  "message": "Browser sessions initialized",
  "platforms": ["copilot", "grok", "gemini"]
}
```

---

### `POST /send`

Send a message and get the AI's response.

**Request:**
```json
{
  "platform": "copilot",
  "message": "What is the capital of France?",
  "timeout": 90000
}
```

**Response:**
```json
{
  "success": true,
  "platform": "copilot",
  "response": "The capital of France is Paris...",
  "parsed": {
    "action": "RESPOND",
    "target": null,
    "content": "The capital of France is Paris..."
  }
}
```

The `parsed` field extracts routing commands from the response:
- `action`: `PASS`, `REDIRECT`, `END`, or `RESPOND`
- `target`: Who to pass to (if action is `PASS`)
- `content`: The message content

---

### `POST /wait-response`

Wait for a response without sending a new message.

**Request:**
```json
{
  "platform": "grok",
  "timeout": 90000,
  "previousText": ""
}
```

---

### `POST /reload`

Reload a platform's page.

**Request:**
```json
{
  "platform": "copilot"
}
```

---

### `POST /shutdown`

Close all browser sessions.

---

### `GET /health`

Health check endpoint.

**Response:**
```json
{
  "status": "ok",
  "initialized": true,
  "platforms": ["copilot", "grok"]
}
```

---

### `GET /status`

Get detailed status of all platforms.

---

## Routing Commands

AIs can use these commands in their responses to control conversation flow:

| Command | Example | Description |
|---------|---------|-------------|
| PASS TO | `PASS TO grok: What do you think?` | Pass turn to another AI |
| REDIRECT | `REDIRECT: Please clarify` | Go back to previous speaker |
| END | `END CONVERSATION` | End the conversation |

The parser is **case-insensitive** and handles extra whitespace.

## Supported Platforms

- **Copilot** - Microsoft Copilot (copilot.microsoft.com)
- **Grok** - xAI's Grok (grok.com)
- **Gemini** - Google Gemini (gemini.google.com)

## Integration with n8n

Use HTTP Request nodes to call this service:

```
POST http://localhost:4000/send
Content-Type: application/json

{
  "platform": "{{ $json.speaker }}",
  "message": "{{ $json.message }}"
}
```

Parse `response.parsed.action` to determine routing.

## File Structure

```
browser-service/
├── server.js           # Express HTTP API
├── browser-manager.js  # Manages browser sessions
├── response-parser.js  # Parses routing commands
├── platforms/
│   ├── base-handler.js # Shared automation logic
│   ├── copilot.js      # Microsoft Copilot
│   ├── grok.js         # Grok
│   └── gemini.js       # Google Gemini
├── test.js             # Test suite
├── example-client.js   # Example conversation
└── package.json
```

## Troubleshooting

**Browser won't open:**
- Make sure Chrome is installed
- Try deleting `./browser-data` folder

**Can't find input field:**
- The site's UI may have changed
- Check selectors in `platforms/*.js`

**Timeout errors:**
- Increase timeout in request body
- Check if you're logged in
- Reload the platform: `POST /reload`

**Response not detected:**
- Site may have updated their HTML
- Check response selectors in platform handler
