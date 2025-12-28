# Ghost Communicator v2.0 - Architecture Document

## Overview
A web-based AI conversation orchestration system that allows multiple AI models (via API or browser automation) and human participants to engage in structured conversations with intelligent routing.

## Technology Stack

### Frontend
- **Framework**: Vanilla JavaScript (or React if preferred)
- **Styling**: CSS with dark theme
- **Real-time**: WebSocket client
- **Rendering**: Markdown-it for message formatting
- **State**: Local state management (or Redux/Zustand if scaling)

### Backend
- **Runtime**: Node.js 18+
- **Framework**: Express.js
- **WebSocket**: ws library
- **APIs**:
  - `@anthropic-ai/sdk` for Claude
  - `@google/generative-ai` for Gemini
  - Custom HTTP for Copilot (browser automation)
  - Puppeteer for Grok (browser automation)
- **Storage**: 
  - SQLite for conversations (or JSON files for simplicity)
  - In-memory for active sessions
- **Auth**: Optional JWT for multi-user

### Browser Automation
- **Puppeteer**: Headless Chrome control
- **Persistent Sessions**: Save login cookies to avoid re-auth
- **Selector Management**: JSON config for easy updates

---

## Project Structure

```
ghost-communicator/
├── client/                          # Frontend
│   ├── index.html                   # Main HTML
│   ├── css/
│   │   └── style.css                # All styling
│   ├── js/
│   │   ├── app.js                   # Main app logic
│   │   ├── websocket.js             # WebSocket connection handler
│   │   ├── ui.js                    # UI update functions
│   │   └── utils.js                 # Helper functions
│   └── assets/
│       └── avatars/                 # AI avatars/icons
│
├── server/                          # Backend
│   ├── index.js                     # Express server entry point
│   ├── websocket-server.js          # WebSocket server logic
│   ├── routes/
│   │   ├── conversations.js         # REST API for conversations
│   │   └── settings.js              # Settings endpoints
│   ├── services/
│   │   ├── conversation-manager.js  # Core conversation logic
│   │   ├── router.js                # Message routing logic
│   │   ├── api-providers/
│   │   │   ├── claude.js            # Claude API integration
│   │   │   ├── gemini.js            # Gemini API integration
│   │   │   └── base-provider.js     # Abstract provider class
│   │   └── browser-providers/
│   │       ├── copilot.js           # Copilot browser automation
│   │       ├── grok.js              # Grok browser automation
│   │       └── base-browser.js      # Shared Puppeteer logic
│   ├── models/
│   │   ├── conversation.js          # Conversation data model
│   │   └── message.js               # Message data model
│   ├── config/
│   │   ├── providers.json           # AI provider configurations
│   │   └── selectors.json           # Browser selectors (updatable)
│   └── utils/
│       ├── parser.js                # Parse PASS/REDIRECT/END commands
│       └── logger.js                # Logging utility
│
├── data/                            # Persistent storage
│   ├── conversations/               # Saved conversations (JSON)
│   ├── browser-sessions/            # Puppeteer cookies/state
│   └── database.sqlite              # Optional SQLite DB
│
├── .env                             # Environment variables (API keys)
├── package.json
└── README.md
```

---

## Data Flow

### 1. Starting a Conversation

```
User (Client)
  └─> WebSocket: "start_conversation" event
       ├─ participants: ['claude', 'copilot', 'gemini', 'human']
       ├─ mode: 'smart' | 'manual' | 'round_robin'
       ├─ initialPrompt: "Discuss AI ethics"
       └─ settings: { maxRounds: 20, timeout: 60 }
           │
           ▼
Server: ConversationManager.create()
  ├─> Initialize conversation object
  ├─> Validate participants
  ├─> Initialize providers (API/Browser)
  ├─> Send initialPrompt to first speaker
  └─> Emit "conversation_started" event
```

### 2. Message Flow (Normal Turn)

