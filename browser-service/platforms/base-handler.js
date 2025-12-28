/**
 * Base Handler - Shared browser automation logic for all platforms
 */

class BaseHandler {
    constructor(page, config) {
        this.page = page;
        this.name = config.name;
        this.url = config.url;
        this.selectors = config.selectors;
        this.timeouts = {
            navigation: 60000,
            response: 90000,
            poll: 2000,
            stabilityChecks: 3,
            ...config.timeouts
        };
    }

    async initialize() {
        console.log(`Loading ${this.name}...`);
        try {
            await this.page.goto(this.url, {
                waitUntil: 'domcontentloaded',
                timeout: this.timeouts.navigation
            });
            console.log(`✓ ${this.name} loaded`);
        } catch (error) {
            console.log(`⚠️ Failed to load ${this.name}: ${error.message}`);
            throw error;
        }
    }

    async sendMessage(message) {
        console.log(`Sending to ${this.name}...`);

        // Try each input selector until one works
        for (const selector of this.selectors.input) {
            try {
                await this.page.waitForSelector(selector, { timeout: 3000 });
                await this.page.click(selector);
                await this.page.focus(selector);

                // Clear existing content
                await this.page.keyboard.down('Control');
                await this.page.keyboard.press('a');
                await this.page.keyboard.up('Control');

                // Paste message via clipboard
                await this.page.evaluate(async (text) => {
                    await navigator.clipboard.writeText(text);
                }, message);

                await this.page.keyboard.down('Control');
                await this.page.keyboard.press('v');
                await this.page.keyboard.up('Control');

                await this.delay(500);

                // Try to click send button, fall back to Enter key
                let sent = false;
                for (const btnSelector of this.selectors.sendButton) {
                    try {
                        const button = await this.page.$(btnSelector);
                        if (button) {
                            await button.click();
                            sent = true;
                            console.log(`✓ ${this.name} message sent (button: ${btnSelector})`);
                            break;
                        }
                    } catch (e) {
                        continue;
                    }
                }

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
        let consecutiveEmptyPolls = 0;

        while (Date.now() - startTime < maxWait) {
            try {
                let currentText = await this.extractResponse();

                // Skip if we got thinking indicator or very short response
                if (this.isThinking(currentText)) {
                    console.log(`${this.name} is thinking...`);
                    await this.delay(pollInterval);
                    continue;
                }

                // Skip if same as previous (already seen this response)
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
                            console.log(`${this.name} still typing... (${currentText.length} chars)`);
                        } else {
                            console.log(`${this.name} started responding... (${currentText.length} chars)`);
                        }
                        lastText = currentText;
                        stableCount = 0;
                    }
                    consecutiveEmptyPolls = 0;
                } else {
                    consecutiveEmptyPolls++;
                    if (consecutiveEmptyPolls > 10) {
                        console.log(`${this.name}: No new response after ${consecutiveEmptyPolls} polls`);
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

    async extractResponse() {
        // Override in subclasses
        throw new Error('extractResponse must be implemented');
    }

    isThinking(text) {
        if (!text || text.length > 100) return false;

        const thinkingKeywords = ['thinking', 'processing', 'generating', 'loading', 'writing', 'typing'];
        const lowerText = text.toLowerCase();

        // Check for thinking keywords
        if (thinkingKeywords.some(k => lowerText.includes(k))) return true;

        // Check for just dots
        if (/^\.{2,5}$/.test(text.trim())) return true;

        return false;
    }

    delay(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }
}

module.exports = BaseHandler;
