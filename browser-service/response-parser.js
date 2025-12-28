/**
 * Response Parser - Routing command parser
 *
 * Handles all routing commands with case-insensitive, whitespace-tolerant matching:
 * - PASS TO <target>: <message>
 * - REDIRECT: <message>
 * - END CONVERSATION / END
 * - Default: RESPOND
 */

// Default targets + dynamically added ones
const VALID_TARGETS = new Set([
    // Browser platforms
    'copilot', 'grok', 'gemini', 'claude', 'chatgpt', 'gpt',
    // API platforms
    'openrouter', 'nvidia', 'openai',
    // OpenWebUI instances
    'zeph', 'wifey', 'karios',
    // Common aliases
    'llama', 'human', 'user',
    // Additional common names
    'assistant', 'ai'
]);

/**
 * Parse an AI response for routing commands
 * @param {string} response - The AI's response text
 * @returns {object} - { action, target, content }
 */
function parseResponse(response) {
    if (!response || typeof response !== 'string') {
        return { action: 'RESPOND', target: null, content: '' };
    }

    const text = response.trim();
    const upperText = text.toUpperCase();

    // Check for END CONVERSATION first
    if (upperText.includes('END CONVERSATION') || /\bEND\s*$/i.test(text)) {
        const content = text
            .replace(/END\s*CONVERSATION/gi, '')
            .replace(/\bEND\s*$/gi, '')
            .trim();
        return {
            action: 'END',
            target: null,
            content: content || text
        };
    }

    // Check for PASS TO <target>
    // Flexible regex: handles "PASS TO grok", "pass to Grok:", "PASS TO grok: message"
    const passMatch = text.match(/PASS\s+TO\s+(\w+)(?:\s*[:\-]?\s*(.*))?/i);
    if (passMatch) {
        const target = passMatch[1].toLowerCase();
        const content = passMatch[2] ? passMatch[2].trim() : '';

        // Skip obviously wrong targets like "me", "you", "everyone", "all", and generic references
        const invalidSelfRefs = ['me', 'you', 'myself', 'yourself', 'everyone', 'all', 'anyone', 'someone', 'another', 'next', 'other', 'others', 'name'];

        if (invalidSelfRefs.includes(target)) {
            // Generic/self-reference - still return PASS but let frontend handle fallback to round-robin
            console.log(`⚠️ Generic PASS target detected: "${target}" - will fallback to round-robin`);
            return {
                action: 'PASS',
                target: target,  // Pass it through so frontend can handle
                content: content || extractContentBeforeCommand(text, passMatch[0])
            };
        }

        // Accept any target that looks like a name (add it dynamically)
        // But don't add obviously invalid names (too short or too long)
        if (!VALID_TARGETS.has(target) && target.length > 1 && target.length < 30) {
            console.log(`📝 Adding new target to valid list: "${target}"`);
            VALID_TARGETS.add(target);
        }

        return {
            action: 'PASS',
            target: target,
            content: content || extractContentBeforeCommand(text, passMatch[0])
        };
    }

    // Check for REDIRECT
    const redirectMatch = text.match(/REDIRECT(?:\s*[:\-]?\s*(.*))?/i);
    if (redirectMatch) {
        const content = redirectMatch[1] ? redirectMatch[1].trim() : '';
        return {
            action: 'REDIRECT',
            target: null,
            content: content || extractContentBeforeCommand(text, redirectMatch[0])
        };
    }

    // Default: just a normal response
    return {
        action: 'RESPOND',
        target: null,
        content: text
    };
}

/**
 * Extract content before a routing command
 * Useful when the AI writes their response then adds "PASS TO X" at the end
 */
function extractContentBeforeCommand(fullText, commandMatch) {
    const commandIndex = fullText.indexOf(commandMatch);
    if (commandIndex > 0) {
        return fullText.substring(0, commandIndex).trim();
    }
    return fullText;
}

/**
 * Validate if a target is valid
 */
function isValidTarget(target) {
    return VALID_TARGETS.has(target.toLowerCase());
}

/**
 * Get list of valid targets
 */
function getValidTargets() {
    return [...VALID_TARGETS];
}

/**
 * Add a custom target (e.g., for new platforms)
 */
function addValidTarget(target) {
    VALID_TARGETS.add(target.toLowerCase());
}

module.exports = {
    parseResponse,
    isValidTarget,
    getValidTargets,
    addValidTarget
};
