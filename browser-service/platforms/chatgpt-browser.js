const BaseHandler = require('./base-handler');

/**
 * ChatGPT Browser Handler - Automates chat.openai.com web interface
 *
 * This handler provides browser-based automation for ChatGPT,
 * allowing interaction through the web UI instead of the API.
 */
class ChatGPTBrowserHandler extends BaseHandler {
    constructor(page) {
        super(page, {
            name: 'ChatGPT',
            url: 'https://chatgpt.com/',
            selectors: {
                input: [
                    // ChatGPT's main input selectors (2024/2025 UI)
                    '#prompt-textarea',
                    'div#prompt-textarea',
                    'div[id="prompt-textarea"]',
                    'div[contenteditable="true"][data-id="root"]',
                    'div.ProseMirror[contenteditable="true"]',
                    // Fallback selectors
                    'textarea[data-id="root"]',
                    'textarea[placeholder*="Message"]',
                    'div[contenteditable="true"]',
                    'textarea'
                ],
                sendButton: [
                    // ChatGPT's send button (2024/2025 UI)
                    'button[data-testid="send-button"]',
                    'button[aria-label="Send prompt"]',
                    'button[aria-label="Send message"]',
                    'button[aria-label="Send"]',
                    'form button[type="submit"]',
                    'button[type="submit"]'
                ],
                response: [
                    // ChatGPT's response containers (2024/2025 UI)
                    'div[data-message-author-role="assistant"] div.markdown',
                    'div[data-message-author-role="assistant"]',
                    // Article/message approach
                    'article[data-testid*="conversation-turn"] div.markdown',
                    // Agent turn
                    'div.agent-turn div.markdown',
                    // Generic markdown
                    'div.markdown.prose',
                    'div.markdown:not([contenteditable])'
                ],
                thinkingIndicator: [
                    'div[class*="result-streaming"]',
                    'div[class*="streaming"]',
                    'button[aria-label="Stop generating"]',
                    'span.cursor'
                ]
            },
            timeouts: {
                response: 120000,
                poll: 2500,
                stabilityChecks: 3
            }
        });
    }

    // Check if ChatGPT is still generating a response
    async isStreaming() {
        try {
            const isLoading = await this.page.evaluate(() => {
                // Check for streaming class
                const streaming = document.querySelector('div[class*="result-streaming"]');
                if (streaming) return true;

                // Check for stop button (indicates generation in progress)
                const stopBtn = document.querySelector('button[aria-label="Stop generating"]');
                if (stopBtn) return true;

                // Check for cursor/typing indicator
                const cursor = document.querySelector('span.cursor');
                if (cursor) return true;

                return false;
            });
            return isLoading;
        } catch (e) {
            return false;
        }
    }

    // Filter out UI elements and invalid responses
    isValidResponse(text) {
        if (!text || text.length < 20) return false;

        const invalidPatterns = [
            /^ChatGPT$/i,
            /^GPT-4o?$/i,
            /^(Send|Copy|Share|Edit|Good|Bad|Like|Dislike|Regenerate|Continue)$/i,
            /^(Loading|Generating|Thinking)\.{0,3}$/i,
            /^\s*\{[\s\S]*\}\s*$/,  // Pure JSON
            /^[a-z_]+$/i,           // Single word field names
            /^You$/i,               // User indicator
            /^Model$/i,             // Model indicator
        ];

        for (const pattern of invalidPatterns) {
            if (pattern.test(text.trim())) return false;
        }

        // Ensure reasonable alphanumeric content
        const alphanumericRatio = (text.match(/[a-zA-Z0-9]/g) || []).length / text.length;
        if (alphanumericRatio < 0.3) return false;

        return true;
    }

