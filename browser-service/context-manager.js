/**
 * Context Manager - Persistent memory for AI participants
 *
 * Each participant maintains:
 * - context: Conversation history (the "holy text")
 * - observations: Thoughts recorded while on standby
 * - personality: Accumulated traits and frameworks
 * - metadata: Label, provider, model, timestamps
 */

const fs = require('fs');
const path = require('path');

class ContextManager {
    constructor(profileName = 'default') {
        this.profileName = profileName;
        this.baseDir = path.join(__dirname, 'profiles', profileName);
        this.participantsDir = path.join(this.baseDir, 'participants');
        this.conversationsDir = path.join(this.baseDir, 'conversations');

        // Ensure directories exist
        this.ensureDirectories();
    }

    ensureDirectories() {
        [this.baseDir, this.participantsDir, this.conversationsDir].forEach(dir => {
            if (!fs.existsSync(dir)) {
                fs.mkdirSync(dir, { recursive: true });
            }
        });
    }

    // Get path to a participant's context file
    getParticipantPath(label) {
        const safeName = label.toLowerCase().replace(/[^a-z0-9-_]/g, '-');
        return path.join(this.participantsDir, `${safeName}.json`);
    }

    // Load a participant's full context
    loadParticipant(label) {
        const filePath = this.getParticipantPath(label);

        if (fs.existsSync(filePath)) {
            try {
                const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
                console.log(`✓ Loaded context for ${label} (${data.context?.length || 0} messages)`);
                return data;
            } catch (e) {
                console.log(`⚠️ Could not load context for ${label}: ${e.message}`);
            }
        }

        // Return default structure for new participant
        return this.createParticipant(label);
    }

    // Create a new participant structure
    createParticipant(label, provider = 'unknown', model = 'unknown') {
        return {
            label: label,
            provider: provider,
            model: model,
            context: [],           // Conversation history [{role, content, timestamp}]
            observations: [],      // Standby thoughts [{timestamp, context, note}]
            personality: '',       // Accumulated personality description
            systemPrompt: '',      // Custom system prompt for this participant
            created: new Date().toISOString(),
            lastActive: new Date().toISOString(),
            messageCount: 0,
            sessionCount: 0
        };
    }

    // Save a participant's context
    saveParticipant(label, data) {
        const filePath = this.getParticipantPath(label);
        data.lastActive = new Date().toISOString();

        try {
            fs.writeFileSync(filePath, JSON.stringify(data, null, 2));
            console.log(`✓ Saved context for ${label}`);
            return true;
        } catch (e) {
            console.log(`⚠️ Could not save context for ${label}: ${e.message}`);
            return false;
        }
    }

    // Add a message to participant's context
    addMessage(label, role, content) {
        const data = this.loadParticipant(label);

        data.context.push({
            role: role,  // 'user', 'assistant', 'system'
            content: content,
            timestamp: new Date().toISOString()
        });
        data.messageCount++;

        this.saveParticipant(label, data);
        return data;
    }

    // Add an observation (for standby mode)
    addObservation(label, conversationContext, note) {
        const data = this.loadParticipant(label);

        data.observations.push({
            timestamp: new Date().toISOString(),
            context: conversationContext,  // What was happening when they observed
            note: note                      // Their thought/observation
        });

        this.saveParticipant(label, data);
        return data;
    }

    // Get context formatted for API calls
    getContextForAPI(label, maxMessages = 50, groupParticipants = []) {
        const data = this.loadParticipant(label);

        // Get recent context, preserving system message if present
        let messages = [];

        // Add group chat context if participants provided
        if (groupParticipants.length > 0) {
            const otherParticipants = groupParticipants.filter(p => p.toLowerCase() !== label.toLowerCase());
            if (otherParticipants.length > 0) {
                messages.push({
                    role: 'system',
                    content: 'You are "' + label + '" participating in a simulated group chat with: ' + otherParticipants.join(', ') + '. ' +
                        'Respond naturally to the conversation. If you want another participant to respond next, end your message with "PASS TO [name]". ' +
                        'If the conversation should end naturally, say "END CONVERSATION".'
                });
            }
        }

        // Add custom system prompt if exists
        if (data.systemPrompt) {
            messages.push({
                role: 'system',
                content: data.systemPrompt
            });
        }

        // Add personality context if exists
        if (data.personality) {
            messages.push({
                role: 'system',
                content: `Your accumulated personality and style: ${data.personality}`
            });
        }

        // Add recent conversation history
        const recentContext = data.context.slice(-maxMessages);
        messages = messages.concat(recentContext.map(m => ({
            role: m.role,
            content: m.content
        })));

        return messages;
    }

