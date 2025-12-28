const puppeteer = require('puppeteer');
const fs = require('fs');
const path = require('path');

// Browser-based handlers
const CopilotHandler = require('./platforms/copilot');
const GrokHandler = require('./platforms/grok');
const GeminiHandler = require('./platforms/gemini');
const OpenWebUIHandler = require('./platforms/openwebui');
const ClaudeBrowserHandler = require('./platforms/claude-browser');
const ChatGPTBrowserHandler = require('./platforms/chatgpt-browser');

// API-based handlers
const ClaudeAPIHandler = require('./platforms/claude-api');
const OpenAIAPIHandler = require('./platforms/openai-api');
const GeminiAPIHandler = require('./platforms/gemini-api');

// Context manager for persistent memory
const ContextManager = require('./context-manager');

// API providers that don't need browser
const API_PLATFORMS = ['claude-api', 'chatgpt-api', 'openrouter', 'gemini-api', 'nvidia'];
// Browser platforms (including claude and chatgpt for web automation)
const BROWSER_PLATFORMS = ['copilot', 'grok', 'gemini', 'claude', 'chatgpt', 'gpt'];

// Open WebUI instances (label -> URL mapping)
const OPENWEBUI_INSTANCES = {
    'zeph': 'https://zeph.symboliccapital.net',
    'wifey': 'https://wifey.symboliccapital.net',
    'karios': 'https://karios.symboliccapital.net'
};

// Randomized user agents (2025 versions)
const USER_AGENTS = [
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:132.0) Gecko/20100101 Firefox/132.0'
];

class BrowserManager {
    constructor(profileName = 'default') {
        this.browser = null;
        this.handlers = {};
        this.initialized = false;
        this.sessionFile = path.join(__dirname, 'sessions.json');
        this.isShuttingDown = false;

        // Initialize context manager for persistent memory
        this.contextManager = new ContextManager(profileName);
        this.profileName = profileName;
    }

    // Clean up any stale state before initializing
    async cleanup() {
        console.log('Cleaning up previous state...');
        this.isShuttingDown = false;

        // Close existing browser if any
        if (this.browser) {
            try {
                await this.browser.close();
            } catch (e) {
                // Browser might already be closed
            }
            this.browser = null;
        }

        // Clear handlers
        this.handlers = {};
        this.initialized = false;
    }

    // Check if browser is still connected
    isBrowserConnected() {
        return this.browser && this.browser.isConnected();
    }

    getRandomUserAgent() {
        return USER_AGENTS[Math.floor(Math.random() * USER_AGENTS.length)];
    }

    getRandomViewport() {
        return {
            width: 1280 + Math.floor(Math.random() * 200),
            height: 720 + Math.floor(Math.random() * 200),
            deviceScaleFactor: 1,
            hasTouch: false,
            isLandscape: false,
            isMobile: false
        };
    }

    async saveCookies(page, platform) {
        try {
            const cookies = await page.cookies();
            let sessions = {};
            if (fs.existsSync(this.sessionFile)) {
                sessions = JSON.parse(fs.readFileSync(this.sessionFile, 'utf8'));
            }
            sessions[platform] = { cookies, timestamp: Date.now() };
            fs.writeFileSync(this.sessionFile, JSON.stringify(sessions, null, 2));
            console.log(`✓ Saved session for ${platform}`);
        } catch (e) {
            console.log(`⚠️ Could not save session for ${platform}: ${e.message}`);
        }
    }

    async loadCookies(page, platform) {
        try {
            if (fs.existsSync(this.sessionFile)) {
                const sessions = JSON.parse(fs.readFileSync(this.sessionFile, 'utf8'));
                if (sessions[platform] && sessions[platform].cookies) {
                    await page.setCookie(...sessions[platform].cookies);
                    console.log(`✓ Loaded saved session for ${platform}`);
                    return true;
                }
            }
        } catch (e) {
            console.log(`⚠️ Could not load session for ${platform}: ${e.message}`);
        }
        return false;
    }

