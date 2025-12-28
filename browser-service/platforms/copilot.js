const BaseHandler = require('./base-handler');

class CopilotHandler extends BaseHandler {
    constructor(page) {
        super(page, {
            name: 'Copilot',
            url: 'https://copilot.microsoft.com/',
            selectors: {
                input: [
                    'textarea#userInput',
                    'textarea.user-input',
                    'textarea[placeholder*="What should we dive into today"]',
                    'textarea[name="user-input"]',
                    'textarea[aria-label*="Message"]',
                    'textarea[data-testid="composer-input"]',
                    'textarea[placeholder*="Message"]',
                    'textarea.font-ligatures-none',
                    'textarea',
                    'div[contenteditable="true"]'
                ],
                sendButton: [
                    'button[aria-label="Send message"]',
                    'button[aria-label="Submit"]',
                    'button[aria-label="Send"]',
                    'button.submit-button',
                    'button:has(svg[data-icon="send"])',
                    'button[type="submit"]'
                ],
                response: [
                    'div[data-content="ai-message"] div.text-message-content',
                    'div[data-content="ai-message"] > div > div',
                    'div.ac-textBlock:not(:has(button))',
                    'div[class*="message-group"] div[class*="text-message"]',
                    'div[class*="response-message-group"] div.prose',
                    'div[data-testid="message-content"]:not(:empty)',
                    '[role="article"] > div > div',
                    'div.message-content:not(:has(button))'
                ]
            },
            timeouts: {
                response: 60000,
                poll: 2000,
                stabilityChecks: 2
            }
        });
    }

    async extractResponse() {
        for (const selector of this.selectors.response) {
            try {
                const elements = await this.page.$$(selector);
                if (elements && elements.length > 0) {
                    // Filter out UI elements
                    const responseElements = [];
                    for (const el of elements) {
                        const text = await el.evaluate(e => e.textContent || '');
                        // Skip UI elements, navigation, very short responses
                        if (!text.match(/^(Microsoft\s+)?Copilot\s*$/i) &&
                            !text.match(/^3D Overview$/i) &&
                            !text.includes('Copilot said') &&
                            !text.includes('Quick response') &&
                            text.length > 50) {
                            responseElements.push(el);
                        }
                    }

                    if (responseElements.length > 0) {
                        const lastElement = responseElements[responseElements.length - 1];
                        const text = await lastElement.evaluate(el => {
                            // Get full text content - innerText preserves formatting
                            // and excludes hidden elements
                            return el.innerText?.trim() || el.textContent?.trim() || '';
                        });

                        if (text && text.length > 10) {
                            return text;
                        }
                    }
                }
            } catch (e) {
                continue;
            }
        }
        return '';
    }
}

module.exports = CopilotHandler;
