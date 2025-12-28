const express = require('express');
const cors = require('cors');
const path = require('path');
const BrowserManager = require('./browser-manager');
const { parseResponse } = require('./response-parser');

const app = express();
app.use(cors());
app.use(express.json());

// Serve static files from public folder
app.use(express.static(path.join(__dirname, 'public')));

const browserManager = new BrowserManager();

// Health check
app.get('/health', (req, res) => {
    res.json({
        status: 'ok',
        initialized: browserManager.isInitialized(),
        platforms: browserManager.getActivePlatforms()
    });
});

// Initialize platforms (browser and/or API)
app.post('/initialize', async (req, res) => {
    try {
        const {
            platforms = ['copilot', 'gemini'],
            apiKeys = {}  // { anthropic: 'sk-...', openai: 'sk-...', google: 'AIza...' }
        } = req.body;

        // Also check environment variables for API keys
        const resolvedApiKeys = {
            anthropic: apiKeys.anthropic || process.env.ANTHROPIC_API_KEY,
            openai: apiKeys.openai || process.env.OPENAI_API_KEY,
            openrouter: apiKeys.openrouter || process.env.OPENROUTER_API_KEY,
            google: apiKeys.google || process.env.GOOGLE_API_KEY,
            nvidia: apiKeys.nvidia || process.env.NVIDIA_API_KEY,
            claudeModel: apiKeys.claudeModel || 'claude-sonnet-4-20250514',
            openaiModel: apiKeys.openaiModel || 'gpt-4o',
            openrouterModel: apiKeys.openrouterModel || 'anthropic/claude-3.5-sonnet',
            geminiModel: apiKeys.geminiModel || 'gemini-2.0-flash-exp',
            nvidiaModel: apiKeys.nvidiaModel || 'nvidia/llama-3.1-nemotron-ultra-253b-v1'
        };

        console.log(`Initializing platforms: ${platforms.join(', ')}`);
        await browserManager.initialize(platforms, resolvedApiKeys);

        res.json({
            success: true,
            message: 'Platforms initialized!',
            platforms: browserManager.getActivePlatforms()
        });
    } catch (error) {
        console.error('Initialize error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// Send message and get response
app.post('/send', async (req, res) => {
    try {
        const { platform, message, timeout = 90000 } = req.body;

        if (!platform || !message) {
            return res.status(400).json({
                success: false,
                error: 'Missing required fields: platform, message'
            });
        }

        if (!browserManager.hasPlatform(platform)) {
            return res.status(400).json({
                success: false,
                error: `Platform "${platform}" not initialized. Available: ${browserManager.getActivePlatforms().join(', ')}`
            });
        }

        console.log(`Sending to ${platform}: ${message.substring(0, 50)}...`);

        const response = await browserManager.sendMessage(platform, message, timeout);
        const parsed = parseResponse(response);

        console.log(`Response from ${platform}: ${response.substring(0, 100)}...`);
        console.log(`Parsed action: ${parsed.action}${parsed.target ? ` -> ${parsed.target}` : ''}`);

        res.json({
            success: true,
            platform,
            response,
            parsed
        });
    } catch (error) {
        console.error('Send error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// Get response only (don't send, just check for new response)
app.post('/wait-response', async (req, res) => {
    try {
        const { platform, timeout = 90000, previousText = '' } = req.body;

        if (!platform) {
            return res.status(400).json({ success: false, error: 'Missing platform' });
        }

        const response = await browserManager.waitForResponse(platform, previousText, timeout);
        const parsed = parseResponse(response);

        res.json({
            success: true,
            platform,
            response,
            parsed
        });
    } catch (error) {
        console.error('Wait response error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// Reload a platform page
app.post('/reload', async (req, res) => {
    try {
        const { platform } = req.body;

        if (!platform) {
            return res.status(400).json({ success: false, error: 'Missing platform' });
        }

        await browserManager.reloadPlatform(platform);

        res.json({ success: true, message: `${platform} reloaded` });
    } catch (error) {
        console.error('Reload error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// Close everything
app.post('/shutdown', async (req, res) => {
    try {
        await browserManager.shutdown();
        res.json({ success: true, message: 'Browser sessions closed' });
    } catch (error) {
        console.error('Shutdown error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// Start new chats for all platforms (clears conversation history)
app.post('/new-chats', async (req, res) => {
    try {
        const results = await browserManager.startNewChats();
        res.json({ success: true, results });
    } catch (error) {
        console.error('New chats error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// Get status of all platforms
app.get('/status', (req, res) => {
    res.json({
        initialized: browserManager.isInitialized(),
        platforms: browserManager.getPlatformStatus()
    });
});

// === Context/Conversation Management ===

// Get participant's context
app.get('/context/:label', (req, res) => {
    try {
        const { label } = req.params;
        const data = browserManager.contextManager.loadParticipant(label);
        res.json({ success: true, data });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// Update participant's personality or system prompt
app.post('/context/:label', (req, res) => {
    try {
        const { label } = req.params;
        const { personality, systemPrompt } = req.body;

        const updates = {};
        if (personality !== undefined) updates.personality = personality;
        if (systemPrompt !== undefined) updates.systemPrompt = systemPrompt;

        const data = browserManager.contextManager.updateParticipant(label, updates);
        res.json({ success: true, data });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// Clear a participant's conversation context (keep personality)
app.post('/context/:label/clear', (req, res) => {
    try {
        const { label } = req.params;
        const data = browserManager.contextManager.clearContext(label);
        res.json({ success: true, message: `Context cleared for ${label}`, data });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// List all participants
app.get('/participants', (req, res) => {
    try {
        const participants = browserManager.contextManager.listParticipants();
        res.json({ success: true, participants });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// Delete a participant
app.delete('/context/:label', (req, res) => {
    try {
        const { label } = req.params;
        const deleted = browserManager.contextManager.deleteParticipant(label);
        if (deleted) {
            res.json({ success: true, message: `Deleted participant: ${label}` });
        } else {
            res.json({ success: false, message: `Participant ${label} not found` });
        }
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// === Conversation (Session) Management ===

// Save current conversation
app.post('/conversations/save', (req, res) => {
    try {
        const { title, messages, participants } = req.body;
        const filename = browserManager.contextManager.saveConversation(title, messages, participants);
        res.json({ success: true, filename });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// List saved conversations
app.get('/conversations', (req, res) => {
    try {
        const conversations = browserManager.contextManager.listConversations();
        res.json({ success: true, conversations });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// Load a specific conversation
app.get('/conversations/:filename', (req, res) => {
    try {
        const { filename } = req.params;
        const conversation = browserManager.contextManager.loadConversation(filename);
        if (conversation) {
            res.json({ success: true, conversation });
        } else {
            res.status(404).json({ success: false, error: 'Conversation not found' });
        }
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// === Profile Management ===

// List profiles
app.get('/profiles', (req, res) => {
    try {
        const profiles = browserManager.contextManager.listProfiles();
        res.json({
            success: true,
            current: browserManager.contextManager.profileName,
            profiles
        });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// Switch profile
app.post('/profiles/switch', (req, res) => {
    try {
        const { profile } = req.body;
        browserManager.contextManager.switchProfile(profile);
        res.json({ success: true, message: `Switched to profile: ${profile}` });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// Create profile
app.post('/profiles/create', (req, res) => {
    try {
        const { profile } = req.body;
        const created = browserManager.contextManager.createProfile(profile);
        if (created) {
            res.json({ success: true, message: `Created profile: ${profile}` });
        } else {
            res.json({ success: false, message: `Profile ${profile} already exists` });
        }
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

const PORT = process.env.PORT || 4000;

app.listen(PORT, () => {
    console.log(`
╔═══════════════════════════════════════════════════════════╗
║           Ghost Communicator - Running                     ║
╠═══════════════════════════════════════════════════════════╣
║  Web UI:  http://localhost:${PORT}                           ║
║                                                           ║
║  API Endpoints:                                           ║
║    POST /initialize  - Start browser sessions             ║
║    POST /send        - Send message, get response         ║
║    POST /reload      - Reload a platform page             ║
║    POST /shutdown    - Close all browsers                 ║
║    GET  /health      - Health check                       ║
║    GET  /status      - Platform status                    ║
╚═══════════════════════════════════════════════════════════╝
    `);
});

// Graceful shutdown
process.on('SIGINT', async () => {
    console.log('\nShutting down...');
    await browserManager.shutdown();
    process.exit(0);
});

process.on('SIGTERM', async () => {
    console.log('\nShutting down...');
    await browserManager.shutdown();
    process.exit(0);
});