    async initialize(platforms = ['copilot', 'gemini'], apiKeys = {}) {
        // Check if we already have these platforms initialized
        const neededPlatforms = platforms.map(p => p.toLowerCase());
        const activePlatforms = Object.keys(this.handlers);

        // If all requested platforms are already active, skip reinitialization
        if (this.initialized && neededPlatforms.every(p => activePlatforms.includes(p.split(':').pop() || p))) {
            console.log('Platforms already initialized, reusing existing connections...');
            console.log(`Active: ${activePlatforms.join(', ')}`);
            return;
        }

        // Only cleanup if we need to reinitialize
        if (this.initialized) {
            console.log('Some platforms missing, reinitializing...');
            await this.cleanup();
        }

        // Separate API, browser, and OpenWebUI platforms (handle "provider:label" syntax)
        const getProviderType = (p) => p.includes(':') ? p.split(':')[0].toLowerCase() : p.toLowerCase();
        const getLabel = (p) => p.includes(':') ? p.split(':')[1].toLowerCase() : p.toLowerCase();

        const apiPlatforms = platforms.filter(p => API_PLATFORMS.includes(getProviderType(p)));
        const browserPlatforms = platforms.filter(p => BROWSER_PLATFORMS.includes(getProviderType(p)));
        // OpenWebUI instances - either "openwebui:zeph" or just "zeph" if it's a known instance
        const openwebuiPlatforms = platforms.filter(p => {
            const provider = getProviderType(p);
            const label = getLabel(p);
            return provider === 'openwebui' || OPENWEBUI_INSTANCES[provider] || OPENWEBUI_INSTANCES[label];
        });

        // Initialize API providers first (no browser needed)
        for (const platform of apiPlatforms) {
            // Support custom labels: "openrouter:llama" or just "openrouter"
            const [providerType, customLabel] = platform.includes(':')
                ? platform.split(':')
                : [platform, null];

            const label = customLabel || providerType;
            console.log(`\nInitializing ${label} (API via ${providerType})...`);

            let handler;
            try {
                switch (providerType.toLowerCase()) {
                    case 'claude-api':
                        if (!apiKeys.anthropic) {
                            console.log(`⚠️ Skipping ${label}: No API key provided (apiKeys.anthropic)`);
                            continue;
                        }
                        handler = new ClaudeAPIHandler(apiKeys.anthropic, apiKeys.claudeModel);
                        break;
                    case 'chatgpt-api':
                        if (!apiKeys.openai) {
                            console.log(`⚠️ Skipping ${label}: No API key provided (apiKeys.openai)`);
                            continue;
                        }
                        handler = new OpenAIAPIHandler(
                            apiKeys.openai,
                            apiKeys.openaiModel,
                            null,  // baseURL
                            label,
                            this.contextManager
                        );
                        break;
                    case 'openrouter':
                        if (!apiKeys.openrouter) {
                            console.log(`⚠️ Skipping ${label}: No API key provided (apiKeys.openrouter)`);
                            continue;
                        }
                        handler = new OpenAIAPIHandler(
                            apiKeys.openrouter,
                            apiKeys.openrouterModel || 'anthropic/claude-3.5-sonnet',
                            'https://openrouter.ai/api/v1',
                            label,
                            this.contextManager
                        );
                        break;
                    case 'gemini-api':
                        if (!apiKeys.google) {
                            console.log(`⚠️ Skipping ${label}: No API key provided (apiKeys.google)`);
                            continue;
                        }
                        handler = new GeminiAPIHandler(apiKeys.google, apiKeys.geminiModel);
                        break;
                    case 'nvidia':
                        if (!apiKeys.nvidia) {
                            console.log(`⚠️ Skipping ${label}: No API key provided (apiKeys.nvidia)`);
                            continue;
                        }
                        handler = new OpenAIAPIHandler(
                            apiKeys.nvidia,
                            apiKeys.nvidiaModel || 'nvidia/llama-3.1-nemotron-ultra-253b-v1',
                            'https://integrate.api.nvidia.com/v1',
                            label,
                            this.contextManager
                        );
                        break;
                }

                await handler.initialize();
                this.handlers[label.toLowerCase()] = handler;
                console.log(`✓ ${label} initialized`);
            } catch (error) {
                console.log(`⚠️ Failed to initialize ${platform}: ${error.message}`);
            }
        }

        // Only launch browser if we have browser platforms or OpenWebUI instances
        const needsBrowser = browserPlatforms.length > 0 || openwebuiPlatforms.length > 0;
        if (needsBrowser) {
            console.log('\nLaunching browser...');

            const browserDataPath = process.env.BROWSER_DATA_PATH || 'C:\\Users\\kawie\\aibridge\\browser-data';
            console.log(`Using browser data from: ${browserDataPath}`);

            this.browser = await puppeteer.launch({
                headless: false,
                userDataDir: browserDataPath,
                defaultViewport: null,
                args: [
                    '--disable-blink-features=AutomationControlled',
                    '--no-first-run'
                ]
            });

            // Initialize browser platforms
            for (const platform of browserPlatforms) {
                console.log(`\nInitializing ${platform} (Browser)...`);
                const page = await this.browser.newPage();

                const userAgent = this.getRandomUserAgent();
                await page.setUserAgent(userAgent);
                console.log(`  User-Agent: ${userAgent.substring(0, 50)}...`);

                const viewport = this.getRandomViewport();
                await page.setViewport(viewport);
                console.log(`  Viewport: ${viewport.width}x${viewport.height}`);

                await page.evaluateOnNewDocument(() => {
                    Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
                    Object.defineProperty(navigator, 'languages', { get: () => ['en-US', 'en'] });
                    window.chrome = { runtime: {} };
                });

                await page.setDefaultNavigationTimeout(60000);
                await page.setDefaultTimeout(30000);
                await this.loadCookies(page, platform);

                let handler;
                switch (platform.toLowerCase()) {
                    case 'copilot':
                        handler = new CopilotHandler(page);
                        break;
                    case 'grok':
                        handler = new GrokHandler(page);
                        break;
                    case 'gemini':
                        handler = new GeminiHandler(page);
                        break;
                    case 'claude':
                        handler = new ClaudeBrowserHandler(page);
                        break;
                    case 'chatgpt':
                    case 'gpt':
                        handler = new ChatGPTBrowserHandler(page);
                        break;
                    default:
                        console.log(`Unknown platform: ${platform}`);
                        continue;
                }

                try {
                    await handler.initialize();
                    this.handlers[platform.toLowerCase()] = handler;
                    await this.saveCookies(page, platform);
                    console.log(`✓ ${platform} initialized`);
                } catch (error) {
                    console.log(`⚠️ Failed to initialize ${platform}: ${error.message}`);
                }
            }

            // Initialize OpenWebUI instances
            for (const platform of openwebuiPlatforms) {
                // Parse: "openwebui:zeph", "zeph", etc.
                let label, url;
                if (platform.includes(':')) {
                    const parts = platform.split(':');
                    label = parts[1].toLowerCase();
                    url = OPENWEBUI_INSTANCES[label] || parts[1]; // label or URL
                } else {
                    label = platform.toLowerCase();
                    url = OPENWEBUI_INSTANCES[label];
                }

                if (!url) {
                    console.log(`⚠️ Unknown OpenWebUI instance: ${platform}`);
                    continue;
                }

                console.log(`\nInitializing ${label} (OpenWebUI)...`);
                console.log(`  URL: ${url}`);

                const page = await this.browser.newPage();

                const userAgent = this.getRandomUserAgent();
                await page.setUserAgent(userAgent);

                const viewport = this.getRandomViewport();
                await page.setViewport(viewport);

                await page.evaluateOnNewDocument(() => {
                    Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
                    Object.defineProperty(navigator, 'languages', { get: () => ['en-US', 'en'] });
                    window.chrome = { runtime: {} };
                });

                await page.setDefaultNavigationTimeout(60000);
                await page.setDefaultTimeout(30000);
                await this.loadCookies(page, label);

                try {
                    const handler = new OpenWebUIHandler(page, url, label);
                    await handler.initialize();
                    this.handlers[label] = handler;
                    await this.saveCookies(page, label);
                    console.log(`✓ ${label} initialized`);
                } catch (error) {
                    console.log(`⚠️ Failed to initialize ${label}: ${error.message}`);
                }
            }
        }

        this.initialized = true;
        console.log('\n════════════════════════════════════════════════════');
        console.log('All platforms initialized!');
        console.log(`Active: ${Object.keys(this.handlers).join(', ')}`);
        console.log('════════════════════════════════════════════════════\n');
    }

