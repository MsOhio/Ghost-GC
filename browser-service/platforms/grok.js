const BaseHandler = require('./base-handler');

class GrokHandler extends BaseHandler {
    constructor(page) {
        super(page, {
            name: 'Grok',
            url: 'https://grok.com/',
            selectors: {
                input: [
                    'div[contenteditable="true"][translate="no"]',
                    'div[contenteditable="true"][class*="ProseMirror"]',
                    'div.ProseMirror',
                    'div[contenteditable="true"][spellcheck="false"]',
                    'div[contenteditable="true"]',
                    'textarea[placeholder*="What do you want to know"]',
                    'textarea[data-testid="textBox"]',
                    'textarea',
                    'input[type="text"]'
                ],
                sendButton: [
                    'button[data-testid="send-button"]',
                    'button[aria-label="Send"]',
                    'button[aria-label="Send message"]',
                    'button[type="submit"]'
                ],
                response: [
                    // Grok-specific response containers
                    'div[data-message-id] div[class*="prose"]',
                    'div[data-message-id] div[class*="markdown"]',
                    'div[class*="message-content"] div[class*="prose"]',
                    'div[class*="assistant"] div[class*="prose"]',
                    'div[role="article"] div[class*="prose"]',
                    'div[class*="prose"]',
                    'div[class*="markdown"]'
                ]
            },
            timeouts: {
                response: 90000,  // Grok can be slow
                poll: 2000,       // Increased from 1.5s for stability
                stabilityChecks: 3 // More checks for Grok
            }
        });
    }

    // Filter out garbage responses
    isValidResponse(text) {
        if (!text || text.length < 20) return false;

        const invalidPatterns = [
            /^\s*\{[\s\S]*\}\s*$/,              // Pure JSON objects
            /^\s*\[[\s\S]*\]\s*$/,              // Pure JSON arrays
            /^[a-z_]+\s*:/i,                     // Field names like "action_hash:"
            /^(null|undefined|true|false)$/i,
            /^(Send|Copy|Share|Edit|Like|Dislike)$/i,
            /^(Loading|Generating|Thinking)\.{0,3}$/i,
        ];

        for (const pattern of invalidPatterns) {
            if (pattern.test(text.trim())) return false;
        }

        // If it looks like mostly JSON/code structure, skip
        const jsonChars = (text.match(/[{}\[\]":,]/g) || []).length;
        const totalChars = text.length;
        if (jsonChars / totalChars > 0.3) return false;

        return true;
    }

    async extractResponse() {
        for (const selector of this.selectors.response) {
            try {
                const elements = await this.page.$$(selector);
                if (elements && elements.length > 0) {
                    // Filter out input elements and invalid responses
                    const validResponses = [];

                    for (const el of elements) {
                        const isInput = await el.evaluate(e =>
                            e.contentEditable === 'true' ||
                            e.tagName.toLowerCase() === 'textarea' ||
                            e.className.includes('input') ||
                            e.closest('[contenteditable="true"]')
                        );

                        if (!isInput) {
                            const text = await el.evaluate(e =>
                                e.innerText?.trim() || e.textContent?.trim() || ''
                            );

                            if (this.isValidResponse(text)) {
                                validResponses.push({ el, text });
                            }
                        }
                    }

                    if (validResponses.length > 0) {
                        // Return the last valid response
                        return validResponses[validResponses.length - 1].text;
                    }
                }
            } catch (e) {
                continue;
            }
        }
        return '';
    }

    async sendMessage(message) {
        console.log(`Sending to ${this.name}...`);

        for (const selector of this.selectors.input) {
            try {
                await this.page.waitForSelector(selector, { timeout: 3000 });
                await this.page.click(selector);
                await this.page.focus(selector);

                // Clear existing content
                await this.page.keyboard.down('Control');
                await this.page.keyboard.press('a');
                await this.page.keyboard.up('Control');
                await this.page.keyboard.press('Delete');

                // Paste via clipboard
                await this.page.evaluate(async (text) => {
                    await navigator.clipboard.writeText(text);
                }, message);

                await this.page.keyboard.down('Control');
                await this.page.keyboard.press('v');
                await this.page.keyboard.up('Control');

                await this.delay(1000); // Grok needs a moment

                // Try send button first
                let sent = false;
                for (const btnSelector of this.selectors.sendButton) {
                    try {
                        const button = await this.page.$(btnSelector);
                        if (button) {
                            await button.click();
                            sent = true;
                            console.log(`✓ ${this.name} message sent (button)`);
                            break;
                        }
                    } catch (e) {
                        continue;
                    }
                }

                if (!sent) {
                    await this.page.keyboard.press('Enter');
                    console.log(`✓ ${this.name} message sent (Enter)`);
                }

                return true;
            } catch (err) {
                continue;
            }
        }

        throw new Error(`Could not find input field for ${this.name}`);
    }
}

module.exports = GrokHandler;