    async extractResponse() {
        // Try to get the last assistant message directly
        try {
            const response = await this.page.evaluate(() => {
                // Method 1: Look for assistant messages by data attribute
                const assistantMsgs = document.querySelectorAll('div[data-message-author-role="assistant"]');
                if (assistantMsgs.length > 0) {
                    const lastMsg = assistantMsgs[assistantMsgs.length - 1];
                    const markdown = lastMsg.querySelector('div.markdown');
                    if (markdown) {
                        return markdown.innerText?.trim() || '';
                    }
                    return lastMsg.innerText?.trim() || '';
                }

                // Method 2: Look for agent-turn divs
                const agentTurns = document.querySelectorAll('div.agent-turn');
                if (agentTurns.length > 0) {
                    const lastTurn = agentTurns[agentTurns.length - 1];
                    const markdown = lastTurn.querySelector('div.markdown');
                    if (markdown) {
                        return markdown.innerText?.trim() || '';
                    }
                }

                // Method 3: Look for conversation turns
                const turns = document.querySelectorAll('article[data-testid*="conversation-turn"]');
                if (turns.length > 0) {
                    // Get the last one that's from assistant
                    for (let i = turns.length - 1; i >= 0; i--) {
                        const turn = turns[i];
                        if (turn.querySelector('div[data-message-author-role="assistant"]')) {
                            const markdown = turn.querySelector('div.markdown');
                            if (markdown) {
                                return markdown.innerText?.trim() || '';
                            }
                        }
                    }
                }

                // Method 4: Generic markdown blocks
                const markdowns = document.querySelectorAll('div.markdown.prose, div.markdown:not([contenteditable])');
                const validBlocks = [];
                for (const md of markdowns) {
                    if (!md.closest('[contenteditable="true"]') && !md.closest('form')) {
                        const text = md.innerText?.trim() || '';
                        if (text.length > 20 && !text.startsWith('[GROUP CHAT')) {
                            validBlocks.push(text);
                        }
                    }
                }
                if (validBlocks.length > 0) {
                    return validBlocks[validBlocks.length - 1];
                }

                return '';
            });

            if (response && this.isValidResponse(response)) {
                return response;
            }
        } catch (e) {
            console.log(`ChatGPT extractResponse error: ${e.message}`);
        }

        // Fallback to selector-based approach
        for (const selector of this.selectors.response) {
            try {
                const elements = await this.page.$$(selector);
                if (elements && elements.length > 0) {
                    const validResponses = [];

                    for (const el of elements) {
                        const isInput = await el.evaluate(e =>
                            e.contentEditable === 'true' ||
                            e.tagName.toLowerCase() === 'textarea' ||
                            e.closest('[contenteditable="true"]') ||
                            e.closest('form')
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
                await this.page.waitForSelector(selector, { timeout: 5000 });
                await this.page.click(selector);
                await this.page.focus(selector);

                // Clear existing content
                await this.page.keyboard.down('Control');
                await this.page.keyboard.press('a');
                await this.page.keyboard.up('Control');
                await this.page.keyboard.press('Delete');

                // Short delay for UI to settle
                await this.delay(200);

                // Paste message via clipboard (most reliable for contenteditable)
                await this.page.evaluate(async (text) => {
                    await navigator.clipboard.writeText(text);
                }, message);

                await this.page.keyboard.down('Control');
                await this.page.keyboard.press('v');
                await this.page.keyboard.up('Control');

                await this.delay(500);

                // Try send button first
                let sent = false;
                for (const btnSelector of this.selectors.sendButton) {
                    try {
                        const button = await this.page.$(btnSelector);
                        if (button) {
                            // Check if button is enabled
                            const isDisabled = await button.evaluate(b =>
                                b.disabled || b.getAttribute('aria-disabled') === 'true'
                            );
                            if (!isDisabled) {
                                await button.click();
                                sent = true;
                                console.log(`✓ ${this.name} message sent (button: ${btnSelector})`);
                                break;
                            }
                        }
                    } catch (e) {
                        continue;
                    }
                }

                // Fall back to Enter if no button worked
                if (!sent) {
                    await this.page.keyboard.press('Enter');
                    console.log(`✓ ${this.name} message sent (Enter key)`);
                }

                return true;
            } catch (err) {
                continue;
            }
        }

        console.log(`❌ ${this.name} send failed: No input found`);
        throw new Error(`Could not find input field for ${this.name}`);
    }

    async waitForResponse(previousText = '', timeout = null) {
        const maxWait = timeout || this.timeouts.response;
        const pollInterval = this.timeouts.poll;
        const stabilityThreshold = this.timeouts.stabilityChecks;

        console.log(`Waiting for ${this.name} response (max ${maxWait / 1000}s)...`);

        const startTime = Date.now();
        let lastText = '';
        let stableCount = 0;
        let streamingCount = 0;

        while (Date.now() - startTime < maxWait) {
            try {
                // Check if still streaming
                if (await this.isStreaming()) {
                    console.log(`${this.name} is streaming...`);
                    streamingCount++;
                    stableCount = 0;
                    await this.delay(pollInterval);
                    continue;
                }

                let currentText = await this.extractResponse();

                // Skip if thinking indicator or very short
                if (this.isThinking(currentText)) {
                    console.log(`${this.name} is thinking...`);
                    await this.delay(pollInterval);
                    continue;
                }

                // Valid response check
                if (currentText && currentText !== previousText && currentText.length > 10) {
                    if (currentText === lastText) {
                        stableCount++;
                        console.log(`${this.name} text stable (${stableCount}/${stabilityThreshold}) - ${currentText.length} chars`);

                        if (stableCount >= stabilityThreshold) {
                            console.log(`✓ ${this.name} response complete`);
                            return currentText;
                        }
                    } else {
                        if (lastText.length > 0) {
                            console.log(`${this.name} still generating... (${currentText.length} chars)`);
                        } else {
                            console.log(`${this.name} started responding... (${currentText.length} chars)`);
                        }
                        lastText = currentText;
                        stableCount = 0;
                    }
                }

                await this.delay(pollInterval);
            } catch (error) {
                console.log(`${this.name} polling error: ${error.message}`);
                await this.delay(1000);
            }
        }

        // Timeout - return partial response if we have one
        if (lastText && lastText.length > 10) {
            console.log(`⚠️ ${this.name} timeout, returning partial response`);
            return lastText;
        }

        console.log(`⚠️ Timeout waiting for ${this.name} response`);
        return `[No response from ${this.name}]`;
    }
}

module.exports = ChatGPTBrowserHandler;