    async sendMessage(platform, message, timeout = 90000) {
        const handler = this.handlers[platform.toLowerCase()];
        if (!handler) {
            throw new Error(`Platform "${platform}" not initialized`);
        }

        // Check if this is an API handler (no real page)
        const isApiHandler = handler.type === 'api';

        if (!isApiHandler) {
            // For browser handlers, check if browser is still connected
            if (!this.isBrowserConnected()) {
                throw new Error('Browser disconnected. Please reinitialize platforms.');
            }

            try {
                await handler.page.bringToFront();
                // Small delay to ensure page is fully active
                await new Promise(resolve => setTimeout(resolve, 300));
            } catch (e) {
                throw new Error('Browser page closed. Please reinitialize platforms.');
            }
        }

        // For API handlers, set group participants for context
        if (isApiHandler && handler.groupParticipants !== undefined) {
            handler.groupParticipants = Object.keys(this.handlers);
        }

        await handler.sendMessage(message);
        const response = await handler.waitForResponse('', timeout);

        // Save cookies after interaction (only for browser handlers)
        if (!isApiHandler) {
            await this.saveCookies(handler.page, platform);
        }

        return response;
    }

    async waitForResponse(platform, previousText = '', timeout = 90000) {
        const handler = this.handlers[platform.toLowerCase()];
        if (!handler) {
            throw new Error(`Platform "${platform}" not initialized`);
        }

        await handler.page.bringToFront();
        return await handler.waitForResponse(previousText, timeout);
    }

