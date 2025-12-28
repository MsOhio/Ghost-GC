// Ghost Communicator - Web UI
const API_BASE = '';  // Same origin

// State
let state = {
    participants: [],
    messages: [],
    conversationActive: false,
    currentSpeaker: null,
    round: 0,
    startTime: null,
    isPaused: false
};

// DOM Elements
const elements = {
    serverStatus: document.getElementById('server-status'),
    participantList: document.getElementById('participant-list'),
    messagesContainer: document.getElementById('messages-container'),
    messageInput: document.getElementById('message-input'),
    charCount: document.getElementById('char-count'),
    targetSelect: document.getElementById('target-select'),
    passToButtons: document.getElementById('pass-to-buttons'),
    inputLabel: document.getElementById('input-label'),

    // Stats
    statMessages: document.getElementById('stat-messages'),
    statRounds: document.getElementById('stat-rounds'),
    statDuration: document.getElementById('stat-duration'),
    statActive: document.getElementById('stat-active'),

    // Buttons
    btnStart: document.getElementById('btn-start'),
    btnPause: document.getElementById('btn-pause'),
    btnStop: document.getElementById('btn-stop'),
    btnSend: document.getElementById('btn-send'),
    btnAddParticipant: document.getElementById('btn-add-participant'),
    btnExport: document.getElementById('btn-export'),
    btnReset: document.getElementById('btn-reset'),
    btnResetRounds: document.getElementById('btn-reset-rounds'),
    btnShutdown: document.getElementById('btn-shutdown'),

    // Modal
    modal: document.getElementById('add-participant-modal'),
    modalPlatform: document.getElementById('modal-platform'),
    modalCustomLabel: document.getElementById('modal-custom-label'),
    modalPersonality: document.getElementById('modal-personality'),
    customLabelGroup: document.getElementById('custom-label-group'),
    personalityGroup: document.getElementById('personality-group'),
    modalAdd: document.getElementById('modal-add'),
    modalCancel: document.getElementById('modal-cancel'),
    modalClose: document.getElementById('modal-close'),

    // Settings
    routingMode: document.getElementById('routing-mode'),
    maxRounds: document.getElementById('max-rounds'),
    timeout: document.getElementById('timeout'),
    autoContinue: document.getElementById('auto-continue'),
    showRouting: document.getElementById('show-routing'),
    openrouterKey: document.getElementById('openrouter-key'),
    openrouterModel: document.getElementById('openrouter-model'),
    anthropicKey: document.getElementById('anthropic-key'),
    openaiKey: document.getElementById('openai-key'),
    nvidiaKey: document.getElementById('nvidia-key')
};

// API Functions
async function api(endpoint, method = 'GET', body = null) {
    const options = {
        method,
        headers: { 'Content-Type': 'application/json' }
    };
    if (body) {
        options.body = JSON.stringify(body);
    }

    try {
        const response = await fetch(`${API_BASE}${endpoint}`, options);
        return await response.json();
    } catch (error) {
        console.error('API Error:', error);
        return { success: false, error: error.message };
    }
}

// Check server health
async function checkHealth() {
    const result = await api('/health');
    if (result.status === 'ok') {
        elements.serverStatus.textContent = '● Connected';
        elements.serverStatus.className = 'server-status connected';

        // Update status of existing participants based on server state
        // (Don't auto-add from server - localStorage is source of truth)
        if (result.platforms && result.platforms.length > 0) {
            for (const p of state.participants) {
                if (result.platforms.includes(p.name)) {
                    p.status = 'ready';
                }
            }
            renderParticipants();
        }
        return true;
    } else {
        elements.serverStatus.textContent = '● Disconnected';
        elements.serverStatus.className = 'server-status disconnected';
        return false;
    }
}

// Check if platforms are already initialized
async function checkPlatformsReady() {
    const status = await api('/status');
    if (status.initialized && Object.keys(status.platforms).length > 0) {
        const activePlatforms = Object.keys(status.platforms);
        const neededPlatforms = state.participants.map(p => p.name);
        // Check if all needed platforms are already active
        return neededPlatforms.every(p => activePlatforms.includes(p));
    }
    return false;
}

