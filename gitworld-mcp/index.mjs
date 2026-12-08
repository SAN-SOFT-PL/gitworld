#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';

function getConfigDir() {
  if (process.platform === 'win32' && process.env.APPDATA) {
    return path.join(process.env.APPDATA, 'GitWorld');
  }
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support', 'GitWorld');
  }
  return path.join(os.homedir(), '.gitworld');
}

function isPidAlive(pid) {
  if (!pid || typeof pid !== 'number') return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function discoverInstance() {
  const dir = path.join(getConfigDir(), 'instances');
  if (!fs.existsSync(dir)) {
    throw new Error('No running GitWorld instance found (~/.gitworld/instances missing). Start GitWorld first.');
  }
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.json'));
  const candidates = [];
  for (const f of files) {
    try {
      const data = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      if (data && data.port && isPidAlive(data.pid)) {
        candidates.push(data);
      }
    } catch {
    }
  }
  if (candidates.length === 0) {
    throw new Error('No live GitWorld backend instance found. Make sure GitWorld is running.');
  }
  candidates.sort((a, b) => String(b.startedAt || '').localeCompare(String(a.startedAt || '')));
  return candidates[0];
}

async function apiRequest(method, apiPath, body) {
  const inst = discoverInstance();
  const url = `http://127.0.0.1:${inst.port}${apiPath}`;
  const headers = { 'Content-Type': 'application/json' };
  if (inst.token) {
    headers['X-App-Token'] = inst.token;
  }
  const res = await fetch(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let parsed = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }
  if (!res.ok) {
    const msg = parsed?.message || parsed?.error || text || `HTTP ${res.status}`;
    throw new Error(`GitWorld API error (${res.status}): ${msg}`);
  }
  return parsed;
}

async function resolveSessionId(sessionId, repoPath) {
  if (sessionId) return sessionId;
  if (process.env.GITWORLD_SESSION_ID) return process.env.GITWORLD_SESSION_ID;
  const q = repoPath ? `?repoPath=${encodeURIComponent(repoPath)}` : '';
  const sessions = await apiRequest('GET', `/api/sessions${q}`);
  if (!Array.isArray(sessions) || sessions.length === 0) {
    throw new Error('No Smart Sessions found. Click "Get Smart Session" in GitWorld first.');
  }
  return sessions[0].id;
}

const TOOLS = [
  {
    name: 'list_sessions',
    description: 'List Smart Sessions in GitWorld, sorted by most recently updated, with open comment counts.',
    inputSchema: {
      type: 'object',
      properties: {
        repoPath: { type: 'string', description: 'Optional repository path filter.' }
      }
    }
  },
  {
    name: 'list_reviews',
    description: 'List review comments for a Smart Session (defaults to the most recently active session).',
    inputSchema: {
      type: 'object',
      properties: {
        sessionId: { type: 'string', description: 'Smart Session ID (e.g. s-1a2b3c4d). Optional.' },
        status: { type: 'string', enum: ['open', 'resolved', 'all'], description: 'Filter by status (default: open).' },
        filePath: { type: 'string', description: 'Optional file path filter.' }
      }
    }
  },
  {
    name: 'wait_for_review',
    description: 'Long-poll for new or updated open review comments in a Smart Session. Returns immediately if matching open comments exist, or waits up to timeoutSeconds (default 55s) until the user adds/reopens a comment in SmartView.',
    inputSchema: {
      type: 'object',
      properties: {
        sessionId: { type: 'string', description: 'Smart Session ID (optional, defaults to latest).' },
        after: { type: 'string', description: 'Optional ISO-8601 timestamp; only return open comments updated after this time.' },
        timeoutSeconds: { type: 'integer', description: 'Max seconds to wait (1-120, default: 55).' }
      }
    }
  },
  {
    name: 'get_review_thread',
    description: 'Get full details and reply thread of a specific review comment.',
    inputSchema: {
      type: 'object',
      properties: {
        reviewId: { type: 'string', description: 'Review comment ID (e.g. r-1a2b3c4d).' }
      },
      required: ['reviewId']
    }
  },
  {
    name: 'reply_to_review',
    description: 'Post an agent reply to a review comment thread in SmartView and optionally resolve it.',
    inputSchema: {
      type: 'object',
      properties: {
        reviewId: { type: 'string', description: 'Review comment ID.' },
        message: { type: 'string', description: 'Reply message to show in the thread.' },
        resolve: { type: 'boolean', description: 'Whether to mark the comment resolved (default: false).' }
      },
      required: ['reviewId', 'message']
    }
  },
  {
    name: 'resolve_review',
    description: 'Mark a review comment as resolved.',
    inputSchema: {
      type: 'object',
      properties: {
        reviewId: { type: 'string', description: 'Review comment ID.' }
      },
      required: ['reviewId']
    }
  },
  {
    name: 'reopen_review',
    description: 'Reopen a previously resolved review comment.',
    inputSchema: {
      type: 'object',
      properties: {
        reviewId: { type: 'string', description: 'Review comment ID.' }
      },
      required: ['reviewId']
    }
  },
  {
    name: 'add_review_comment',
    description: 'Add a new agent comment or question at a file/line in a Smart Session.',
    inputSchema: {
      type: 'object',
      properties: {
        sessionId: { type: 'string', description: 'Smart Session ID (optional, defaults to latest).' },
        filePath: { type: 'string', description: 'Relative file path in repository.' },
        line: { type: 'integer', description: 'Optional 1-based start line number.' },
        endLine: { type: 'integer', description: 'Optional 1-based end line number for multi-line comments.' },
        side: { type: 'string', enum: ['unstaged', 'staged', 'commit'], description: 'Diff side (default: unstaged).' },
        text: { type: 'string', description: 'Comment text.' }
      },
      required: ['filePath', 'text']
    }
  },
  {
    name: 'get_active_context',
    description: 'Get the currently active Smart Session context (repoPath, activeFile, activeLine, activeSide).',
    inputSchema: {
      type: 'object',
      properties: {
        sessionId: { type: 'string', description: 'Smart Session ID (optional, defaults to latest).' }
      }
    }
  },
  {
    name: 'focus_file_in_ui',
    description: 'Switch the SmartView UI for a Smart Session to focus a specific file and optional line.',
    inputSchema: {
      type: 'object',
      properties: {
        sessionId: { type: 'string', description: 'Smart Session ID (optional, defaults to latest).' },
        filePath: { type: 'string', description: 'Relative file path to open in SmartView.' },
        line: { type: 'integer', description: 'Optional line number to highlight.' },
        side: { type: 'string', enum: ['unstaged', 'staged'], description: 'Working tree side (default: unstaged).' }
      },
      required: ['filePath']
    }
  }
];

async function callTool(name, args = {}) {
  switch (name) {
    case 'list_sessions': {
      const q = args.repoPath ? `?repoPath=${encodeURIComponent(args.repoPath)}` : '';
      return await apiRequest('GET', `/api/sessions${q}`);
    }
    case 'list_reviews': {
      const sid = await resolveSessionId(args.sessionId);
      const params = new URLSearchParams();
      params.set('status', args.status || 'open');
      if (args.filePath) params.set('filePath', args.filePath);
      return await apiRequest('GET', `/api/sessions/${encodeURIComponent(sid)}/reviews?${params.toString()}`);
    }
    case 'wait_for_review': {
      const sid = await resolveSessionId(args.sessionId);
      const params = new URLSearchParams();
      if (args.after) params.set('after', args.after);
      if (args.timeoutSeconds != null) params.set('timeoutSeconds', String(args.timeoutSeconds));
      const q = params.toString();
      return await apiRequest('GET', `/api/sessions/${encodeURIComponent(sid)}/wait${q ? '?' + q : ''}`);
    }
    case 'get_review_thread': {
      return await apiRequest('GET', `/api/reviews/${encodeURIComponent(args.reviewId)}`);
    }
    case 'reply_to_review': {
      return await apiRequest('POST', `/api/reviews/${encodeURIComponent(args.reviewId)}/reply`, {
        author: 'agent',
        message: args.message,
        resolve: Boolean(args.resolve)
      });
    }
    case 'resolve_review': {
      return await apiRequest('PATCH', `/api/reviews/${encodeURIComponent(args.reviewId)}`, {
        status: 'resolved'
      });
    }
    case 'reopen_review': {
      return await apiRequest('PATCH', `/api/reviews/${encodeURIComponent(args.reviewId)}`, {
        status: 'open'
      });
    }
    case 'add_review_comment': {
      const sid = await resolveSessionId(args.sessionId);
      return await apiRequest('POST', `/api/sessions/${encodeURIComponent(sid)}/reviews`, {
        filePath: args.filePath,
        line: args.line ?? null,
        endLine: args.endLine ?? null,
        side: args.side || 'unstaged',
        author: 'agent',
        text: args.text
      });
    }
    case 'get_active_context': {
      const sid = await resolveSessionId(args.sessionId);
      const detail = await apiRequest('GET', `/api/sessions/${encodeURIComponent(sid)}`);
      return detail.session;
    }
    case 'focus_file_in_ui': {
      const sid = await resolveSessionId(args.sessionId);
      return await apiRequest('PATCH', `/api/sessions/${encodeURIComponent(sid)}/context`, {
        activeFile: args.filePath,
        activeLine: args.line ?? null,
        activeSide: args.side || 'unstaged',
        broadcastFocus: true
      });
    }
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

function send(obj) {
  process.stdout.write(JSON.stringify(obj) + '\n');
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });

rl.on('line', async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let req;
  try {
    req = JSON.parse(trimmed);
  } catch {
    return;
  }
  const { id, method, params } = req;
  if (id === undefined || id === null) {
    return;
  }
  try {
    if (method === 'initialize') {
      send({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: params?.protocolVersion || '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: { name: 'gitworld-mcp', version: '1.0.0' }
        }
      });
    } else if (method === 'ping') {
      send({ jsonrpc: '2.0', id, result: {} });
    } else if (method === 'tools/list') {
      send({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
    } else if (method === 'tools/call') {
      const result = await callTool(params?.name, params?.arguments || {});
      send({
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(result, null, 2) }]
        }
      });
    } else {
      send({
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Method not found: ${method}` }
      });
    }
  } catch (err) {
    send({
      jsonrpc: '2.0',
      id,
      result: {
        isError: true,
        content: [{ type: 'text', text: err instanceof Error ? err.message : String(err) }]
      }
    });
  }
});
