'use strict';

const { MockProvider } = require('./mock');
const { FailureAnalysisProvider } = require('./provider');

// Provider registry. Select with --provider or the AI_PROVIDER environment variable; the default
// is "mock". Real AI providers are added here in a later phase; until then naming one fails
// loudly rather than quietly falling back to the mock.
const PROVIDERS = {
  mock: (options) => new MockProvider(options),
};

const PLANNED = ['anthropic', 'claude-code', 'foundry'];

function createProvider(name = process.env.AI_PROVIDER || 'mock', options = {}) {
  if (name instanceof FailureAnalysisProvider) return name;
  const key = String(name).toLowerCase();
  if (PROVIDERS[key]) return PROVIDERS[key](options);
  if (PLANNED.includes(key)) {
    throw new Error(`Provider "${key}" is planned but not implemented in this phase. Use "mock".`);
  }
  throw new Error(`Unknown provider "${name}". Available: ${Object.keys(PROVIDERS).join(', ')}`);
}

module.exports = { createProvider, PROVIDERS };
