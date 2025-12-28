const BaseHandler = require('./base-handler');

/**
 * Claude Browser Handler - Automates claude.ai web interface
 *
 * This handler provides browser-based automation for Claude,
 * allowing interaction through the web UI instead of the API.
 */
class ClaudeBrowserHandler extends BaseHandler {
    constructor(page) {
        super(page, {
            name: 'Claude',
            url: 'https://claude.ai/',
            selectors: {
                input: [
                    // Claude's ProseMirror editor (2024/2025 UI)
                    'div.ProseMirror[contenteditable="true"]',
                    'div[contenteditable="true"].ProseMirror',
                    'div[contenteditable="true"][translate="no"]',
                    // Fieldset textarea approach
                    'fieldset div[contenteditable="true"]',
                    'div[contenteditable="true"]',
                    'textarea'
                ],
                sendButton: [
                    // Claude's send button (arrow icon)
                    'button[aria-label="Send message"]',
                    'button[aria-label="Send Message"]',
                    'button[aria-label="Send"]',
                    'fieldset button[type="button"]',
                    'button[type="submit"]'
                ],
                response: [
                    // Claude's actual response containers (from DOM inspection)
                    // Primary: div.font-claude-response > div.standard-markdown > p.font-claude-response-body
                    'div.font-claude-response p.font-claude-response-body',
                    'div.font-claude-response .standard-markdown',
                    'div.font-claude-response',
                    // Alternative response selectors
                    'p.font-claude-response-body',
                    'div.standard-markdown',
                    // Legacy/fallback selectors
                    'div[class*="font-claude-message"]',
                    'div[class*="claude-message"]',
                    'div.grid div.prose',
                    'div[data-testid="message-content"]',
                    'div.prose:not([contenteditable="true"])',
                    'div.whitespace-pre-wrap:not([contenteditable])'
                ],
                thinkingIndicator: [
                    // Claude's loading/streaming indicators
                    'div[class*="animate-"]',
                    'svg[class*="animate-spin"]',
                    'div[class*="loading"]',
                    // Orange/red sparkle loading indicator
                    'div.text-accent-main-100'
                ]
            },
            timeouts: {
                response: 120000,  // Claude can take time for long responses
                poll: 2500,
                stabilityChecks: 3
            }
        });
    }

