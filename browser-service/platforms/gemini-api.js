const { GoogleGenerativeAI } = require('@google/generative-ai');

class GeminiAPIHandler {
    constructor(apiKey, model = 'gemini-2.0-flash-exp') {
        this.name = 'Gemini (API)';
        this.type = 'api';
        this.url = 'https://generativelanguage.googleapis.com';
        this.model = model;
        this.genAI = new GoogleGenerativeAI(apiKey);
        this.chat = null;
        this.conversationHistory = [];
    }

    async initialize() {
        console.log(`Loading ${this.name}...`);
        console.log(`  Model: ${this.model}`);

        const generativeModel = this.genAI.getGenerativeModel({ model: this.model });
        this.chat = generativeModel.startChat({
            history: []
        });

        console.log(`✓ ${this.name} ready`);
    }

    async sendMessage(message) {
        this.lastMessage = message;
    }

    async waitForResponse(previousText = '', timeout = 60000) {
        try {
            const result = await this.chat.sendMessage(this.lastMessage);
            const response = await result.response;
            const responseText = response.text();

            return responseText;
        } catch (error) {
            console.error(`Gemini API error: ${error.message}`);
            throw error;
        }
    }

    clearHistory() {
        const generativeModel = this.genAI.getGenerativeModel({ model: this.model });
        this.chat = generativeModel.startChat({
            history: []
        });
    }

    get page() {
        return {
            bringToFront: async () => {},
            cookies: async () => []
        };
    }
}

module.exports = GeminiAPIHandler;
