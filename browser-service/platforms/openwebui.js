const BaseHandler = require('./base-handler');

/**
 * Open WebUI Handler - For self-hosted Open WebUI instances
 * Supports custom subdomains like zeph.symboliccapital.net
 */
class OpenWebUIHandler extends BaseHandler {
    constructor(page, customUrl, label) {
        super(page, {
            name: label || 'OpenWebUI',
            url: customUrl,
            selectors: {
                input: [
                    // Open WebUI ProseMirror input (from DOM inspection)
                    'div#chat-input.tiptap.ProseMirror',
                    'div#chat-input',
                    'div.tiptap.ProseMirror[contenteditable="true"]',
                    // Fallbacks
                    'textarea#chat-textarea',
                    'textarea[placeholder*="Send a message"]',
                    'textarea[placeholder*="Message"]',
                    'div[contenteditable="true"]',
                    'textarea'
                ],
                sendButton: [
                    'button[type="submit"]',
                    'button[aria-label*="Send"]',
                    'button[aria-label*="send"]',
                    'button.bg-black',
                    'form button'
                ],
                response: [
                    // Open WebUI - response content container inside chat-assistant (from DOM inspection)
                    'div.chat-assistant div#response-content-container',
                    'div.chat-assistant #response-content-container',
                    // Fallbacks with markdown-prose class
                    'div.chat-assistant.markdown-prose',
                    'div.chat-assistant .prose'
                ],
                newChatButton: [
                    // OpenWebUI new chat button selectors
                    'button[aria-label="New Chat"]',
                    'a[href="/"][aria-label="New Chat"]',
                    'button:has(svg[data-icon="plus"])',
                    'a[href="/"]',
                    'button[title="New Chat"]'
                ]
            },
            timeouts: {
                response: 90000,
                poll: 2500,  // Slightly longer for self-hosted
                stabilityChecks: 3
            }
        });
        this.label = label;
    }

    // Start a new chat to clear previous conversation history
    async startNewChat() {
        console.log(`${this.name}: Starting new chat...`);

        // Method 1: Try to click the new chat button
        for (const selector of this.selectors.newChatButton) {
            try {
                const button = await this.page.$(selector);
                if (button) {
                    await button.click();
                    await this.delay(1000);
                    console.log(`✓ ${this.name}: New chat started via button`);
                    return true;
                }
            } catch (e) {
                continue;
            }
        }

        // Method 2: Navigate directly to base URL (clears chat)
        try {
            await this.page.goto(this.url, { waitUntil: 'domcontentloaded' });
            await this.delay(1500);
            console.log(`✓ ${this.name}: New chat started via navigation`);
            return true;
        } catch (e) {
            console.log(`⚠️ ${this.name}: Could not start new chat: ${e.message}`);
            return false;
        }
    }

    // Filter out UI elements
    isValidResponse(text) {
        if (!text || text.length < 10) return false;

        const invalidPatterns = [
            /^(Send|Copy|Edit|Regenerate|Delete)$/i,
            /^(Loading|Generating|Thinking)\.{0,3}$/i,
            /^\d+\s*(tokens?|characters?)$/i,
        ];

        for (const pattern of invalidPatterns) {
            if (pattern.test(text.trim())) return false;
        }

        return true;
    }

    async extractResponse() {
        // Primary method: Use precise selector from DOM inspection
        // OpenWebUI structure: div.chat-assistant > div#response-content-container > div > p
        try {
            const response = await this.page.evaluate(() => {
                // Get all assistant message containers
                const assistantContainers = document.querySelectorAll('div.chat-assistant');
                if (assistantContainers.length === 0) return '';

                // Get the last assistant message
                const lastAssistant = assistantContainers[assistantContainers.length - 1];

                // Find the response content container inside it
                const responseContainer = lastAssistant.querySelector('#response-content-container') ||
                                         lastAssistant.querySelector('div#response-content-container');

                if (responseContainer) {
                    return responseContainer.innerText?.trim() || '';
                }

                // Fallback: try to get prose content directly from assistant container
                const prose = lastAssistant.querySelector('.prose') ||
                             lastAssistant.querySelector('.markdown-prose');
                if (prose) {
                    return prose.innerText?.trim() || '';
                }

                return '';
            });

            if (response && this.isValidResponse(response)) {
                console.log(`${this.name}: Found response via primary selector (${response.length} chars)`);
                return response;
            }
        } catch (e) {
            console.log(`${this.name}: Primary extraction failed: ${e.message}`);
        }

        // Secondary: Try configured selectors
        for (const selector of this.selectors.response) {
            try {
                const elements = await this.page.$$(selector);
                if (elements && elements.length > 0) {
                    const validResponses = [];

                    for (const el of elements) {
                        const text = await el.evaluate(e =>
                            e.innerText?.trim() || e.textContent?.trim() || ''
                        );

                        if (this.isValidResponse(text)) {
                            validResponses.push({ el, text });
                        }
                    }

                    if (validResponses.length > 0) {
                        const lastResponse = validResponses[validResponses.length - 1];
                        console.log(`${this.name}: Found response via selector ${selector}`);
                        return lastResponse.text;
                    }
                }
            } catch (e) {
                continue;
            }
        }

        // Last resort fallback
        try {
            const fallbackText = await this.page.evaluate(() => {
                // Look for any assistant-like containers
                const assistantMessages = document.querySelectorAll(
                    'div.chat-assistant, ' +
                    '[class*="assistant"]:not([class*="user"]), ' +
                    '[data-role="assistant"]'
                );

                if (assistantMessages.length > 0) {
                    const lastAssistant = assistantMessages[assistantMessages.length - 1];
                    // Try to find the actual content, not the header
                    const content = lastAssistant.querySelector('#response-content-container') ||
                                   lastAssistant.querySelector('.prose') ||
                                   lastAssistant;
                    const text = content.innerText?.trim() || '';
                    if (text.length > 20) {
                        return text;
                    }
                }

                return '';
            });

            if (fallbackText && fallbackText.length > 20) {
                console.log(`${this.name}: Found response via fallback (${fallbackText.length} chars)`);
                return fallbackText;
            }
        } catch (e) {
            console.log(`${this.name}: Fallback extraction failed: ${e.message}`);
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

                // Type or paste message
                await this.page.evaluate(async (text) => {
                    await navigator.clipboard.writeText(text);
                }, message);

                await this.page.keyboard.down('Control');
                await this.page.keyboard.press('v');
                await this.page.keyboard.up('Control');

                await this.delay(300);

                // Try send button first, then Enter
                let sent = false;
                for (const btnSelector of this.selectors.sendButton) {
                    try {
                        const button = await this.page.$(btnSelector);
                        if (button) {
                            await button.click();
                            sent = true;
                            break;
                        }
                    } catch (e) {
                        continue;
                    }
                }

                if (!sent) {
                    await this.page.keyboard.press('Enter');
                }

                console.log(`✓ ${this.name} message sent`);
                return true;
            } catch (err) {
                continue;
            }
        }

