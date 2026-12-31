// Backend answers for locale-areas.spec.mjs. Their texts are English on purpose, so that any
// German word left on the screen comes from the frontend.
const at = '2026-11-04T10:00:00Z';
const instance = { name: 'Production n8n', baseUrl: 'https://n8n.example.com', status: 'online', version: '1.70.0', latestVersion: '1.71.0', lastSeenAt: at, createdAt: at };

export const instances = [{ ...instance, id: 'demo' }, { ...instance, id: 'staging', name: 'Staging n8n' }];

export const features = Object.fromEntries([
  'diagnostics.report', 'services.catalog', 'services.models', 'services.probes', 'alert.model_shutdown', 'workflow.copy',
  'companion.manage', 'companion.diagnostics.container', 'companion.diagnostics.logs', 'companion.diagnostics.stats',
  'companion.diagnostics.events', 'companion.diagnostics.bundle',
].map(key => [key, true]));

const finding = {
  workflowId: 'wf1', workflowName: 'Order processing', workflowActive: false, nodeName: 'Chat', provider: 'Example AI',
  model: null, level: 'CHECK', reason: null, shutdownDate: '2027-03-01', daysUntilShutdown: 20, effect: 'shutdown',
  replacements: null, hints: [{ provider: 'Example AI', model: null, shutdownDate: null, daysUntilShutdown: null, effect: null }],
};
const usage = { workflowId: 'wf1', workflowName: 'Order processing', workflowActive: true, nodeNames: ['Send mail'] };
const run = {
  id: 'run1', sourceInstanceId: 'demo', targetInstanceId: 'staging', status: 'COMPLETED_WITH_ERRORS',
  startedBy: 'admin', startedAt: at, finishedAt: at, errorMessage: null,
};
const item = { sourceId: 'c1', targetId: null, code: null, message: null };