// Initialize platforms
async function initializePlatforms(forceReinit = false) {
    if (state.participants.length === 0) {
        addSystemMessage('Please add at least one participant first.');
        return false;
    }

    // Check if already initialized (skip reinit unless forced)
    if (!forceReinit) {
        const alreadyReady = await checkPlatformsReady();
        if (alreadyReady) {
            // Just reactivate the conversation
            for (const p of state.participants) {
                p.status = 'ready';
            }
            renderParticipants();

            elements.serverStatus.textContent = '● Connected';
            elements.serverStatus.className = 'server-status connected';
            elements.btnPause.disabled = false;
            elements.btnStop.disabled = false;
            elements.btnStart.disabled = true;

            state.conversationActive = true;
            if (!state.startTime) state.startTime = Date.now();
            updateStats();

            addSystemMessage('Resuming with existing platforms...');
            return true;
        }
    }

    elements.serverStatus.textContent = '● Connecting...';
    elements.serverStatus.className = 'server-status connecting';

    const platforms = state.participants.map(p => p.name);
    const apiKeys = {
        openrouter: elements.openrouterKey.value || undefined,
        openrouterModel: elements.openrouterModel.value,
        anthropic: elements.anthropicKey.value || undefined,
        openai: elements.openaiKey.value || undefined,
        nvidia: elements.nvidiaKey.value || undefined
    };

    addSystemMessage(`Initializing platforms: ${platforms.join(', ')}...`);

    const result = await api('/initialize', 'POST', { platforms, apiKeys });

    if (result.success) {
        elements.serverStatus.textContent = '● Connected';
        elements.serverStatus.className = 'server-status connected';

        // Update participant status
        for (const p of state.participants) {
            // Handle both exact matches and labeled platforms (e.g., "openrouter:zeph" matches "zeph")
            const pLabel = p.name.includes(':') ? p.name.split(':')[1] : p.name;
            if (result.platforms.includes(p.name) || result.platforms.includes(pLabel)) {
                p.status = 'ready';
            }
        }
        renderParticipants();

        addSystemMessage(`Platforms ready: ${result.platforms.join(', ')}`);

        // Start new chats to clear any previous conversation history
        addSystemMessage('Clearing previous chat history...');
        const newChatsResult = await api('/new-chats', 'POST');
        if (newChatsResult.success) {
            addSystemMessage('Chat history cleared - starting fresh conversation');
        }

        // Enable controls
        elements.btnPause.disabled = false;
        elements.btnStop.disabled = false;
        elements.btnStart.disabled = true;

        state.conversationActive = true;
        state.startTime = Date.now();
        state.recentSpeakers = [];  // Reset recent speakers tracker
        state.isProcessingRound = false;  // Reset processing guard
        updateStats();

        return true;
    } else {
        elements.serverStatus.textContent = '● Error';
        elements.serverStatus.className = 'server-status disconnected';
        addSystemMessage(`Error: ${result.error}`, 'error');
        return false;
    }
}

// Send message to platform
async function sendMessage(platform, message) {
    const participant = state.participants.find(p => p.name === platform);
    if (participant) {
        participant.status = 'thinking';
        renderParticipants();
    }

    addThinkingIndicator(platform);

    // For labeled platforms like "nvidia:claire", send just the label "claire"
    const platformToSend = platform.includes(':') ? platform.split(':')[1] : platform;

    const timeout = parseInt(elements.timeout.value) * 1000;
    const result = await api('/send', 'POST', { platform: platformToSend, message, timeout });

    removeThinkingIndicator();

    if (participant) {
        participant.status = result.success ? 'ready' : 'error';
        renderParticipants();
    }

    if (result.success) {
        addMessage(platform, result.response, result.parsed);
        state.round++;
        updateStats();
        return result;
    } else {
        // Check if it's a browser disconnect error
        if (result.error && (result.error.includes('disconnected') || result.error.includes('reinitialize') || result.error.includes('closed'))) {
            addSystemMessage(`Browser disconnected. Click "Start" to reinitialize.`, 'error');
            handleBrowserDisconnect();
        } else {
            addSystemMessage(`Error from ${platform}: ${result.error}`, 'error');
        }
        return null;
    }
}