```
Speaker (e.g., Claude API)
  │
  └─> Generate response
       │
       ▼
Server: Router.parse(response)
  ├─> Extract action: PASS | REDIRECT | END | RESPOND
  ├─> Extract target if PASS
  ├─> Build context for next speaker
  │
  ▼
If target = 'human':
  └─> Emit "your_turn" to client
       ├─ context: last 3 messages
       ├─ availableTargets: other participants
       └─> Wait for user input
            │
            ▼
            User types & clicks "Send"
            │
            ▼
            WebSocket: "human_response" event
            │
            ▼
            Router continues...
Else:
  └─> Call next provider (API or browser)
       └─> Loop continues
```

### 3. Real-time Updates

```
Server: Message received from any participant
  │
  ├─> Save to conversation history
  ├─> Update conversation state
  │
  └─> Emit via WebSocket:
       ├─ "message" event → Client updates UI
       ├─ "participant_thinking" → Show loading indicator
       └─ "routing_change" → Update active participant
```

---

## Component Details

### ConversationManager (server/services/conversation-manager.js)

**Responsibilities:**
- Create/load/save conversations
- Manage conversation state (current speaker, round count, history)
- Coordinate between Router and Providers
- Handle timeouts and errors

**Key Methods:**
```javascript
class ConversationManager {
  async start(config) { ... }
  async sendMessage(speaker, message) { ... }
  async handleResponse(speaker, response) { ... }
  async pause() { ... }
  async resume() { ... }
  async stop() { ... }
  async export(format) { ... } // JSON, Markdown, PDF
}
```

### Router (server/services/router.js)

**Responsibilities:**
- Parse AI responses for routing commands
- Determine next speaker based on mode
- Build context messages with conversation history
- Handle PASS, REDIRECT, END logic

**Key Methods:**
```javascript
class Router {
  parse(response) {
    // Returns: { action, target, content }
  }
  
  getNextSpeaker(current, participants, mode) {
    if (mode === 'manual') return null; // Wait for user
    if (mode === 'round_robin') return nextInCycle;
    if (mode === 'smart') return parsedTarget || nextInCycle;
  }
  
  buildMessage(target, history, passedContent) {
    // Constructs context-rich message
  }
}
```

### Provider Classes

**Base API Provider** (server/services/api-providers/base-provider.js)
```javascript
class BaseProvider {
  constructor(config) {
    this.name = config.name;
    this.type = 'api';
  }
  
  async send(message) {
    throw new Error('Must implement send()');
  }
  
  async initialize() { ... }
  async cleanup() { ... }
}
```

**Claude Provider** (extends BaseProvider)
```javascript
class ClaudeProvider extends BaseProvider {
  constructor(apiKey, model = 'claude-sonnet-4-5-20250929') {
    super({ name: 'claude' });
    this.client = new Anthropic({ apiKey });
    this.model = model;
  }
  
  async send(message) {
    const response = await this.client.messages.create({
      model: this.model,
      max_tokens: 4096,
      messages: [{ role: 'user', content: message }]
    });
    return response.content[0].text;
  }
}
```

**Browser Provider** (server/services/browser-providers/base-browser.js)
```javascript
class BaseBrowserProvider {
  constructor(config) {
    this.name = config.name;
    this.type = 'browser';
    this.selectors = config.selectors;
    this.page = null;
  }
  
  async initialize() {
    this.browser = await puppeteer.launch({
      headless: false,
      userDataDir: `./data/browser-sessions/${this.name}`
    });
    this.page = await this.browser.newPage();
    await this.loadCookies();
  }
  
  async send(message) {
    await this.page.type(this.selectors.input, message);
    await this.page.click(this.selectors.sendButton);
    return await this.waitForResponse();
  }
  
  async waitForResponse() {
    // Poll for response with timeout
    // Return text when stable
  }
}
```

---

## WebSocket Events

### Client → Server

