/**
 * Test Suite for Ghost Browser Service
 *
 * Run with: node test.js
 * Requires the server to be running: npm start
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

async function test(name, fn) {
    try {
        await fn();
        console.log(`✓ ${name}`);
        return true;
    } catch (error) {
        console.log(`✗ ${name}`);
        console.log(`  Error: ${error.message}`);
        return false;
    }
}

async function runTests() {
    console.log('\n=== Ghost Browser Service Tests ===\n');

    let passed = 0;
    let failed = 0;

    // Test 1: Health check
    if (await test('Health check', async () => {
        const result = await request('/health');
        if (result.status !== 'ok') throw new Error('Status not ok');
    })) passed++; else failed++;

    // Test 2: Status endpoint
    if (await test('Status endpoint', async () => {
        const result = await request('/status');
        if (typeof result.initialized !== 'boolean') throw new Error('Missing initialized field');
    })) passed++; else failed++;

    // Test 3: Response parser - PASS TO
    if (await test('Parser: PASS TO command', async () => {
        const { parseResponse } = require('./response-parser');
        const result = parseResponse('Great point! PASS TO grok: What do you think?');
        if (result.action !== 'PASS') throw new Error(`Expected PASS, got ${result.action}`);
        if (result.target !== 'grok') throw new Error(`Expected grok, got ${result.target}`);
    })) passed++; else failed++;

    // Test 4: Response parser - case insensitive
    if (await test('Parser: Case insensitive', async () => {
        const { parseResponse } = require('./response-parser');
        const result = parseResponse('pass to COPILOT');
        if (result.action !== 'PASS') throw new Error(`Expected PASS, got ${result.action}`);
        if (result.target !== 'copilot') throw new Error(`Expected copilot, got ${result.target}`);
    })) passed++; else failed++;

    // Test 5: Response parser - REDIRECT
    if (await test('Parser: REDIRECT command', async () => {
        const { parseResponse } = require('./response-parser');
        const result = parseResponse('I need clarification. REDIRECT');
        if (result.action !== 'REDIRECT') throw new Error(`Expected REDIRECT, got ${result.action}`);
    })) passed++; else failed++;

    // Test 6: Response parser - END
    if (await test('Parser: END CONVERSATION', async () => {
        const { parseResponse } = require('./response-parser');
        const result = parseResponse('Thanks everyone! END CONVERSATION');
        if (result.action !== 'END') throw new Error(`Expected END, got ${result.action}`);
    })) passed++; else failed++;

    // Test 7: Response parser - normal response
    if (await test('Parser: Normal response', async () => {
        const { parseResponse } = require('./response-parser');
        const result = parseResponse('This is just a normal response without commands.');
        if (result.action !== 'RESPOND') throw new Error(`Expected RESPOND, got ${result.action}`);
    })) passed++; else failed++;

    // Test 8: Response parser - dynamic target (any name is accepted)
    if (await test('Parser: Dynamic target accepted and added', async () => {
        const { parseResponse, getValidTargets } = require('./response-parser');
        const result = parseResponse('PASS TO newbot');
        if (result.action !== 'PASS') throw new Error(`Expected PASS for dynamic target, got ${result.action}`);
        if (result.target !== 'newbot') throw new Error(`Expected target 'newbot', got ${result.target}`);
        // Verify it was added to valid targets
        if (!getValidTargets().includes('newbot')) throw new Error('Dynamic target not added to valid list');
    })) passed++; else failed++;

    // Test 9: Response parser - whitespace tolerance
    if (await test('Parser: Whitespace tolerance', async () => {
        const { parseResponse } = require('./response-parser');
        const result = parseResponse('PASS   TO    gemini :  Hello there');
        if (result.action !== 'PASS') throw new Error(`Expected PASS, got ${result.action}`);
        if (result.target !== 'gemini') throw new Error(`Expected gemini, got ${result.target}`);
    })) passed++; else failed++;

    console.log(`\n=== Results: ${passed} passed, ${failed} failed ===\n`);

    // Live tests (only if initialized)
    const status = await request('/status');
    if (status.initialized && Object.keys(status.platforms).length > 0) {
        console.log('Running live platform tests...\n');

        const platforms = Object.keys(status.platforms);
        for (const platform of platforms) {
            if (await test(`Live: Send to ${platform}`, async () => {
                const result = await request('/send', 'POST', {
                    platform,
                    message: 'Hello! Please respond with just "Test successful".',
                    timeout: 60000
                });
                if (!result.success) throw new Error(result.error);
                if (!result.response || result.response.length < 5) throw new Error('Empty response');
            })) passed++; else failed++;
        }

        console.log(`\n=== Final Results: ${passed} passed, ${failed} failed ===\n`);
    } else {
        console.log('Skipping live tests (platforms not initialized)');
        console.log('To run live tests: POST /initialize first\n');
    }
}

runTests().catch(console.error);