// Handle browser disconnect - reset UI state
function handleBrowserDisconnect() {
    state.conversationActive = false;
    state.isPaused = false;

    // Reset participant statuses
    for (const p of state.participants) {
        p.status = 'pending';
    }
    renderParticipants();

    // Enable start button, disable others
    elements.btnStart.disabled = false;
    elements.btnStart.textContent = '▶️ Restart';
    elements.btnPause.disabled = true;
    elements.btnStop.disabled = true;

    elements.serverStatus.textContent = '● Browser Closed';
    elements.serverStatus.className = 'server-status disconnected';
}

// Send message to agent (human-initiated, bypasses pause)
async function sendToAgent(speaker, message, autoResume = false) {
    if (!state.conversationActive) {
        addSystemMessage('Conversation not active. Click Start first.');
        return null;
    }

    const result = await sendMessage(speaker, message);
    if (!result) return null;

    // If autoResume requested and we're paused, resume BEFORE scheduling next speaker
    if (autoResume && state.isPaused) {
        state.isPaused = false;
        elements.btnPause.textContent = '⏸️ Pause';
        addSystemMessage('Conversation resumed');
    }

    // Trigger auto-continue from this response (only if not paused now)
    if (!state.isPaused && elements.autoContinue.checked) {
        scheduleNextSpeaker(speaker, result);
    }

    return result;
}

// Schedule the next speaker based on routing rules
function scheduleNextSpeaker(speaker, result) {
    if (!elements.autoContinue.checked || !state.conversationActive || state.isPaused) {
        return;
    }

    const { action, target } = result.parsed;
    const maxRounds = parseInt(elements.maxRounds.value);

    // Don't stop on END action from AI unless human requested
    if (action === 'END') {
        console.log('AI suggested END - ignoring, continuing conversation');
    }

    if (state.round >= maxRounds) {
        addSystemMessage(`Maximum rounds (${maxRounds}) reached. Conversation ended.`);
        stopConversation();
        return;
    }

    let nextSpeaker = null;
    const routingMode = elements.routingMode.value;

    // Helper to find participant by name or label
    const findParticipant = (targetName) => {
        const targetLower = targetName.toLowerCase();
        return state.participants.find(p => {
            const name = p.name.toLowerCase();
            const label = name.includes(':') ? name.split(':')[1] : name;
            return name === targetLower || label === targetLower;
        });
    };

    // Smart routing: use PASS target if valid
    if (routingMode === 'smart' && action === 'PASS' && target) {
        // Skip invalid/generic targets that shouldn't route
        const invalidTargets = ['another', 'someone', 'next', 'other', 'others', 'anyone'];
        if (!invalidTargets.includes(target.toLowerCase())) {
            nextSpeaker = findParticipant(target);
            if (!nextSpeaker) {
                console.log(`PASS target "${target}" not found in participants, falling back to round-robin`);
            }
        } else {
            console.log(`Ignoring generic PASS target "${target}", using round-robin`);
        }
    }

    // Round-robin or fallback: pick next participant
    // Track recent speakers to avoid loops (keep last 3)
    if (!state.recentSpeakers) state.recentSpeakers = [];
    state.recentSpeakers.push(speaker.toLowerCase());
    if (state.recentSpeakers.length > 3) state.recentSpeakers.shift();

    if (routingMode === 'roundrobin' || !nextSpeaker) {
        const speakerLower = speaker.toLowerCase();

        // Get eligible participants (not human, not current speaker, prefer not recent)
        const eligible = state.participants.filter(p => {
            const name = p.name.toLowerCase();
            const label = name.includes(':') ? name.split(':')[1] : name;
            return p.name !== 'human' && name !== speakerLower && label !== speakerLower;
        });

        // Prefer participants who haven't spoken recently
        const notRecent = eligible.filter(p => {
            const label = p.name.includes(':') ? p.name.split(':')[1].toLowerCase() : p.name.toLowerCase();
            return !state.recentSpeakers.includes(label);
        });

        // Pick from not-recent if available, otherwise from all eligible
        const candidates = notRecent.length > 0 ? notRecent : eligible;

        if (candidates.length > 0) {
            // Pick randomly to avoid always getting the same order
            const randomIndex = Math.floor(Math.random() * candidates.length);
            nextSpeaker = candidates[randomIndex];
        } else {
            // Absolute fallback: just pick the first non-human participant
            nextSpeaker = state.participants.find(p => p.name !== 'human' && p.name.toLowerCase() !== speakerLower);
        }
    }

    // Get the label for display and routing
    const getLabel = (name) => name.includes(':') ? name.split(':')[1] : name;
    const speakerLabel = getLabel(speaker);
    const nextLabel = nextSpeaker ? getLabel(nextSpeaker.name) : null;

    console.log(`Scheduling next: speaker=${speakerLabel}, next=${nextLabel}, action=${action}, target=${target}`);

    if (nextSpeaker && nextSpeaker.name !== 'human' && nextLabel !== speakerLabel) {
        // Just pass the previous speaker's message - let the AI decide who to pass to
        const truncatedResponse = result.response.length > 500
            ? result.response.substring(0, 500) + '...'
            : result.response;

        // Simple prompt - AI decides routing naturally
        const nextMessage = `${capitalize(speakerLabel)}: "${truncatedResponse}"`;

        console.log(`Continuing conversation: ${speakerLabel} -> ${nextLabel}`);
        setTimeout(() => {
            if (!state.isPaused && state.conversationActive) {
                runConversationRound(nextSpeaker.name, nextMessage);
            }
        }, 1500);
    } else if (nextSpeaker && nextSpeaker.name === 'human') {
        elements.inputLabel.textContent = '🟢 Your turn to respond';
    } else {
        console.log(`Conversation stopped: nextSpeaker=${nextSpeaker?.name}, nextLabel=${nextLabel}, speakerLabel=${speakerLabel}`);
    }
}