        throw new Error(`Could not find input field for ${this.name}`);
    }

    // Count assistant message containers in the page
    async getResponseCount() {
        try {
            return await this.page.evaluate(() => {
                const containers = document.querySelectorAll('div.chat-assistant');
                return containers.length;
            });
        } catch (e) {
            return 0;
        }
    }

    // Scroll to ensure the latest response is visible
    async scrollToLatestResponse() {
        try {
            await this.page.evaluate(() => {
                const containers = document.querySelectorAll('div.chat-assistant');
                if (containers.length > 0) {
                    const last = containers[containers.length - 1];
                    last.scrollIntoView({ behavior: 'instant', block: 'end' });
                }
                // Also scroll the main chat container to bottom
                const chatContainer = document.querySelector('[class*="overflow-y-auto"]') ||
                                     document.querySelector('main') ||
                                     document.body;
                if (chatContainer) {
                    chatContainer.scrollTop = chatContainer.scrollHeight;
                }
            });
        } catch (e) {
            // Ignore scroll errors
        }
    }

    // Check if OpenWebUI is still generating a response
    async isStreaming() {
        try {
            return await this.page.evaluate(() => {
                // Look for loading indicators
                const spinner = document.querySelector('[class*="animate-spin"]');
                if (spinner) return true;

                // Look for stop button (indicates streaming)
                const stopBtn = document.querySelector('button[aria-label*="Stop"]');
                if (stopBtn) return true;

                // Look for typing indicator
                const typing = document.querySelector('[class*="typing"]');
                if (typing) return true;

                return false;
            });
        } catch (e) {
            return false;
        }
    }

    async waitForResponse(previousText = '', timeout = null) {
        const maxWait = timeout || this.timeouts.response;
        const pollInterval = this.timeouts.poll;
        const stabilityThreshold = this.timeouts.stabilityChecks;

        console.log(`Waiting for ${this.name} response (max ${maxWait / 1000}s)...`);

        // Get the initial response count to detect when a NEW response appears
        const initialCount = await this.getResponseCount();
        console.log(`${this.name}: Initial response count: ${initialCount}`);

        const startTime = Date.now();
        let lastText = '';
        let stableCount = 0;
        let streamingCount = 0;
        let newResponseDetected = false;

        while (Date.now() - startTime < maxWait) {
            try {
                // Check if still streaming
                if (await this.isStreaming()) {
                    console.log(`${this.name} is streaming...`);
                    streamingCount++;
                    stableCount = 0;
                    // Scroll to see latest content while streaming
                    await this.scrollToLatestResponse();
                    await this.delay(pollInterval);
                    continue;
                }

                // Check if a new response container appeared
                const currentCount = await this.getResponseCount();
                if (currentCount > initialCount && !newResponseDetected) {
                    newResponseDetected = true;
                    console.log(`${this.name}: New response detected (count: ${initialCount} -> ${currentCount})`);
                    // Scroll to ensure new response is visible
                    await this.scrollToLatestResponse();
                    await this.delay(500); // Let DOM settle
                }

                // Scroll to latest before extracting
                await this.scrollToLatestResponse();

                let currentText = await this.extractResponse();

                // Skip if very short (thinking indicator)
                if (!currentText || currentText.length < 10) {
                    console.log(`${this.name} is thinking...`);
                    await this.delay(pollInterval);
                    continue;
                }

                // Valid response check - must be different from previous
                if (currentText !== previousText) {
                    // Extra check: wait for new response container if we haven't seen one yet
                    if (!newResponseDetected && streamingCount === 0 && currentCount <= initialCount) {
                        console.log(`${this.name}: Text found but no new response container yet, waiting...`);
                        await this.delay(pollInterval);
                        continue;
                    }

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

module.exports = OpenWebUIHandler;