    async reloadPlatform(platform) {
        const handler = this.handlers[platform.toLowerCase()];
        if (!handler) {
            throw new Error(`Platform "${platform}" not initialized`);
        }

        await handler.page.reload({ waitUntil: 'domcontentloaded' });
        console.log(`✓ ${platform} reloaded`);
    }

    hasPlatform(platform) {
        return platform.toLowerCase() in this.handlers;
    }

    isInitialized() {
        return this.initialized;
    }

    getActivePlatforms() {
        return Object.keys(this.handlers);
    }

    getPlatformStatus() {
        const status = {};
        for (const [name, handler] of Object.entries(this.handlers)) {
            status[name] = {
                initialized: true,
                url: handler.url
            };
        }
        return status;
    }

    // Start new chats on all platforms to clear conversation history
    async startNewChats() {
        console.log('\n════════════════════════════════════════════════════');
        console.log('Starting new chats on all platforms...');
        console.log('════════════════════════════════════════════════════\n');

        const results = {};

        for (const [platform, handler] of Object.entries(this.handlers)) {
            try {
                // OpenWebUI instances have startNewChat method
                if (handler.startNewChat) {
                    await handler.startNewChat();
                    results[platform] = 'new chat started';
                }
                // For browser-based platforms without explicit new chat, reload the page
                else if (handler.type !== 'api' && handler.page) {
                    await handler.page.reload({ waitUntil: 'domcontentloaded' });
                    await new Promise(resolve => setTimeout(resolve, 1000));
                    results[platform] = 'page reloaded';
                }
                // API platforms - clear context
                else if (handler.type === 'api') {
                    // Clear the context manager data for this platform
                    this.contextManager.clearContext(platform);
                    results[platform] = 'context cleared';
                }
            } catch (e) {
                console.log(`⚠️ Could not start new chat for ${platform}: ${e.message}`);
                results[platform] = `error: ${e.message}`;
            }
        }

        console.log('New chat results:', results);
        return results;
    }

    async shutdown() {
        if (this.isShuttingDown) {
            console.log('Already shutting down...');
            return;
        }
        this.isShuttingDown = true;

        // Save all cookies before closing (only for browser handlers)
        for (const [platform, handler] of Object.entries(this.handlers)) {
            if (handler.type !== 'api' && handler.page) {
                try {
                    await this.saveCookies(handler.page, platform);
                } catch (e) {
                    // Page might already be closed
                }
            }
        }

        if (this.browser) {
            try {
                await this.browser.close();
            } catch (e) {
                // Browser might already be closed
            }
            this.browser = null;
        }

        this.handlers = {};
        this.initialized = false;
        this.isShuttingDown = false;
        console.log('Browser closed');
    }
}

module.exports = BrowserManager;