// Run conversation round (AI auto-continue, respects pause)
async function runConversationRound(speaker, message) {
    // Check pause state before starting
    if (!state.conversationActive || state.isPaused) {
        console.log(`Skipping round - paused: ${state.isPaused}, active: ${state.conversationActive}`);
        return;
    }

    // Prevent overlapping sends - only one round at a time
    if (state.isProcessingRound) {
        console.log(`Skipping round - already processing a round`);
        return;
    }
    state.isProcessingRound = true;

    const result = await sendMessage(speaker, message);
    state.isProcessingRound = false;  // Reset guard after send completes

    if (!result) return;

    // Re-check pause state after async operation (human may have interjected)
    if (!state.conversationActive || state.isPaused) {
        console.log('Conversation paused during message - stopping auto-continue');
        return;
    }

    const { action } = result.parsed;

    if (action === 'END') {
        addSystemMessage(`${capitalize(speaker)} signaled completion. Conversation continues with others.`);
    }

    // Schedule next speaker
    scheduleNextSpeaker(speaker, result);
}

// Get other participants' names (for PASS TO suggestion)
function getOtherParticipants(currentName) {
    const others = state.participants.filter(p => p.name !== currentName && p.name !== 'human');
    if (others.length === 0) return 'another participant';

    // Return just the labels (last part after colon) for routing
    const getLabel = (name) => name.includes(':') ? name.split(':')[1] : name;

    if (others.length === 1) return capitalize(getLabel(others[0].name));
    // List all other participants
    return others.map(p => capitalize(getLabel(p.name))).join(' or ');
}

// Backwards compatible alias
function getOtherParticipant(currentName) {
    return getOtherParticipants(currentName);
}

// Stop conversation
function stopConversation() {
    state.conversationActive = false;
    state.isPaused = false;

    elements.btnStart.disabled = false;
    elements.btnPause.disabled = true;
    elements.btnStop.disabled = true;
    elements.btnPause.textContent = '⏸️ Pause';

    for (const p of state.participants) {
        p.status = 'ready';
    }
    renderParticipants();
}