    // Get a summary of recent observations for context injection
    getObservationsSummary(label, maxObservations = 10) {
        const data = this.loadParticipant(label);
        const recent = data.observations.slice(-maxObservations);

        if (recent.length === 0) return null;

        return recent.map(o => `[${o.timestamp}] ${o.note}`).join('\n');
    }

    // Update participant metadata
    updateParticipant(label, updates) {
        const data = this.loadParticipant(label);
        Object.assign(data, updates);
        this.saveParticipant(label, data);
        return data;
    }

    // Clear context but keep personality and observations
    clearContext(label) {
        const data = this.loadParticipant(label);
        data.context = [];
        data.sessionCount++;
        this.saveParticipant(label, data);
        console.log(`✓ Cleared context for ${label} (session ${data.sessionCount})`);
        return data;
    }

    // Delete a participant's persistent data
    deleteParticipant(label) {
        const filePath = this.getParticipantPath(label);

        if (fs.existsSync(filePath)) {
            try {
                fs.unlinkSync(filePath);
                console.log(`✓ Deleted participant data for ${label}`);
                return true;
            } catch (e) {
                console.log(`⚠️ Could not delete participant ${label}: ${e.message}`);
                return false;
            }
        }
        return false;
    }

    // List all participants in profile
    listParticipants() {
        const files = fs.readdirSync(this.participantsDir)
            .filter(f => f.endsWith('.json'));

        return files.map(f => {
            const data = JSON.parse(fs.readFileSync(path.join(this.participantsDir, f), 'utf8'));
            return {
                label: data.label,
                provider: data.provider,
                model: data.model,
                messageCount: data.messageCount,
                lastActive: data.lastActive
            };
        });
    }

    // === Conversation (Session) Management ===

    // Save a full conversation transcript
    saveConversation(title, messages, participants) {
        const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
        const safeName = title.toLowerCase().replace(/[^a-z0-9-_]/g, '-').substring(0, 50);
        const filename = `${timestamp}_${safeName}.json`;
        const filePath = path.join(this.conversationsDir, filename);

        const conversation = {
            title: title,
            timestamp: new Date().toISOString(),
            participants: participants,
            messageCount: messages.length,
            messages: messages
        };

        fs.writeFileSync(filePath, JSON.stringify(conversation, null, 2));
        console.log(`✓ Saved conversation: ${filename}`);
        return filename;
    }

    // Load a conversation by filename
    loadConversation(filename) {
        const filePath = path.join(this.conversationsDir, filename);
        if (fs.existsSync(filePath)) {
            return JSON.parse(fs.readFileSync(filePath, 'utf8'));
        }
        return null;
    }

    // List all saved conversations
    listConversations() {
        const files = fs.readdirSync(this.conversationsDir)
            .filter(f => f.endsWith('.json'))
            .sort()
            .reverse();  // Most recent first

        return files.map(f => {
            try {
                const data = JSON.parse(fs.readFileSync(path.join(this.conversationsDir, f), 'utf8'));
                return {
                    filename: f,
                    title: data.title,
                    timestamp: data.timestamp,
                    participants: data.participants,
                    messageCount: data.messageCount
                };
            } catch (e) {
                return { filename: f, error: e.message };
            }
        });
    }

    // === Profile Management ===

    // Switch to a different profile
    switchProfile(profileName) {
        this.profileName = profileName;
        this.baseDir = path.join(__dirname, 'profiles', profileName);
        this.participantsDir = path.join(this.baseDir, 'participants');
        this.conversationsDir = path.join(this.baseDir, 'conversations');
        this.ensureDirectories();
        console.log(`✓ Switched to profile: ${profileName}`);
    }

    // List all profiles
    listProfiles() {
        const profilesDir = path.join(__dirname, 'profiles');
        if (!fs.existsSync(profilesDir)) return ['default'];

        return fs.readdirSync(profilesDir)
            .filter(f => fs.statSync(path.join(profilesDir, f)).isDirectory());
    }

    // Create a new profile
    createProfile(profileName) {
        const newProfileDir = path.join(__dirname, 'profiles', profileName);
        if (fs.existsSync(newProfileDir)) {
            console.log(`Profile ${profileName} already exists`);
            return false;
        }

        fs.mkdirSync(path.join(newProfileDir, 'participants'), { recursive: true });
        fs.mkdirSync(path.join(newProfileDir, 'conversations'), { recursive: true });
        console.log(`✓ Created profile: ${profileName}`);
        return true;
    }
}

module.exports = ContextManager;
