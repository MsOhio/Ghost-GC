# Ghost Communicator - n8n Implementation Guide

## Overview
Build the entire Ghost Communicator system as n8n workflows, leveraging n8n's visual programming, built-in HTTP nodes, database options, and workflow execution model.

## Why n8n?

**Advantages:**
- Visual debugging (see exactly where routing breaks)
- Built-in error handling and retry logic
- Easy to modify without code deployments
- Can integrate with hundreds of services
- Free self-hosted option
- Webhook support for external triggers
- Built-in database (or connect to Supabase/PostgreSQL)

**Limitations:**
- Browser automation requires external service or custom node
- Real-time WebSocket would need separate frontend
- State management across long conversations

---

## Architecture: Two-Workflow Design

### Workflow 1: Main Conversation Controller
**Purpose**: Orchestrate conversation, manage routing, handle state

**Flow:**
```
Webhook Trigger (Start Conversation)
  ↓
Initialize Conversation State
  ├─ participants: ['claude', 'copilot', 'gemini', 'human']
  ├─ currentSpeaker: 'claude'
  ├─ conversationHistory: []
  ├─ round: 1
  ├─ maxRounds: 20
  └─ conversationId: UUID
  ↓
Loop (While round ≤ maxRounds)
  ↓
  ├─ Get Current Speaker
  │   ↓
  ├─ IF speaker === 'human'
  │   ├─> Send Email/SMS Notification
  │   ├─> Wait for Webhook (Human Response)
  │   └─> Resume when received
  │
  ├─ ELSE IF speaker === 'claude' or 'gemini' (API)
  │   ├─> HTTP Request to API
  │   ├─> Get response
  │   └─> Continue
  │
  ├─ ELSE (Copilot/Grok - Browser)
  │   ├─> HTTP Request to Browser Automation Service
  │   ├─> Wait for response
  │   └─> Continue
  │
  ↓
  Parse Response (Function Node)
  ├─> Extract: action (PASS/REDIRECT/END)
  ├─> Extract: target
  ├─> Extract: content
  ↓
  Route Logic (Switch Node)
  ├─ PASS TO → Set currentSpeaker = target
  ├─ REDIRECT → Set currentSpeaker = lastSpeaker
  ├─ END → Break loop, finish workflow
  └─ RESPOND → Round-robin to next
  ↓
  Save Message to Database
  ↓
  Update State (Set Node)
  ↓
  Increment Round
  ↓
Loop continues...
  ↓
Finish: Export conversation, send summary
```

---

### Workflow 2: Browser Automation Service
**Purpose**: Handle Copilot and Grok via Puppeteer

**Options:**

#### Option A: External Node.js Service
- Standalone Express server with Puppeteer
- n8n calls it via HTTP Request
- Stateful (keeps browser sessions open)
- Returns responses to n8n

#### Option B: n8n Execute Command Node
- Run Puppeteer scripts via shell
- Less elegant, harder to debug
- Requires Puppeteer installed on n8n host

#### Option C: Use n8n Community Node (if exists)
- Search n8n community for Puppeteer nodes
- Install and configure

**Recommended**: Option A - External service is cleanest

---

## Detailed Node-by-Node Breakdown

### 1. Webhook Trigger (Start)

**Config:**
- Method: POST
- Path: `/start-conversation`
- Authentication: None (or header key)

**Payload:**
```json
{
  "participants": ["claude", "copilot", "gemini", "human"],
  "mode": "smart",
  "initialPrompt": "Discuss AI ethics",
  "settings": {
    "maxRounds": 20,
    "timeout": 60
  }
}
```

---

### 2. Set Node (Initialize State)

**Variables:**
- `conversationId`: `{{ $now.toISO() }}`
- `participants`: `{{ $json.participants }}`
- `currentSpeaker`: `{{ $json.participants[0] }}`
- `history`: `[]`
- `round`: `1`
- `maxRounds`: `{{ $json.settings.maxRounds }}`
- `initialPrompt`: `{{ $json.initialPrompt }}`
- `lastSpeaker`: `null`

---

### 3. Loop Node (While round ≤ maxRounds)

**Config:**
- Mode: Run Once for Each Item
- Connect back to itself until condition met

---

### 4. Switch Node (Determine Speaker Type)