    // Check if Claude is still generating a response
    async isStreaming() {
        try {
            // Check for spinning/loading indicators
            const isLoading = await this.page.evaluate(() => {
                // Look for any spinning SVG (loading indicator)
                const spinners = document.querySelectorAll('svg[class*="animate"], div[class*="animate-spin"]');
                if (spinners.length > 0) return true;

                // Look for the orange sparkle loading indicator
                const sparkle = document.querySelector('div.text-accent-main-100');
                if (sparkle) return true;

                // Check if there's a stop button visible (indicates streaming)
                const stopBtn = document.querySelector('button[aria-label="Stop"]');
                if (stopBtn) return true;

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
            /^Claude$/i,
            /^(Send|Copy|Share|Edit|Good|Bad|Like|Dislike|Retry)$/i,
            /^(Loading|Generating|Thinking)\.{0,3}$/i,
            /^\s*\{[\s\S]*\}\s*$/,  // Pure JSON
            /^[a-z_]+$/i,           // Single word field names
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
        // Primary method: Use precise selectors from DOM inspection
        // Claude structure: div.font-claude-response > div.standard-markdown > p.font-claude-response-body
        try {
            const response = await this.page.evaluate(() => {
                // Get all Claude response containers
                const responseContainers = document.querySelectorAll('div.font-claude-response');
                if (responseContainers.length === 0) {
                    // Try alternative: look for response body paragraphs directly
                    const responseBodies = document.querySelectorAll('p.font-claude-response-body');
                    if (responseBodies.length > 0) {
                        // Collect all paragraphs from the last response
                        const lastBody = responseBodies[responseBodies.length - 1];
                        const parent = lastBody.closest('div.standard-markdown') || lastBody.parentElement;
                        if (parent) {
                            return parent.innerText?.trim() || '';
                        }
                        return lastBody.innerText?.trim() || '';
                    }
                    return '';
                }

                // Get the last response container
                const lastResponse = responseContainers[responseContainers.length - 1];

                // Try to get the standard-markdown content inside it
                const markdown = lastResponse.querySelector('div.standard-markdown');
                if (markdown) {
                    return markdown.innerText?.trim() || '';
                }

                // Fallback: get all p.font-claude-response-body inside this container
                const paragraphs = lastResponse.querySelectorAll('p.font-claude-response-body');
                if (paragraphs.length > 0) {
                    const texts = [];
                    for (const p of paragraphs) {
                        const text = p.innerText?.trim() || '';
                        if (text) texts.push(text);
                    }
                    return texts.join('\n\n');
                }

                // Last fallback: just get the container text
                return lastResponse.innerText?.trim() || '';
            });

            if (response && this.isValidResponse(response)) {
                console.log(`Claude: Found response via primary selector (${response.length} chars)`);
                return response;
            }
        } catch (e) {
            console.log(`Claude: Primary extraction failed: ${e.message}`);
        }

        // Secondary: Try configured selectors
        for (const selector of this.selectors.response) {
            try {
                const elements = await this.page.$$(selector);
                if (elements && elements.length > 0) {
                    const validResponses = [];

                    for (const el of elements) {
                        // Skip input elements
                        const isInput = await el.evaluate(e =>
                            e.contentEditable === 'true' ||
                            e.tagName.toLowerCase() === 'textarea' ||
                            e.closest('[contenteditable="true"]') ||
                            e.closest('fieldset')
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
                        console.log(`Claude: Found response via selector ${selector}`);
                        return validResponses[validResponses.length - 1].text;
                    }
                }
            } catch (e) {
                continue;
            }
        }

        // Last resort fallback
        try {
            const fallbackText = await this.page.evaluate(() => {
                // Look for any text blocks that might be responses
                const blocks = document.querySelectorAll('div.whitespace-pre-wrap, div.prose');
                const validBlocks = [];

                for (const block of blocks) {
                    // Skip input areas
                    if (block.closest('[contenteditable="true"]') ||
                        block.closest('fieldset')) {
                        continue;
                    }

                    const text = block.innerText?.trim() || '';
                    if (text.length > 20 && !text.startsWith('[GROUP CHAT')) {
                        validBlocks.push(text);
                    }
                }

                if (validBlocks.length > 0) {
                    return validBlocks[validBlocks.length - 1];
                }
                return '';
            });

            if (fallbackText && fallbackText.length > 20) {
                console.log(`Claude: Found response via fallback (${fallbackText.length} chars)`);
                return fallbackText;
            }
        } catch (e) {
            console.log(`Claude: Fallback extraction failed: ${e.message}`);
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

    // Count the number of response containers in the page
    async getResponseCount() {
        try {
            return await this.page.evaluate(() => {
                const containers = document.querySelectorAll('div.font-claude-response');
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
                const containers = document.querySelectorAll('div.font-claude-response');
                if (containers.length > 0) {
                    const last = containers[containers.length - 1];
                    last.scrollIntoView({ behavior: 'instant', block: 'end' });
                }
                // Also scroll the main container to bottom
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

                // Scroll to latest before extracting (ensures we see the newest response)
                await this.scrollToLatestResponse();

                let currentText = await this.extractResponse();

                // Skip if thinking indicator or very short
                if (this.isThinking(currentText)) {
                    console.log(`${this.name} is thinking...`);
                    await this.delay(pollInterval);
                    continue;
                }

                // Valid response check - must be different from previous AND we should have a new response
                if (currentText && currentText !== previousText && currentText.length > 10) {
                    // Extra check: if we haven't detected a new response yet but text changed,
                    // we might be getting cached content. Wait for either streaming or new container.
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

module.exports = ClaudeBrowserHandler;