// UI Rendering
function renderParticipants() {
    // Preserve the current target selection
    const currentTarget = elements.targetSelect.value;

    elements.participantList.innerHTML = '';
    elements.targetSelect.innerHTML = '<option value="">Send to first participant</option><option value="_all_">Send to ALL (broadcast)</option>';
    elements.passToButtons.innerHTML = '';

    for (const p of state.participants) {
        // Determine display mode
        let modeDisplay = 'API';
        if (p.type === 'browser') modeDisplay = 'Browser';
        else if (p.type === 'openwebui') modeDisplay = 'Open WebUI';

        // Participant card
        const div = document.createElement('div');
        div.className = `participant ${p.status === 'thinking' ? 'thinking' : ''} ${p.status === 'active' ? 'active' : ''} ${p.status === 'error' ? 'error' : ''}`;
        div.innerHTML = `
            <div class="status-dot ${p.status}"></div>
            <div class="participant-info">
                <div class="participant-name">${capitalize(p.name)}</div>
                <div class="participant-mode">${modeDisplay}</div>
            </div>
            <button class="participant-remove" data-name="${p.name}">&times;</button>
        `;
        elements.participantList.appendChild(div);

        // Target select option
        const option = document.createElement('option');
        option.value = p.name;
        option.textContent = capitalize(p.name);
        elements.targetSelect.appendChild(option);

        // Pass-to button
        const btn = document.createElement('button');
        btn.className = 'pass-to-btn';
        btn.textContent = `Pass to ${capitalize(p.name)}`;
        btn.onclick = () => insertPassTo(p.name);
        elements.passToButtons.appendChild(btn);
    }

    // Add remove handlers
    document.querySelectorAll('.participant-remove').forEach(btn => {
        btn.onclick = (e) => {
            e.stopPropagation();
            removeParticipant(btn.dataset.name);
        };
    });

    // Update quick-add buttons
    document.querySelectorAll('.quick-add-btn').forEach(btn => {
        const platform = btn.dataset.platform;
        if (state.participants.find(p => p.name === platform)) {
            btn.classList.add('added');
        } else {
            btn.classList.remove('added');
        }
    });

    // Restore the target selection if it still exists
    if (currentTarget) {
        const optionExists = Array.from(elements.targetSelect.options).some(opt => opt.value === currentTarget);
        if (optionExists) {
            elements.targetSelect.value = currentTarget;
        }
    }

    elements.statActive.textContent = state.participants.length;
}

function addMessage(speaker, content, parsed = null) {
    // Remove welcome message if present
    const welcome = elements.messagesContainer.querySelector('.welcome-message');
    if (welcome) welcome.remove();

    const div = document.createElement('div');
    div.className = `message ${speaker}`;

    const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const initial = speaker === 'human' ? 'Y' : speaker.charAt(0).toUpperCase();

    let routingHtml = '';
    if (parsed && elements.showRouting.checked) {
        if (parsed.action === 'PASS' && parsed.target) {
            routingHtml = `<div class="routing-indicator">→ Passed to <strong>${capitalize(parsed.target)}</strong></div>`;
        } else if (parsed.action === 'END') {
            routingHtml = `<div class="routing-indicator">⏹ Ended conversation</div>`;
        }
    }

    div.innerHTML = `
        <div class="message-header">
            <div class="avatar ${speaker}">${initial}</div>
            <span class="sender-name">${capitalize(speaker)}</span>
            <span class="timestamp">${time}</span>
        </div>
        <div class="message-content">${escapeHtml(content)}</div>
        ${routingHtml}
    `;

    elements.messagesContainer.appendChild(div);
    elements.messagesContainer.scrollTop = elements.messagesContainer.scrollHeight;

    state.messages.push({ speaker, content, timestamp: new Date().toISOString(), parsed });
    elements.statMessages.textContent = state.messages.length;
}

function addSystemMessage(content, type = 'info') {
    const div = document.createElement('div');
    div.className = 'message system';

    const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    div.innerHTML = `
        <div class="message-header">
            <div class="avatar system">⚙</div>
            <span class="sender-name">System</span>
            <span class="timestamp">${time}</span>
        </div>
        <div class="message-content" style="${type === 'error' ? 'color: #f87171;' : ''}">${escapeHtml(content)}</div>
    `;

    elements.messagesContainer.appendChild(div);
    elements.messagesContainer.scrollTop = elements.messagesContainer.scrollHeight;
}

