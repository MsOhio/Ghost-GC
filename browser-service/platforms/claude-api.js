const Anthropic = require('@anthropic-ai/sdk');

class ClaudeAPIHandler {
    constructor(apiKey, model = 'claude-sonnet-4-20250514') {
        this.name = 'Claude (API)';
        this.type = 'api';
        this.url = 'https://api.anthropic.com';
        this.model = model;
        this.client = new Anthropic({ apiKey });
        this.conversationHistory = [];
    }

    async initialize() {
        // Test the connection
        console.log(`Loading ${this.name}...`);
        console.log(`  Model: ${this.model}`);
        console.log(`✓ ${this.name} ready`);
    }

    async sendMessage(message) {
        // Add to history
        this.conversationHistory.push({
            role: 'user',
            content: message
        });
    }

    async waitForResponse(previousText = '', timeout = 60000) {
        try {
            const response = await this.client.messages.create({
                model: this.model,
                max_tokens: 4096,
                messages: this.conversationHistory
            });

            const responseText = response.content[0].text;

            // Add assistant response to history
            this.conversationHistory.push({
                role: 'assistant',
                content: responseText
            });

            return responseText;
        } catch (error) {
            console.error(`Claude API error: ${error.message}`);
            throw error;
        }
    }

    clearHistory() {
        this.conversationHistory = [];
    }

    // Dummy page object for compatibility
    get page() {
        return {
            bringToFront: async () => {},
            cookies: async () => []
        };
    }
}

module.exports = ClaudeAPIHandler;