**Branches:**
1. If `currentSpeaker === 'human'` → Human Path
2. If `currentSpeaker === 'claude'` → Claude API
3. If `currentSpeaker === 'gemini'` → Gemini API
4. If `currentSpeaker === 'copilot'` → Browser Service
5. If `currentSpeaker === 'grok'` → Browser Service

---

### 5A. HTTP Request Node (Claude API)

**Config:**
- Method: POST
- URL: `https://api.anthropic.com/v1/messages`
- Headers:
  - `x-api-key`: `{{ $env.ANTHROPIC_API_KEY }}`
  - `anthropic-version`: `2023-06-01`
  - `content-type`: `application/json`

**Body:**
```json
{
  "model": "claude-sonnet-4-5-20250929",
  "max_tokens": 4096,
  "messages": [
    {
      "role": "user",
      "content": "{{ $node['Build Message'].json.message }}"
    }
  ]
}
```

**Output:** Extract `response.content[0].text`

---

### 5B. HTTP Request Node (Gemini API)

**Config:**
- Method: POST
- URL: `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash-exp:generateContent?key={{ $env.GEMINI_API_KEY }}`

**Body:**
```json
{
  "contents": [{
    "parts": [{
      "text": "{{ $node['Build Message'].json.message }}"
    }]
  }]
}
```

**Output:** Extract `response.candidates[0].content.parts[0].text`

---

### 5C. HTTP Request Node (Browser Service)

**Config:**
- Method: POST
- URL: `http://localhost:4000/send-message`

**Body:**
```json
{
  "platform": "{{ $node['Switch'].outputIndex === 3 ? 'copilot' : 'grok' }}",
  "message": "{{ $node['Build Message'].json.message }}"
}
```

**Output:** `{ response: "AI's reply text" }`

---

### 5D. Wait Node (Human Path)

**Flow:**
```
Email Node (Send Notification)
  ├─ To: {{ $env.USER_EMAIL }}
  ├─ Subject: "Your turn in Ghost Communicator"
  └─ Body: "Context: {{ lastMessages }} \n\n Reply via: [webhook link]"
  ↓
Wait for Webhook Node
  ├─ Webhook URL: /human-response/{{ conversationId }}
  ├─ Timeout: 300 seconds (5 min)
  └─ Resume workflow when POST received
  ↓
Extract human response from webhook payload
```

---

### 6. Function Node (Parse Response)

**JavaScript Code:**
```javascript
// Get the response text
const responseText = $input.item.json.response || 
                     $input.item.json.content?.[0]?.text ||
                     $input.item.json.text;

const upperResponse = responseText.toUpperCase();

// Parse routing command
let action = 'RESPOND';
let target = null;
let content = '';

if (upperResponse.includes('END CONVERSATION')) {
  action = 'END';
} else if (upperResponse.includes('REDIRECT')) {
  action = 'REDIRECT';
  const match = responseText.match(/REDIRECT(?:\s*:\s*(.*))?/i);
  content = match?.[1] || '';
} else {
  const passMatch = responseText.match(/PASS TO (\w+)(?:\s*:\s*(.*))?/i);
  if (passMatch) {
    action = 'PASS';
    target = passMatch[1].toLowerCase();
    content = passMatch[2] || '';
  }
}

return {
  json: {
    action,
    target,
    content,
    fullResponse: responseText,
    currentSpeaker: $node['Set'].json.currentSpeaker,
    lastSpeaker: $node['Set'].json.lastSpeaker,
    participants: $node['Set'].json.participants
  }
};
```

---

### 7. Switch Node (Routing Logic)

**Branches:**
1. `action === 'END'` → End Workflow
2. `action === 'PASS'` → Set Next Speaker (Pass)
3. `action === 'REDIRECT'` → Set Next Speaker (Redirect)
4. `action === 'RESPOND'` → Round Robin

---

### 8. Set Node (Update Next Speaker)

**For PASS:**
```javascript
// Validate target is in participants
const participants = $json.participants;
const target = $json.target;

if (participants.includes(target)) {
  return [{
    json: {
      currentSpeaker: target,
      lastSpeaker: $json.currentSpeaker
    }
  }];
} else {
  // Fallback to round-robin
  const currentIndex = participants.indexOf($json.currentSpeaker);
  const nextIndex = (currentIndex + 1) % participants.length;
  return [{
    json: {
      currentSpeaker: participants[nextIndex],
      lastSpeaker: $json.currentSpeaker
    }
  }];
}
```