function addThinkingIndicator(speaker) {
    removeThinkingIndicator();

    const div = document.createElement('div');
    div.className = 'message';
    div.id = 'thinking-indicator';

    div.innerHTML = `
        <div class="message-header">
            <div class="avatar ${speaker}">${speaker.charAt(0).toUpperCase()}</div>
            <span class="sender-name">${capitalize(speaker)}</span>
        </div>
        <div class="thinking-indicator">
            <div class="thinking-dots">
                <span></span><span></span><span></span>
            </div>
            <span>Thinking...</span>
        </div>
    `;

    elements.messagesContainer.appendChild(div);
    elements.messagesContainer.scrollTop = elements.messagesContainer.scrollHeight;
}

function removeThinkingIndicator() {
    const indicator = document.getElementById('thinking-indicator');
    if (indicator) indicator.remove();
}

function updateStats() {
    elements.statMessages.textContent = state.messages.length;
    elements.statRounds.textContent = state.round;

    if (state.startTime) {
        const duration = Math.floor((Date.now() - state.startTime) / 1000);
        if (duration < 60) {
            elements.statDuration.textContent = `${duration}s`;
        } else {
            elements.statDuration.textContent = `${Math.floor(duration / 60)}m`;
        }
    }
}

// Participant Management
function addParticipant(name, type, personality = null) {
    const finalName = name.toLowerCase();
    if (state.participants.find(p => p.name === finalName)) {
        return; // Already exists
    }

    state.participants.push({
        name: finalName,
        type,
        status: 'pending',
        personality: personality || null
    });

    // If personality provided, save to server context
    if (personality) {
        api(`/context/${encodeURIComponent(finalName)}`, 'POST', {
            systemPrompt: personality
        });
    }

    renderParticipants();
    saveSettings();
}

async function removeParticipant(name) {
    // Remove from server (delete persistent data)
    await api(`/context/${encodeURIComponent(name)}`, 'DELETE');

    // Remove from local state
    state.participants = state.participants.filter(p => p.name !== name);
    renderParticipants();
    saveSettings();
}

function insertPassTo(name) {
    const input = elements.messageInput;
    // Use just the label part for routing (e.g., "nvidia:claire" -> "claire")
    const label = name.includes(':') ? name.split(':')[1] : name;
    input.value += `\n\nPASS TO ${label}`;
    input.focus();
    updateCharCount();
}

// Modal
// API platforms (require API keys)
const API_PLATFORMS = ['openrouter', 'claude-api', 'chatgpt-api', 'nvidia'];
// Browser platforms (no API key needed, uses web automation)
const BROWSER_PLATFORMS_LIST = ['copilot', 'grok', 'gemini', 'claude', 'chatgpt'];
const OPENWEBUI_INSTANCES = ['zeph', 'wifey', 'karios'];

function showModal() {
    elements.modal.classList.add('active');
    // Reset modal fields
    elements.modalCustomLabel.value = '';
    elements.modalPersonality.value = '';
    updateModalFields();
}

function hideModal() {
    elements.modal.classList.remove('active');
}

function updateModalFields() {
    const platform = elements.modalPlatform.value;
    const isApi = API_PLATFORMS.includes(platform);
    const isOpenWebUI = OPENWEBUI_INSTANCES.includes(platform);

    // Show custom label for API platforms (allows multiple instances)
    elements.customLabelGroup.style.display = isApi ? 'block' : 'none';

    // Show personality field for API and OpenWebUI
    elements.personalityGroup.style.display = (isApi || isOpenWebUI) ? 'block' : 'none';
}

// Settings
function saveSettings() {
    const settings = {
        participants: state.participants.map(p => ({ name: p.name, type: p.type })),
        openrouterKey: elements.openrouterKey.value,
        openrouterModel: elements.openrouterModel.value,
        anthropicKey: elements.anthropicKey.value,
        openaiKey: elements.openaiKey.value,
        nvidiaKey: elements.nvidiaKey.value,
        routingMode: elements.routingMode.value,
        maxRounds: elements.maxRounds.value,
        timeout: elements.timeout.value,
        autoContinue: elements.autoContinue.checked,
        showRouting: elements.showRouting.checked
    };
    localStorage.setItem('ghostSettings', JSON.stringify(settings));
}

