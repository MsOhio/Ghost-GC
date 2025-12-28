const BaseHandler = require('./base-handler');

class GeminiHandler extends BaseHandler {
    constructor(page) {
        super(page, {
            name: 'Gemini',
            url: 'https://gemini.google.com/',
            selectors: {
                input: [
                    'div.ql-editor[contenteditable="true"]',
                    'div[contenteditable="true"][data-placeholder*="Enter a prompt"]',
                    'div[contenteditable="true"][aria-label*="Enter a prompt"]',
                    'rich-textarea div[contenteditable="true"]',
                    'textarea[placeholder*="Gemini"]',
                    'div[contenteditable="true"]',
                    'input[type="text"]'
                ],
                sendButton: [
                    'button[aria-label="Send message"]',
                    'button[aria-label="Submit"]',
                    'button[data-testid="send-button"]',
                    'button.send-button',
                    'button[type="submit"]'
                ],
                response: [
                    // Most specific selectors first - Gemini's actual response containers
                    'model-response message-content .markdown-main-panel',
                    'model-response message-content .markdown',
                    'model-response .response-container-content',
                    'model-response message-content',
                    '.response-content .markdown',
                    '.model-response-text .markdown',
                    '.model-response-text',
                    // Fallback to data attribute selectors
                    '[data-message-id] .markdown',
                    'div[data-response-index] .markdown',
                    'div[data-response-index]'
                ]
            },
            timeouts: {
                response: 60000,
                poll: 2000,
                stabilityChecks: 2
            }
        });
    }

    // Filter out UI elements and garbage text
    isValidResponse(text) {
        if (!text || text.length < 20) return false;

        // Filter out things that look like UI elements or internal Google stuff
        const invalidPatterns = [
            /^[a-z_]+$/i,                    // Single word field names like "model" or "response_text"
            /^[{}\[\]]+$/,                   // Just brackets
            /^\s*"[a-z_]+"\s*:/i,            // JSON field names like "field_name":
            /^(null|undefined|true|false)$/i, // JS primitives
            /^model-response$/i,              // Tag names
            /^message-content$/i,
            /^Gemini\s*$/i,                   // Just the brand name
            /^(Send|Copy|Share|Edit|Good|Bad|Like|Dislike)$/i, // Button labels
            /^\d+\s*(tokens?|characters?|words?)$/i,  // Token counts
            /^•{2,}/,                         // Bullet patterns
            /^(Loading|Generating|Thinking)\.{0,3}$/i,
        ];

        for (const pattern of invalidPatterns) {
            if (pattern.test(text.trim())) return false;
        }

        // If text is mostly special characters or whitespace, skip it
        const alphanumericRatio = (text.match(/[a-zA-Z0-9]/g) || []).length / text.length;
        if (alphanumericRatio < 0.3) return false;

        return true;
    }

    async extractResponse() {
        for (const selector of this.selectors.response) {
            try {
                const elements = await this.page.$$(selector);
                if (elements && elements.length > 0) {
                    // Filter valid response elements
                    const validResponses = [];

                    for (const el of elements) {
                        const text = await el.evaluate(e => {
                            // Get innerText preferably, which respects display:none etc.
                            let content = e.innerText?.trim() || e.textContent?.trim() || '';
                            return content;
                        });

                        if (this.isValidResponse(text)) {
                            validResponses.push({ el, text });
                        }
                    }

                    if (validResponses.length > 0) {
                        // Get the last valid response (most recent)
                        const lastResponse = validResponses[validResponses.length - 1];

                        // Extract text with proper code block handling
                        const text = await lastResponse.el.evaluate(el => {
                            let content = '';

                            // Handle code blocks specially
                            const codeBlocks = el.querySelectorAll('pre code, pre');
                            if (codeBlocks.length > 0) {
                                // Collect all text content, marking code blocks
                                const walker = document.createTreeWalker(
                                    el,
                                    NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
                                    null,
                                    false
                                );

                                let node;
                                while ((node = walker.nextNode())) {
                                    if (node.nodeType === Node.TEXT_NODE) {
                                        content += node.textContent;
                                    } else if (node.nodeName === 'BR') {
                                        content += '\n';
                                    } else if (node.nodeName === 'P' || node.nodeName === 'DIV') {
                                        content += '\n';
                                    }
                                }
                            } else {
                                content = el.innerText?.trim() || el.textContent?.trim() || '';
                            }

                            return content.trim();
                        });

                        if (text && text.length > 20) {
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

                await this.delay(500);

                // Gemini usually sends with Enter
                await this.page.keyboard.press('Enter');
                console.log(`✓ ${this.name} message sent`);

                return true;
            } catch (err) {
                continue;
            }
        }

        throw new Error(`Could not find input field for ${this.name}`);
    }
}

module.exports = GeminiHandler;