**For REDIRECT:**
```javascript
return [{
  json: {
    currentSpeaker: $json.lastSpeaker || $json.participants[0],
    lastSpeaker: $json.currentSpeaker
  }
}];
```

---

### 9. Postgres/Supabase Node (Save Message)

**Action**: Insert

**Table**: `messages`

**Data:**
```json
{
  "conversation_id": "{{ $node['Set'].json.conversationId }}",
  "speaker": "{{ $node['Parse Response'].json.currentSpeaker }}",
  "content": "{{ $node['Parse Response'].json.fullResponse }}",
  "action": "{{ $node['Parse Response'].json.action }}",
  "target": "{{ $node['Parse Response'].json.target }}",
  "timestamp": "{{ $now.toISO() }}"
}
```

---

### 10. Set Node (Increment Round)

```javascript
return [{
  json: {
    round: $json.round + 1,
    history: [
      ...$json.history,
      {
        speaker: $json.currentSpeaker,
        message: $json.fullResponse
      }
    ]
  }
}];
```

---

### 11. IF Node (Check Max Rounds)

- `{{ $json.round }} <= {{ $json.maxRounds }}` → Loop back to step 3
- Else → Continue to finish

---

### 12. HTTP Request Node (Export Conversation)

**Optional**: Generate PDF/Markdown

---

## Frontend Integration

### Option 1: Simple Web Form
- Host static HTML page
- Form submits to n8n webhook
- Poll another webhook for status
- Display results when complete

### Option 2: Real-time Dashboard
- Separate React/Vue app
- Long-polling or Server-Sent Events from n8n
- More complex but better UX

### Option 3: Hybrid
- Use n8n's Form Trigger for starting
- Polling endpoint for status
- Email notifications for human turns

---

## Browser Automation Service (Separate)

**Minimal Express Server:**

```javascript
// automation-service.js
const express = require('express');
const puppeteer = require('puppeteer');

const app = express();
app.use(express.json());

const sessions = {}; // Store browser sessions

app.post('/send-message', async (req, res) => {
  const { platform, message } = req.body;
  
  try {
    if (!sessions[platform]) {
      // Initialize browser session
      sessions[platform] = await initBrowser(platform);
    }
    
    const response = await sendAndWait(sessions[platform], message);
    res.json({ response });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.listen(4000);
```

**Deploy Options:**
- Same server as n8n
- Separate container
- Cloud function (with cold start trade-off)

---

## n8n Workflow Export/Import

You can export the entire workflow as JSON and share it. Structure:

```json
{
  "name": "Ghost Communicator Main",
  "nodes": [
    { "type": "n8n-nodes-base.webhook", ... },
    { "type": "n8n-nodes-base.set", ... },
    // etc.
  ],
  "connections": { ... }
}
```

---

## Pros vs. Custom Node.js App

| Aspect | n8n | Custom App |
|--------|-----|------------|
| Speed to build | Fast (visual) | Slower (code) |
| Debugging | Visual, easy | Console logs |
| Modifications | No-code edits | Code changes |
| Complex logic | Can get messy | Clean OOP |
| Real-time UX | Harder | Easier (WebSocket) |
| Deployment | n8n host | Custom deploy |
| Cost | Free (self-host) | Free (self-host) |

---

## Recommendation: Hybrid Approach

**Use n8n for:**
- Core conversation orchestration
- API calls (Claude, Gemini)
- Database operations
- Email/notification triggers
- Workflow logic

**Use Custom Service for:**
- Browser automation (Puppeteer)
- Real-time WebSocket frontend
- Complex state management

**Architecture:**
```
Frontend (React/HTML + WebSocket)
  ↕ WebSocket
Custom Node.js Server (thin layer)
  ↕ HTTP
n8n Workflows (main orchestration)
  ↕ HTTP
Browser Automation Service (Puppeteer)
```

This gives you:
- Visual debugging of conversation flow
- Real-time user experience
- Maintainable separation of concerns
- Easy to add new AI providers in n8n

---

## Next Steps to Build n8n Version

1. **Set up n8n** (Docker or npm)
2. **Create test workflow** with just Claude API
3. **Add parsing logic** in Function node
4. **Test routing** with mock data
5. **Add Gemini API** node
6. **Build browser automation service** separately
7. **Connect via HTTP Request** nodes
8. **Add database** (Supabase is easiest)
9. **Create human notification** (email/webhook)
10. **Build minimal frontend** to trigger workflow

Would you like me to create a starter n8n workflow JSON you can import?