function loadSettings() {
    const saved = localStorage.getItem('ghostSettings');
    if (saved) {
        try {
            const settings = JSON.parse(saved);

            if (settings.participants) {
                state.participants = settings.participants.map(p => ({ ...p, status: 'pending' }));
                renderParticipants();
            }

            if (settings.openrouterKey) elements.openrouterKey.value = settings.openrouterKey;
            if (settings.openrouterModel) elements.openrouterModel.value = settings.openrouterModel;
            if (settings.anthropicKey) elements.anthropicKey.value = settings.anthropicKey;
            if (settings.openaiKey) elements.openaiKey.value = settings.openaiKey;
            if (settings.nvidiaKey) elements.nvidiaKey.value = settings.nvidiaKey;
            if (settings.routingMode) elements.routingMode.value = settings.routingMode;
            if (settings.maxRounds) elements.maxRounds.value = settings.maxRounds;
            if (settings.timeout) elements.timeout.value = settings.timeout;
            if (settings.autoContinue !== undefined) elements.autoContinue.checked = settings.autoContinue;
            if (settings.showRouting !== undefined) elements.showRouting.checked = settings.showRouting;
        } catch (e) {
            console.error('Failed to load settings:', e);
        }
    }
}

// Export
function exportConversation() {
    if (state.messages.length === 0) {
        alert('No messages to export');
        return;
    }

    const data = {
        timestamp: new Date().toISOString(),
        participants: state.participants.map(p => p.name),
        rounds: state.round,
        messages: state.messages
    };

    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ghost_conversation_${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
}

// Reset
function resetConversation() {
    if (state.messages.length > 0 && !confirm('Clear all messages?')) return;

    state.messages = [];
    state.round = 0;
    state.startTime = null;

    elements.messagesContainer.innerHTML = `
        <div class="welcome-message">
            <h2>Welcome to Ghost Communicator</h2>
            <p>Orchestrate conversations between multiple AI assistants.</p>
            <ol>
                <li>Add participants using the sidebar</li>
                <li>Click "Start" to initialize platforms</li>
                <li>Enter a topic or prompt to begin</li>
            </ol>
        </div>
    `;

    updateStats();
}

// Reset just the round count
function resetRounds() {
    state.round = 0;
    updateStats();
    addSystemMessage('Round count reset to 0');
}

// Shutdown
async function shutdownBrowsers() {
    if (!confirm('Close all browser sessions?')) return;

    const result = await api('/shutdown', 'POST');
    if (result.success) {
        addSystemMessage('Browser sessions closed');
        stopConversation();

        for (const p of state.participants) {
            p.status = 'pending';
        }
        renderParticipants();
    }
}

// Utilities
function capitalize(str) {
    return str.charAt(0).toUpperCase() + str.slice(1);
}

function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

function updateCharCount() {
    const count = elements.messageInput.value.length;
    elements.charCount.textContent = `${count} / 4000`;
}

// Event Listeners
function initEventListeners() {
    // Start button
    elements.btnStart.onclick = async () => {
        const success = await initializePlatforms();
        if (success && elements.messageInput.value.trim()) {
            // Auto-send first message if present
            handleSend();
        }
    };

    // Pause button
    elements.btnPause.onclick = () => {
        state.isPaused = !state.isPaused;
        elements.btnPause.textContent = state.isPaused ? '▶️ Resume' : '⏸️ Pause';
        addSystemMessage(state.isPaused ? 'Conversation paused' : 'Conversation resumed');
    };

    // Stop button
    elements.btnStop.onclick = () => {
        addSystemMessage('Conversation stopped by user');
        stopConversation();
    };

    // Send button
    elements.btnSend.onclick = handleSend;

    // Enter to send (Shift+Enter for newline)
    elements.messageInput.onkeydown = (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            handleSend();
        }
    };

    // Character count
    elements.messageInput.oninput = updateCharCount;

    // Add participant button
    elements.btnAddParticipant.onclick = showModal;

    // Quick add buttons
    document.querySelectorAll('.quick-add-btn').forEach(btn => {
        btn.onclick = () => {
            if (!btn.classList.contains('added')) {
                addParticipant(btn.dataset.platform, btn.dataset.type);
            }
        };
    });

    // Modal
    elements.modalClose.onclick = hideModal;
    elements.modalCancel.onclick = hideModal;
    elements.modalPlatform.onchange = updateModalFields;
    elements.modalAdd.onclick = () => {
        const platform = elements.modalPlatform.value;
        const customLabel = elements.modalCustomLabel.value.trim();
        const personality = elements.modalPersonality.value.trim();
        const isApi = API_PLATFORMS.includes(platform);
        const isOpenWebUI = OPENWEBUI_INSTANCES.includes(platform);

        // Determine the final name
        let finalName;
        if (isApi && customLabel) {
            // Custom labeled API instance: "openrouter:philosopher"
            finalName = `${platform}:${customLabel}`;
        } else {
            finalName = platform;
        }

        // Determine type
        let type = 'browser';
        if (isApi) type = 'api';
        if (isOpenWebUI) type = 'openwebui';

        addParticipant(finalName, type, personality || null);
        hideModal();
    };

    // Close modal on backdrop click
    elements.modal.onclick = (e) => {
        if (e.target === elements.modal) hideModal();
    };

    // Export/Reset/Shutdown
    elements.btnExport.onclick = exportConversation;
    elements.btnReset.onclick = resetConversation;
    elements.btnResetRounds.onclick = resetRounds;
    elements.btnShutdown.onclick = shutdownBrowsers;

    // Save settings on change
    [elements.openrouterKey, elements.openrouterModel, elements.anthropicKey, elements.openaiKey, elements.nvidiaKey,
     elements.routingMode, elements.maxRounds, elements.timeout, elements.autoContinue, elements.showRouting].forEach(el => {
        el.onchange = saveSettings;
    });
}

