/**
 * Example Client - Multi-AI Conversation
 *
 * Demonstrates how to use the browser service to orchestrate
 * a conversation between multiple AI assistants.
 *
 * Run with: node example-client.js
 * Requires: npm start (server running)
 */

const BASE_URL = 'http://localhost:4000';

async function request(endpoint, method = 'GET', body = null) {
    const options = {
        method,
        headers: { 'Content-Type': 'application/json' }
    };
    if (body) {
        options.body = JSON.stringify(body);
    }

    const response = await fetch(`${BASE_URL}${endpoint}`, options);
    return response.json();
}

async function initializePlatforms(platforms) {
    console.log(`\nInitializing platforms: ${platforms.join(', ')}`);
    const result = await request('/initialize', 'POST', { platforms });

    if (!result.success) {
        throw new Error(`Failed to initialize: ${result.error}`);
    }

    console.log('Browser windows opened. Please log into each platform.');
    console.log('Press Enter when ready...\n');

    // Wait for user input
    await new Promise(resolve => {
        process.stdin.once('data', resolve);
    });
}

async function sendMessage(platform, message, timeout = 90000) {
    console.log(`\n[${platform.toUpperCase()}] Sending...`);
    console.log(`Message: ${message.substring(0, 100)}...`);

    const result = await request('/send', 'POST', {
        platform,
        message,
        timeout
    });

    if (!result.success) {
        console.log(`Error: ${result.error}`);
        return null;
    }

    console.log(`\n[${platform.toUpperCase()}] Response:`);
    console.log(result.response);
    console.log(`\nParsed: ${result.parsed.action}${result.parsed.target ? ` -> ${result.parsed.target}` : ''}`);

    return result;
}

function getNextSpeaker(current, participants) {
    const index = participants.indexOf(current);
    return participants[(index + 1) % participants.length];
}

async function runConversation() {
    console.log('╔═══════════════════════════════════════════════════════════╗');
    console.log('║           Ghost Communicator - Example Client              ║');
    console.log('╚═══════════════════════════════════════════════════════════╝');

    // Check if server is running
    try {
        const health = await request('/health');
        console.log(`\nServer status: ${health.status}`);
    } catch (e) {
        console.log('\nError: Server not running. Start it with: npm start');
        process.exit(1);
    }

    // Configuration
    const participants = ['openrouter', 'copilot'];  // Llama 405B + Copilot
    const maxRounds = 5;
    const initialPrompt = `You are in a multi-AI conversation with another AI assistant.

IMPORTANT RULES:
1. Share your thoughts on the topic (2-3 sentences max)
2. End your response with EXACTLY one of these commands:
   - "PASS TO copilot" or "PASS TO openrouter" to give them the next turn
   - "END CONVERSATION" to finish

Topic: What makes a great AI assistant?

Please share your perspective, then pass to the other AI.`;

    // Check if platforms are initialized
    const status = await request('/status');

    if (!status.initialized || Object.keys(status.platforms).length === 0) {
        await initializePlatforms(participants);
    } else {
        console.log(`\nUsing existing sessions: ${Object.keys(status.platforms).join(', ')}`);
    }

    // Run conversation
    let currentSpeaker = participants[0];
    let lastSpeaker = null;
    let message = initialPrompt;
    let conversationHistory = [];
    let round = 0;

    console.log('\n' + '='.repeat(60));
    console.log('STARTING CONVERSATION');
    console.log('='.repeat(60));

    while (round < maxRounds) {
        round++;
        console.log(`\n--- Round ${round}/${maxRounds} ---`);

        const result = await sendMessage(currentSpeaker, message);

        if (!result) {
            console.log('Failed to get response, ending conversation');
            break;
        }

        conversationHistory.push({
            speaker: currentSpeaker,
            message: result.response
        });

        const { action, target, content } = result.parsed;

        if (action === 'END') {
            console.log(`\n${currentSpeaker} ended the conversation.`);
            break;
        }

        // Determine next speaker
        if (action === 'PASS' && target && participants.includes(target)) {
            console.log(`\n→ ${currentSpeaker} passes to ${target}`);
            lastSpeaker = currentSpeaker;
            currentSpeaker = target;
            message = `${lastSpeaker} said:\n"${result.response}"\n\nPlease respond. You can use "PASS TO [name]" or "END CONVERSATION".`;
        } else if (action === 'REDIRECT' && lastSpeaker) {
            console.log(`\n→ ${currentSpeaker} redirects to ${lastSpeaker}`);
            const temp = currentSpeaker;
            currentSpeaker = lastSpeaker;
            lastSpeaker = temp;
            message = `${lastSpeaker} asked for clarification:\n"${content || result.response}"\n\nPlease clarify.`;
        } else {
            // Default: round robin
            lastSpeaker = currentSpeaker;
            currentSpeaker = getNextSpeaker(currentSpeaker, participants);
            message = `${lastSpeaker} said:\n"${result.response}"\n\nPlease respond. You can use "PASS TO [name]" or "END CONVERSATION".`;
        }
    }

    console.log('\n' + '='.repeat(60));
    console.log('CONVERSATION COMPLETE');
    console.log('='.repeat(60));

    console.log(`\nSummary: ${conversationHistory.length} messages over ${round} rounds`);

    // Save conversation
    const fs = require('fs');
    const filename = `conversation_${Date.now()}.json`;
    fs.writeFileSync(filename, JSON.stringify(conversationHistory, null, 2));
    console.log(`Saved to: ${filename}`);
}

// Handle graceful shutdown
process.on('SIGINT', async () => {
    console.log('\n\nShutting down...');
    try {
        await request('/shutdown', 'POST');
    } catch (e) {}
    process.exit(0);
});

runConversation().catch(console.error);