| Event | Payload | Description |
|-------|---------|-------------|
| `start_conversation` | `{ participants, mode, prompt, settings }` | Start new conversation |
| `human_response` | `{ message, passTo? }` | Human's turn response |
| `pause_conversation` | `{}` | Pause current conversation |
| `resume_conversation` | `{}` | Resume paused conversation |
| `stop_conversation` | `{}` | End conversation |
| `force_pass` | `{ target }` | Override routing |

### Server → Client

| Event | Payload | Description |
|-------|---------|-------------|
| `conversation_started` | `{ conversationId, participants }` | Conversation initialized |
| `message` | `{ speaker, content, timestamp }` | New message received |
| `your_turn` | `{ context, availableTargets }` | Human's turn to respond |
| `participant_thinking` | `{ speaker }` | AI is generating response |
| `routing_change` | `{ from, to, action }` | Speaker changed |
| `conversation_ended` | `{ reason, stats }` | Conversation completed |
| `error` | `{ type, message }` | Error occurred |

---

## Configuration Files

### providers.json
```json
{
  "claude": {
    "type": "api",
    "displayName": "Claude",
    "models": ["claude-sonnet-4-5-20250929", "claude-opus-4-20250514"],
    "requiresApiKey": true,
    "timeout": 60000
  },
  "gemini": {
    "type": "api",
    "displayName": "Gemini",
    "models": ["gemini-2.0-flash-exp"],
    "requiresApiKey": true,
    "timeout": 60000
  },
  "copilot": {
    "type": "browser",
    "displayName": "Copilot",
    "url": "https://copilot.microsoft.com",
    "timeout": 90000
  },
  "grok": {
    "type": "browser",
    "displayName": "Grok",
    "url": "https://x.com/i/grok",
    "timeout": 90000
  }
}
```

### selectors.json (Browser automation)
```json
{
  "copilot": {
    "input": "textarea#userInput",
    "sendButton": "button[aria-label='Submit']",
    "response": "div.response-content",
    "thinkingIndicator": "div.thinking-dots"
  },
  "grok": {
    "input": "div[contenteditable='true']",
    "sendButton": "button[data-testid='send-button']",
    "response": "div[data-testid='conversation-turn']",
    "thinkingIndicator": "span:contains('thinking')"
  }
}
```

---

## Security Considerations

1. **API Keys**: Store in `.env`, never commit
2. **Browser Sessions**: Encrypt cookie files
3. **User Input**: Sanitize before sending to AIs
4. **Rate Limiting**: Implement per-provider limits
5. **WebSocket Auth**: Optional JWT for multi-user

---

## Deployment

### Local Development
```bash
npm install
cp .env.example .env  # Add API keys
npm run dev
```

### Production (e.g., Railway, Render)
- Set environment variables
- Use headless: true for Puppeteer
- Consider separate browser container for automation
- Add Redis for session storage if scaling

---

## Extensibility

### Adding New AI Provider (API)
1. Create `server/services/api-providers/newai.js` extending `BaseProvider`
2. Add config to `providers.json`
3. Register in `ConversationManager`

### Adding New AI Provider (Browser)
1. Create `server/services/browser-providers/newai.js` extending `BaseBrowserProvider`
2. Add selectors to `selectors.json`
3. Test selectors independently
4. Register in `ConversationManager`

### Custom Routing Logic
Extend `Router` class with new modes:
```javascript
if (mode === 'debate') {
  return getDebateOpponent(current);
}
```

---

## Error Handling Strategy

1. **Provider Timeout**: Skip to next participant, log warning
2. **Parse Failure**: Default to RESPOND action
3. **Browser Crash**: Reinitialize, retry once
4. **API Error**: Surface to user, offer manual pass
5. **WebSocket Disconnect**: Buffer messages, reconnect, replay

---

## Future Enhancements

- Voice input/output (TTS/STT)
- Multi-conversation workspace
- Conversation templates/presets
- Analytics dashboard
- Mobile app (React Native)
- Integration with n8n via webhooks
- Custom AI personalities/system prompts
- Conversation branching/rollback