async function handleSend() {
    const message = elements.messageInput.value.trim();
    if (!message) return;

    // Add human message
    addMessage('human', message);
    elements.messageInput.value = '';
    updateCharCount();

    // Check if user specified "PASS TO <name>" in their message
    const passMatch = message.match(/PASS\s+TO\s+(\w+)/i);
    let target = null;

    if (passMatch) {
        // User specified a target in their message
        const requestedTarget = passMatch[1].toLowerCase();
        const matchedParticipant = state.participants.find(p => p.name.toLowerCase() === requestedTarget);
        if (matchedParticipant) {
            target = matchedParticipant.name;
            addSystemMessage(`Directing to ${capitalize(target)} as requested...`);
        }
    }

    // If no PASS TO in message, check dropdown
    if (!target) {
        target = elements.targetSelect.value;
    }

    // Initialize if not already
    if (!state.conversationActive) {
        const success = await initializePlatforms();
        if (!success) return;
    }

    // Pause auto-continue while human is sending (will resume after response if needed)
    const wasPaused = state.isPaused;
    if (!wasPaused) {
        state.isPaused = true;
        elements.btnPause.textContent = '▶️ Resume';
    }

    // Handle broadcast to all participants
    if (target === '_all_') {
        if (state.participants.length === 0) {
            addSystemMessage('No participants available. Add participants and click Start.');
            return;
        }
        addSystemMessage('Broadcasting to all participants...');

        // Send to all in parallel, collect results
        const promises = state.participants.map(p => sendToAgent(p.name, message, false));
        await Promise.all(promises);

        // Resume conversation after broadcast if it wasn't paused before
        if (!wasPaused) {
            state.isPaused = false;
            elements.btnPause.textContent = '⏸️ Pause';
            addSystemMessage('Broadcast complete. Conversation continues...');
        }
        return;
    }

    // If still no target, use first participant
    if (!target || target === '') {
        if (state.participants.length === 0) {
            addSystemMessage('No participants available. Add participants and click Start.');
            return;
        }
        target = state.participants[0].name;
    }

    // Send to chosen AI (auto-resume after response)
    await sendToAgent(target, message, !wasPaused);
}

// Initialize
async function init() {
    loadSettings();
    initEventListeners();

    // Check server health
    await checkHealth();

    // Poll for updates
    setInterval(async () => {
        await checkHealth();
        if (state.conversationActive) {
            updateStats();
        }
    }, 5000);

    renderParticipants();
}

// Start
init();