/** Keyed by method and path without /api and query. */
export const responses = {
  'GET /instances/demo/workflows': [{ id: 'wf1', name: 'Order processing', active: true, lastRunAt: null, lastErrorAt: null }],
  'GET /instances/demo/diagnostics': {
    instanceId: 'demo', generatedAt: at, durationMs: 10, overallStatus: 'FAIL', incomplete: true, incompleteChecks: 1, conclusions: [],
    checks: [{
      id: 'n8n.reachability', category: 'CONNECTIVITY', status: 'FAIL', title: 'Base URL reachability',
      summary: "Host 'n8n.example.com' does not resolve.", hint: null, details: { baseUrl: 'https://n8n.example.com' }, durationMs: 5,
    }],
  },
  'GET /instances/demo/services': {
    instanceId: 'demo', scannedAt: at, workflowCount: 2,
    services: [{
      key: 'mail', category: 'EMAIL', label: 'Mail server', host: 'mail.example.com', credentialType: 'smtp', credentialId: null,
      credentialName: 'Test access', dynamicTargets: true, probe: null, usedBy: [usage],
    }],
  },
  'GET /premium/services/probe-types': [{ credentialType: 'smtp', label: 'SMTP', description: 'Sends a test message.' }],
  'GET /instances/demo/ai-models': { scannedAt: at, listUpdatedAt: '2026-10-01', findings: [finding] },
  'GET /premium/model-shutdowns': {
    generatedAt: at, findings: [{ ...finding, instanceId: 'demo', instanceName: 'Production n8n' }],
    unreadable: [{ instanceId: 'staging', instanceName: 'Staging n8n', reason: 'OFFLINE' }],
  },
  'POST /premium/workflow-copies/preflight': {
    ok: true,
    source: { instanceId: 'demo', name: 'Production n8n', version: '1.70.0' },
    target: { instanceId: 'staging', name: 'Staging n8n', version: 'unknown', workflowCount: 2 },
    checks: [{ key: 'a', status: 'WARN', scope: 'BOTH', message: 'Versions differ.' }],
  },
  'POST /premium/workflow-copies/plan': {
    workflows: [{ sourceId: 'wf1', name: 'Order processing', active: true, action: 'CREATE', reason: 'SELECTED', note: null, allowedActions: ['CREATE', 'SKIP'] }],
    credentials: [{ sourceId: 'c1', name: 'Mail access', type: 'smtp', action: 'PLACEHOLDER', targetId: null, allowedActions: ['PLACEHOLDER', 'MAP'], mapCandidates: [] }],
    communityPackages: [{ name: 'n8n-nodes-example', sourceVersion: '1.0.0', targetVersion: null, action: 'NOT_ALLOWED', workflows: [{ sourceId: 'wf1', name: 'Order processing' }] }],
    tags: [], folders: [], warnings: [],
  },
  'POST /premium/workflow-copies': { id: 'run1', status: 'COMPLETED_WITH_ERRORS' },
  'GET /premium/workflow-copies': [{ ...run, created: 1, updated: 0, skipped: 0, failed: 0 }],
  'GET /premium/workflow-copies/run1': { ...run, items: [{ ...item, kind: 'CREDENTIAL', name: 'Mail access', result: 'CREATED' }] },
  'GET /premium/companion/demo/config': { baseUrl: 'https://companion.example.com', apiKey: '****' },
  'GET /premium/companion/demo/status': {
    configured: true, connected: true, containerStatus: 'running', pinnedVersion: '1.70.0', runningVersion: '1.70.0',
    updating: false, companionVersion: '0.2.0',
    capabilities: ['diagnostics.services', 'diagnostics.container', 'diagnostics.logs', 'diagnostics.stats', 'diagnostics.events', 'diagnostics.host'],
  },
  'GET /premium/companion/demo/versions': { versions: ['1.71.0'] },
  'GET /premium/companion/demo/update-settings': { autoUpdateEnabled: false, scheduledUpdateAt: null },
  'GET /premium/companion/demo/update/history': [{ id: 1, executedAt: at, fromVersion: '1.69.0', toVersion: '1.70.0', status: 'SUCCESS', triggerType: 'MANUAL' }],
  'GET /premium/companion/demo/diagnostics/services': {
    project: 'n8n', services: [{ service: 'n8n', container: 'n8n-1', state: 'running', health: 'healthy', exitCode: 0, image: 'n8n:1.70.0' }],
  },
  'GET /premium/companion/demo/diagnostics/container': {
    service: 'n8n', id: 'abc', name: 'n8n-1', image: 'n8n:1.70.0', imageId: null, createdAt: at, command: [],
    state: { status: 'running', running: true, restarting: false, oomKilled: false, dead: false, exitCode: 0, error: null, startedAt: at, finishedAt: null, health: null },
    restartCount: 0, restartPolicy: 'always', limits: { memoryBytes: null, cpus: null }, ports: [], networks: [], mounts: [], env: [],
  },
  'GET /premium/companion/demo/diagnostics/logs': { service: 'n8n', lines: [{ ts: at, stream: 'stdout', message: 'ready' }], truncated: true, redacted: true, findings: [] },
  'GET /premium/companion/demo/diagnostics/stats': {
    service: 'n8n', cpuPercent: 1.5, memUsageBytes: 1024, memLimitBytes: 2048, memPercent: 50, netRxBytes: 1, netTxBytes: 1,
    blockReadBytes: 1, blockWriteBytes: 1, pids: 3, sampledAt: at,
  },
  'GET /premium/companion/demo/diagnostics/host': {
    docker: null, compose: { version: null }, diskUsage: [], warnings: [], filesystems: [{ label: 'n8n-data', path: '/data', totalBytes: 2048, freeBytes: 1024 }],
  },
  'GET /premium/companion/demo/diagnostics/events': { service: 'n8n', since: '24h', events: [{ time: at, action: 'start', exitCode: null, signal: null, healthStatus: null }] },
};

/**
 * German words in the visible texts and in aria-label, title and placeholder below `root`.
 * Self-contained, because Playwright runs it inside the page.
 */
export function germanTexts(root) {
  const german = /[äöüÄÖÜß]|(?<![\w.-])(?:und|oder|nicht|der|das|wird|werden|ist|mit|von|für|auf|aus|Fehler|Keine?|Instanz(?:en)?|Dienste?|Zustand|Ziel|Termin|Ersatz|Stufe|Knoten|Modelle?|Bericht|Warnung|Vergleich|Quelle|Zugangsdaten|Kopieren|Abbrechen|Speichern|Datum|Verbindung|Zeilen|Aktion|Ordner|Aktualisieren|Herunterladen|Restart-Policy|CPU-Limit|Healthcheck|Block-I\/O)(?![\w.-])/;
  const found = [];
  const walker = root.ownerDocument.createTreeWalker(root, 4 /* text nodes */);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    // Inline scripts of Next.js are no interface text.
    if (!node.parentElement?.closest('script, style')) found.push(node.textContent);
  }
  for (const element of [root, ...root.querySelectorAll('[aria-label], [title], [placeholder]')]) {
    for (const name of ['aria-label', 'title', 'placeholder']) found.push(element.getAttribute(name) ?? '');
  }
  return found.filter(text => german.test(text));
}
