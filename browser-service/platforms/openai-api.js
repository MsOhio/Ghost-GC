const OpenAI = require('openai');

// Sanitize text to replace problematic Unicode characters (NVIDIA API requirement)
function sanitizeTextForNvidia(text) {
    if (!text) return '';
    return String(text)
        .replace(/[\u2018\u2019\u201A\u201B]/g, "'")   // All smart single quotes
        .replace(/[\u201C\u201D\u201E\u201F]/g, '"')   // All smart double quotes
        .replace(/[\u2014\u2015]/g, '--')              // Em-dash variants
        .replace(/[\u2013\u2012]/g, '-')               // En-dash variants
        .replace(/[\u2026]/g, '...')                   // Ellipsis
        .replace(/[\u00A0\u202F\u2007]/g, ' ')         // Non-breaking spaces
        .replace(/[\u2022\u2023\u2043]/g, '-')         // Bullets to dash
        .replace(/[\u00AB\u00BB]/g, '"')               // Guillemets to quotes
        .replace(/[^\x00-\x7F]/g, '');                 // Remove ALL remaining non-ASCII
}

class OpenAIAPIHandler {
    constructor(apiKey, model = 'gpt-4o', baseURL = null, label = null, contextManager = null) {
        this.type = 'api';
        this.model = model;
        this.contextManager = contextManager;
        this.groupParticipants = []; // Set by browser-manager when in group chat

        // Support OpenRouter or other OpenAI-compatible APIs
        const isNvidia = baseURL && baseURL.includes('nvidia');

        // Sanitize API key for Nvidia (shouldn't have unicode, but just in case)
        const sanitizedApiKey = isNvidia ? sanitizeTextForNvidia(apiKey) : apiKey;

        const config = {
            apiKey: sanitizedApiKey,
            // Disable default headers that might contain unicode
            defaultHeaders: isNvidia ? {
                'User-Agent': 'GhostCommunicator/1.0'
            } : undefined
        };

        if (baseURL) {
            config.baseURL = baseURL;
            this.providerName = 'openrouter';
            this.url = baseURL;
        } else {
            this.providerName = 'openai';
            this.url = 'https://api.openai.com';
        }

        // Label for this instance (allows multiple instances of same provider)
        this.label = label || this.providerName;
        this.name = this.label;

        this.client = new OpenAI(config);

        // Load persistent context if contextManager provided
        if (this.contextManager) {
            const data = this.contextManager.loadParticipant(this.label);
            if (data.provider === 'unknown') {
                // Update with actual provider info
                this.contextManager.updateParticipant(this.label, {
                    provider: this.providerName,
                    model: this.model
                });
            }
        }
    }

    async initialize() {
        console.log(`Loading ${this.name}...`);
        console.log(`  Provider: ${this.providerName}`);
        console.log(`  Model: ${this.model}`);

        if (this.contextManager) {
            const data = this.contextManager.loadParticipant(this.label);
            console.log(`  Persistent context: ${data.context.length} messages`);
        }

        console.log(`✓ ${this.name} ready`);
    }

    async sendMessage(message) {
        // For NVIDIA, sanitize the message before saving
        let messageToSave = message;
        if (this.url && this.url.includes('nvidia')) {
            messageToSave = sanitizeTextForNvidia(message);
        }

        // Save to persistent context
        if (this.contextManager) {
            this.contextManager.addMessage(this.label, 'user', messageToSave);
        }
    }

    async waitForResponse(previousText = '', timeout = 60000) {
        const isNvidia = this.url && this.url.includes('nvidia');

        try {
            // Get messages from persistent context or empty array
            let messages = [];

            if (this.contextManager) {
                // Pass group participants for context injection
                messages = this.contextManager.getContextForAPI(this.label, 50, this.groupParticipants);
            }

            // NVIDIA API has issues with Unicode characters, sanitize ALL string fields
            if (isNvidia) {
                console.log(`[NVIDIA] Sanitizing ${messages.length} messages for API call...`);
                messages = messages.map(msg => ({
                    role: sanitizeTextForNvidia(msg.role),
                    content: sanitizeTextForNvidia(msg.content)
                }));
            }

            // Also sanitize the model name just in case
            let modelToUse = this.model;
            if (isNvidia) {
                modelToUse = sanitizeTextForNvidia(this.model);
                console.log(`[NVIDIA] Using model: ${modelToUse}`);
            }

            // Build request options
            const requestOptions = {
                model: modelToUse,
                messages: messages,
                max_tokens: 4096
            };

            // Add temperature for more consistent responses from NVIDIA
            if (isNvidia) {
                requestOptions.temperature = 0.7;
                requestOptions.top_p = 0.9;
            }

            console.log(`[${this.name}] Sending request to ${this.url || 'OpenAI'}...`);
            const response = await this.client.chat.completions.create(requestOptions);

            const responseText = response.choices[0]?.message?.content || '';

            if (!responseText) {
                console.warn(`${this.name}: Empty response received`);
                if (isNvidia) {
                    console.warn(`[NVIDIA] Response object:`, JSON.stringify(response, null, 2).substring(0, 500));
                }
                return `[No response from ${this.name}]`;
            }

            console.log(`[${this.name}] Received ${responseText.length} chars`);

            // Save assistant response to persistent context
            if (this.contextManager) {
                this.contextManager.addMessage(this.label, 'assistant', responseText);
            }

            return responseText;
        } catch (error) {
            console.error(`${this.name} API error: ${error.message}`);

            // Enhanced error logging for NVIDIA
            if (isNvidia) {
                console.error(`[NVIDIA] Full error details:`);
                console.error(`  URL: ${this.url}`);
                console.error(`  Model: ${this.model}`);
                if (error.response) {
                    console.error(`  Status: ${error.response.status}`);
                    console.error(`  Data: ${JSON.stringify(error.response.data || {}).substring(0, 500)}`);
                }
                if (error.code) {
                    console.error(`  Error code: ${error.code}`);
                }
            }

            throw error;
        }
    }

    // Clear conversation but keep personality/observations
    clearHistory() {
        if (this.contextManager) {
            this.contextManager.clearContext(this.label);
        }
    }

    // Get full participant data
    getParticipantData() {
        if (this.contextManager) {
            return this.contextManager.loadParticipant(this.label);
        }
        return null;
    }

    // Add an observation (for standby mode)
    addObservation(conversationContext, note) {
        if (this.contextManager) {
            this.contextManager.addObservation(this.label, conversationContext, note);
        }
    }

    // Update personality
    setPersonality(personality) {
        if (this.contextManager) {
            this.contextManager.updateParticipant(this.label, { personality });
        }
    }

    // Set system prompt
    setSystemPrompt(prompt) {
        if (this.contextManager) {
            this.contextManager.updateParticipant(this.label, { systemPrompt: prompt });
        }
    }

    get page() {
        return {
            bringToFront: async () => {},
            cookies: async () => []
        };
    }
}

module.exports = OpenAIAPIHandler;
