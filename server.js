const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const app = express();

const PORT = process.env.PORT || 'passenger';
const SESSIONS_DIR = path.join(__dirname, 'sessions');
const BACKUPS_DIR = path.join(SESSIONS_DIR, 'backups');
const LOGS_DIR = path.join(__dirname, 'logs');
const SESSION_TTL_MS = Number(process.env.SESSION_TTL_HOURS || 8) * 60 * 60 * 1000;
const LOCK_TTL_MS = 10 * 60 * 1000;
const HISTORY_LIMIT = 50;
const COMMENTS_LIMIT = 100;
const SERVER_VERSIONS_LIMIT = 30;
const AUTO_SERVER_VERSION_MIN_INTERVAL_MS = 5 * 60 * 1000;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_FAILURES = 8;

for (const dir of [SESSIONS_DIR, BACKUPS_DIR, LOGS_DIR]) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

app.use(express.json({ limit: '50mb' }));
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});
app.use(['/sessions', '/logs'], (req, res) => res.status(404).send('Not found'));
app.use(express.static(__dirname));

const ENC_KEY_HEX = process.env.SESSION_ENCRYPTION_KEY || null;
const ENC_KEY = ENC_KEY_HEX ? Buffer.from(ENC_KEY_HEX, 'hex') : null;

if (!ENC_KEY) {
  console.warn('[securite] SESSION_ENCRYPTION_KEY non definie : sessions stockees en clair.');
} else if (ENC_KEY.length !== 32) {
  console.error('SESSION_ENCRYPTION_KEY invalide : 64 caracteres hexadecimaux attendus.');
  process.exit(1);
} else {
  console.log('[securite] Chiffrement AES-256-GCM des sessions active.');
}

const activeTokens = new Map();
const loadedSessions = {};
const loginFailures = new Map();
const LOG_FILE = path.join(LOGS_DIR, `access_${new Date().toISOString().slice(0, 10)}.log`);

function encryptData(plaintext) {
  if (!ENC_KEY) return plaintext;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', ENC_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return Buffer.concat([iv, authTag, encrypted]).toString('base64');
}

function decryptData(ciphertext) {
  if (!ENC_KEY) return ciphertext;
  try {
    const buf = Buffer.from(ciphertext, 'base64');
    const iv = buf.subarray(0, 12);
    const authTag = buf.subarray(12, 28);
    const encrypted = buf.subarray(28);
    const decipher = crypto.createDecipheriv('aes-256-gcm', ENC_KEY, iv);
    decipher.setAuthTag(authTag);
    return decipher.update(encrypted, undefined, 'utf8') + decipher.final('utf8');
  } catch (err) {
    return ciphertext;
  }
}

function auditLog(action, { sessionCode, username, role, ip, details } = {}) {
  const ts = new Date().toISOString().replace('T', ' ').slice(0, 19);
  const parts = [
    `[${ts}]`,
    action.padEnd(18),
    sessionCode ? `session=${sessionCode}` : '',
    username ? `user="${username}"` : '',
    role ? `role=${role}` : '',
    ip ? `ip=${ip}` : '',
    details ? `| ${details}` : '',
  ].filter(Boolean);
  const line = parts.join('  ') + '\n';
  fs.appendFile(LOG_FILE, line, () => {});
  console.log(line.trimEnd());
}

function safeCode(sessionCode) {
  return String(sessionCode || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 80);
}

function clientIp(req) {
  return (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const digest = crypto.pbkdf2Sync(String(password), salt, 210000, 32, 'sha256').toString('hex');
  return `pbkdf2_sha256$210000$${salt}$${digest}`;
}

function verifyPassword(password, stored) {
  if (!stored) return false;
  if (typeof stored === 'string' && stored.startsWith('pbkdf2_sha256$')) {
    const [, iterations, salt, digest] = stored.split('$');
    const candidate = crypto.pbkdf2Sync(String(password), salt, Number(iterations), 32, 'sha256');
    return crypto.timingSafeEqual(Buffer.from(digest, 'hex'), candidate);
  }
  return String(password) === String(stored);
}

function passwordIsDefault(role, stored) {
  return verifyPassword(defaultPasswords()[role], stored);
}

function hasDefaultPasswords(session) {
  return Object.keys(defaultPasswords()).some(role => passwordIsDefault(role, session.passwords[role]));
}

function weakPasswordReason(role, value) {
  const password = String(value || '');
  if (password.length < 8) return '8 caracteres minimum';
  if (defaultPasswords()[role] && password.toLowerCase() === defaultPasswords()[role].toLowerCase()) return 'ne pas reutiliser le code par defaut';
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) return 'inclure au moins une lettre et un chiffre';
  return null;
}

function loginFailureKey(req, sessionCode) {
  return `${clientIp(req)}:${sessionCode}`;
}

function isLoginLimited(req, sessionCode) {
  const key = loginFailureKey(req, sessionCode);
  const record = loginFailures.get(key);
  if (!record) return false;
  if (Date.now() - record.firstAt > LOGIN_WINDOW_MS) {
    loginFailures.delete(key);
    return false;
  }
  return record.count >= LOGIN_MAX_FAILURES;
}

function recordLoginFailure(req, sessionCode) {
  const key = loginFailureKey(req, sessionCode);
  const now = Date.now();
  const record = loginFailures.get(key);
  if (!record || now - record.firstAt > LOGIN_WINDOW_MS) {
    loginFailures.set(key, { count: 1, firstAt: now });
  } else {
    record.count += 1;
  }
}

function clearLoginFailures(req, sessionCode) {
  loginFailures.delete(loginFailureKey(req, sessionCode));
}

function defaultPasswords() {
  return {
    guru: 'guru',
    reader: 'lecteur',
    '6e': 'sixieme',
    '5e': 'cinquieme',
    '4e': 'quatrieme',
    '3e': 'troisieme',
  };
}

function defaultWorkflow() {
  return {
    status: 'draft',
    updatedAt: null,
    updatedBy: null,
  };
}

function defaultEstablishment() {
  const currentYear = new Date().getFullYear();
  return {
    name: 'Etablissement',
    city: '',
    academy: '',
    schoolYear: `${currentYear}-${currentYear + 1}`,
    activeLevels: ['6e', '5e', '4e', '3e'],
    commonOptions: ['SECTION SPORTIVE', 'BILANGUE', 'THEATRE', 'EURO ANGLAIS', 'LCE', 'CLASSE ORCHESTRE'],
  };
}

function normalizeEstablishment(value) {
  const base = defaultEstablishment();
  const raw = value && typeof value === 'object' ? value : {};
  const levels = Array.isArray(raw.activeLevels) ? raw.activeLevels : base.activeLevels;
  const allowedLevels = ['6e', '5e', '4e', '3e'];
  return {
    name: String(raw.name || base.name).trim().slice(0, 120) || base.name,
    city: String(raw.city || '').trim().slice(0, 120),
    academy: String(raw.academy || '').trim().slice(0, 120),
    schoolYear: String(raw.schoolYear || base.schoolYear).trim().slice(0, 30) || base.schoolYear,
    activeLevels: levels.filter(level => allowedLevels.includes(level)).length ? levels.filter(level => allowedLevels.includes(level)) : base.activeLevels,
    commonOptions: Array.isArray(raw.commonOptions)
      ? raw.commonOptions.map(x => String(x || '').trim().toUpperCase()).filter(Boolean).slice(0, 40)
      : base.commonOptions,
  };
}

function normalizeWorkflow(workflow) {
  if (!workflow || typeof workflow !== 'object') return defaultWorkflow();
  const allowed = new Set(['draft', 'submitted', 'validated']);
  return {
    status: allowed.has(workflow.status) ? workflow.status : 'draft',
    updatedAt: workflow.updatedAt || null,
    updatedBy: workflow.updatedBy || null,
  };
}

function ensureLevel(session, level) {
  if (!session.levels[level]) {
    session.levels[level] = {
      state: null,
      history: [],
      revision: 0,
      updatedAt: null,
      updatedBy: null,
      workflow: defaultWorkflow(),
      comments: [],
      guruNote: '',
      lastAutoVersionAt: 0,
      lock: null,
    };
  }
  if (!session.levels[level].workflow) {
    session.levels[level].workflow = defaultWorkflow();
  }
  if (!Array.isArray(session.levels[level].comments)) {
    session.levels[level].comments = [];
  }
  if (typeof session.levels[level].guruNote !== 'string') {
    session.levels[level].guruNote = '';
  }
  if (!Number.isFinite(Number(session.levels[level].lastAutoVersionAt))) {
    session.levels[level].lastAutoVersionAt = 0;
  }
  return session.levels[level];
}

function normalizeLoadedSession(parsed) {
  const session = {
    levels: parsed.levels || {},
    passwords: Object.assign(defaultPasswords(), parsed.passwords || {}),
    establishment: normalizeEstablishment(parsed.establishment),
    serverVersions: Array.isArray(parsed.serverVersions) ? parsed.serverVersions.slice(0, SERVER_VERSIONS_LIMIT) : [],
    users: {},
    lastBackupTime: parsed.lastBackupTime || 0,
  };

  for (const level of Object.keys(session.levels)) {
    const entry = session.levels[level] || {};
    session.levels[level] = {
      state: entry.state || null,
      history: Array.isArray(entry.history) ? entry.history : [],
      revision: Number(entry.revision || entry.rev || entry.history?.length || 0),
      updatedAt: entry.updatedAt || null,
      updatedBy: entry.updatedBy || null,
      workflow: normalizeWorkflow(entry.workflow),
      comments: Array.isArray(entry.comments) ? entry.comments.slice(-COMMENTS_LIMIT) : [],
      guruNote: typeof entry.guruNote === 'string' ? entry.guruNote : '',
      lastAutoVersionAt: Number(entry.lastAutoVersionAt || 0),
      lock: null,
    };
  }

  return session;
}

function loadSession(sessionCode) {
  const code = safeCode(sessionCode);
  if (!code) return null;
  if (loadedSessions[code]) return loadedSessions[code];

  const filePath = path.join(SESSIONS_DIR, `${code}.json`);
  if (fs.existsSync(filePath)) {
    try {
      const raw = fs.readFileSync(filePath, 'utf8');
      loadedSessions[code] = normalizeLoadedSession(JSON.parse(decryptData(raw)));
      return loadedSessions[code];
    } catch (err) {
      console.error(`Erreur chargement session ${code}:`, err);
    }
  }

  loadedSessions[code] = normalizeLoadedSession({ levels: {}, passwords: defaultPasswords() });
  return loadedSessions[code];
}

function serializableSession(session) {
  const levels = {};
  for (const [level, entry] of Object.entries(session.levels)) {
    levels[level] = {
      state: entry.state,
      history: entry.history || [],
      revision: entry.revision || 0,
      updatedAt: entry.updatedAt || null,
      updatedBy: entry.updatedBy || null,
      workflow: normalizeWorkflow(entry.workflow),
      comments: Array.isArray(entry.comments) ? entry.comments.slice(-COMMENTS_LIMIT) : [],
      guruNote: typeof entry.guruNote === 'string' ? entry.guruNote : '',
      lastAutoVersionAt: Number(entry.lastAutoVersionAt || 0),
    };
  }
  return {
    establishment: normalizeEstablishment(session.establishment),
    levels,
    passwords: session.passwords,
    serverVersions: Array.isArray(session.serverVersions) ? session.serverVersions.slice(0, SERVER_VERSIONS_LIMIT) : [],
    lastBackupTime: session.lastBackupTime || 0,
  };
}

function exportableSession(sessionCode, session) {
  const data = serializableSession(session);
  delete data.passwords;
  return {
    _type: 'confection-classes-server-export',
    version: 1,
    sessionCode,
    exportedAt: new Date().toISOString(),
    levels: data.levels,
    establishment: data.establishment,
  };
}

function saveSession(sessionCode) {
  const session = loadedSessions[sessionCode];
  if (!session) return;

  const plaintext = JSON.stringify(serializableSession(session), null, 2);
  fs.writeFileSync(path.join(SESSIONS_DIR, `${sessionCode}.json`), encryptData(plaintext), 'utf8');

  const now = Date.now();
  if (now - (session.lastBackupTime || 0) > 10 * 60 * 1000) {
    session.lastBackupTime = now;
    const dateStr = new Date().toISOString().replace(/:/g, '-').slice(0, 16).replace('T', '_');
    const backupPath = path.join(BACKUPS_DIR, `${sessionCode}_${dateStr}.json`);
    fs.writeFileSync(backupPath, encryptData(plaintext), 'utf8');
  }
}

function purgeSessionFiles(sessionCode) {
  const code = safeCode(sessionCode);
  const removed = { session: false, backups: 0, logLines: 0 };
  if (!code) return removed;

  const sessionFile = path.join(SESSIONS_DIR, `${code}.json`);
  if (fs.existsSync(sessionFile)) {
    fs.unlinkSync(sessionFile);
    removed.session = true;
  }

  for (const file of fs.readdirSync(BACKUPS_DIR)) {
    if (file.startsWith(`${code}_`) && file.endsWith('.json')) {
      fs.unlinkSync(path.join(BACKUPS_DIR, file));
      removed.backups += 1;
    }
  }

  for (const file of fs.readdirSync(LOGS_DIR)) {
    if (!/^access_\d{4}-\d{2}-\d{2}\.log$/.test(file)) continue;
    const filePath = path.join(LOGS_DIR, file);
    const lines = fs.readFileSync(filePath, 'utf8').split('\n');
    const kept = lines.filter(line => !line.includes(`session=${code}`));
    removed.logLines += lines.length - kept.length;
    fs.writeFileSync(filePath, kept.join('\n'), 'utf8');
  }

  for (const [token, auth] of activeTokens.entries()) {
    if (auth.sessionCode === code) activeTokens.delete(token);
  }
  for (const key of loginFailures.keys()) {
    if (key.endsWith(`:${code}`)) loginFailures.delete(key);
  }
  delete loadedSessions[code];
  return removed;
}

function studentCountForSnapshot(snapshot) {
  return Object.values(snapshot?.data?.studentsByLevel || {})
    .reduce((sum, arr) => sum + (Array.isArray(arr) ? arr.length : 0), 0);
}

function makeServerVersion({ snapshot, name, auth, level = null, automatic = false }) {
  return {
    id: crypto.randomBytes(12).toString('hex'),
    name: String(name || snapshot?.name || 'Sauvegarde serveur').trim().slice(0, 120),
    savedAt: new Date().toISOString(),
    username: auth?.username || 'Serveur',
    role: auth?.role || 'system',
    level,
    automatic,
    studentCount: studentCountForSnapshot(snapshot),
    snapshot,
  };
}

function snapshotForLevel(entry, level, name) {
  const source = entry?.state;
  if (!source || source._type !== 'confection-classes-version') return null;
  return {
    _type: source._type,
    v: source.v || 3,
    name,
    savedAt: new Date().toISOString(),
    data: {
      studentsByLevel: { [level]: source.data?.studentsByLevel?.[level] || [] },
      structByLevel: { [level]: source.data?.structByLevel?.[level] || [] },
    },
    behaviour: { [level]: source.behaviour?.[level] || {} },
    studentMeta: { [level]: source.studentMeta?.[level] || {} },
    relations: { [level]: source.relations?.[level] || [] },
    customOptions: { [level]: source.customOptions?.[level] || [] },
    config: { [level]: source.config?.[level] || {} },
    locks: { [level]: source.locks?.[level] || {} },
    classLocks: { [level]: source.classLocks?.[level] || [] },
    level,
    resultByLevel: { [level]: source.resultByLevel?.[level] || null },
  };
}

function addServerVersion(session, version) {
  session.serverVersions = [version, ...(session.serverVersions || [])].slice(0, SERVER_VERSIONS_LIMIT);
}

function maybeAutoServerVersion(session, entry, level, auth, reason) {
  if (!entry?.state) return null;
  const now = Date.now();
  if (now - Number(entry.lastAutoVersionAt || 0) < AUTO_SERVER_VERSION_MIN_INTERVAL_MS) return null;
  const name = `(auto) ${level} - ${reason} - ${new Date().toLocaleString('fr-FR', { timeZone: 'Europe/Paris' })}`;
  const snapshot = snapshotForLevel(entry, level, name);
  if (!snapshot) return null;
  const version = makeServerVersion({ snapshot, name, auth, level, automatic: true });
  addServerVersion(session, version);
  entry.lastAutoVersionAt = now;
  return version;
}

function cleanupLocks(session) {
  const now = Date.now();
  for (const entry of Object.values(session.levels)) {
    if (entry.lock && entry.lock.expiresAt <= now) entry.lock = null;
  }
}

function publicLocks(session, auth) {
  cleanupLocks(session);
  const locks = {};
  for (const [level, entry] of Object.entries(session.levels)) {
    if (entry.lock) {
      locks[level] = {
        username: entry.lock.username,
        expiresAt: entry.lock.expiresAt,
        isMine: entry.lock.token === auth.token,
      };
    }
  }
  return locks;
}

function visibleLevels(session, auth) {
  const levels = {};
  for (const [level, entry] of Object.entries(session.levels)) {
    if (auth.role !== 'guru' && auth.role !== 'reader' && auth.role !== level) continue;
    levels[level] = {
      state: entry.state,
      revision: entry.revision || 0,
      updatedAt: entry.updatedAt || null,
      updatedBy: entry.updatedBy || null,
      workflow: normalizeWorkflow(entry.workflow),
      hasHistory: (entry.history || []).length > 0,
      commentCount: Array.isArray(entry.comments) ? entry.comments.length : 0,
      latestCommentAt: Array.isArray(entry.comments) && entry.comments.length ? entry.comments[entry.comments.length - 1].createdAt : null,
      guruNote: auth.role === 'guru' ? (entry.guruNote || '') : undefined,
    };
  }
  return levels;
}

function securityPayload(session, auth) {
  if (auth.role !== 'guru') return null;
  return {
    defaultPasswordsActive: hasDefaultPasswords(session),
  };
}

function publicEstablishment(session) {
  return normalizeEstablishment(session.establishment);
}

function activeUsers(session) {
  const now = Date.now();
  for (const [token, user] of Object.entries(session.users || {})) {
    if (user.expiresAt <= now) delete session.users[token];
  }
  return Object.values(session.users || {}).map(({ username, role, lastSeenAt }) => ({ username, role, lastSeenAt }));
}

function cookieOptions(req) {
  return {
    httpOnly: true,
    sameSite: 'strict',
    secure: req.secure || req.headers['x-forwarded-proto'] === 'https',
    maxAge: SESSION_TTL_MS,
    path: '/',
  };
}

function readCookie(req, name) {
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return decodeURIComponent(rest.join('='));
  }
  return null;
}

function authMiddleware(req, res, next) {
  const token = readCookie(req, 'cc_session') || (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const auth = token ? activeTokens.get(token) : null;
  if (!auth || auth.expiresAt <= Date.now()) {
    if (token) activeTokens.delete(token);
    return res.status(401).json({ error: 'Session expiree ou absente.' });
  }

  auth.expiresAt = Date.now() + SESSION_TTL_MS;
  auth.lastSeenAt = new Date().toISOString();
  req.auth = Object.assign({ token }, auth);

  const session = loadSession(auth.sessionCode);
  if (session?.users?.[token]) {
    session.users[token].expiresAt = auth.expiresAt;
    session.users[token].lastSeenAt = auth.lastSeenAt;
  }
  next();
}

function csrfMiddleware(req, res, next) {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();
  const expected = req.auth?.csrfToken;
  const actual = req.headers['x-csrf-token'];
  if (!expected || actual !== expected) {
    auditLog('CSRF_REJECTED', {
      sessionCode: req.auth?.sessionCode,
      username: req.auth?.username,
      role: req.auth?.role,
      ip: clientIp(req),
      details: `${req.method} ${req.path}`,
    });
    return res.status(403).json({ error: 'Jeton de securite invalide. Rechargez la page.' });
  }
  next();
}

function requireSession(req, res, next) {
  const code = safeCode(req.params.code);
  if (!code || code !== req.auth.sessionCode) {
    return res.status(403).json({ error: 'Acces refuse a cette session.' });
  }
  req.sessionCode = code;
  req.sessionData = loadSession(code);
  cleanupLocks(req.sessionData);
  next();
}

function canEdit(auth, level, entry = null) {
  if (auth.role === 'guru') return true;
  if (auth.role === 'reader') return false;
  if (auth.role !== level) return false;
  const status = normalizeWorkflow(entry?.workflow).status;
  return status === 'draft';
}

function canAccessLevel(auth, level) {
  return auth.role === 'guru' || auth.role === 'reader' || auth.role === level;
}

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'Outil_confection_classes copie.html'));
});

app.post('/api/login', (req, res) => {
  const sessionCode = safeCode(req.body.sessionCode);
  const password = String(req.body.password || '').trim();
  const username = String(req.body.username || 'Enseignant').trim().slice(0, 80) || 'Enseignant';

  if (!sessionCode || !password) {
    return res.status(400).json({ error: 'Code de session et mot de passe obligatoires.' });
  }
  if (isLoginLimited(req, sessionCode)) {
    auditLog('AUTH_LIMITED', { sessionCode, username, ip: clientIp(req), details: 'trop de tentatives' });
    return res.status(429).json({ error: 'Trop de tentatives. Reessayez dans quelques minutes.' });
  }

  const session = loadSession(sessionCode);
  const role = Object.keys(defaultPasswords()).find(key => verifyPassword(password, session.passwords[key]));

  if (!role) {
    recordLoginFailure(req, sessionCode);
    auditLog('AUTH_FAILURE', { sessionCode, username, ip: clientIp(req), details: 'code invalide' });
    return res.status(401).json({ error: 'Code d acces incorrect pour cette session.' });
  }
  clearLoginFailures(req, sessionCode);

  const token = crypto.randomBytes(32).toString('hex');
  const auth = {
    sessionCode,
    username,
    role,
    csrfToken: crypto.randomBytes(24).toString('hex'),
    expiresAt: Date.now() + SESSION_TTL_MS,
    lastSeenAt: new Date().toISOString(),
  };
  activeTokens.set(token, auth);
  session.users[token] = { username, role, expiresAt: auth.expiresAt, lastSeenAt: auth.lastSeenAt };

  auditLog('AUTH_SUCCESS', { sessionCode, username, role, ip: clientIp(req) });
  res.cookie('cc_session', token, cookieOptions(req));
  res.json({
    sessionCode,
    role,
    username,
    levels: visibleLevels(session, { role, token }),
    locks: publicLocks(session, { role, token }),
    users: activeUsers(session),
    establishment: publicEstablishment(session),
    passwords: role === 'guru' ? session.passwords : null,
    security: securityPayload(session, { role }),
    csrfToken: auth.csrfToken,
  });
});

app.post('/api/logout', authMiddleware, csrfMiddleware, (req, res) => {
  const session = loadSession(req.auth.sessionCode);
  delete session.users[req.auth.token];
  for (const entry of Object.values(session.levels)) {
    if (entry.lock?.token === req.auth.token) entry.lock = null;
  }
  activeTokens.delete(req.auth.token);
  auditLog('LOGOUT', { sessionCode: req.auth.sessionCode, username: req.auth.username, role: req.auth.role, ip: clientIp(req) });
  res.clearCookie('cc_session', { path: '/' });
  res.json({ ok: true });
});

app.get('/api/session/:code', authMiddleware, requireSession, (req, res) => {
  const session = req.sessionData;
  res.json({
    sessionCode: req.sessionCode,
    role: req.auth.role,
    username: req.auth.username,
    levels: visibleLevels(session, req.auth),
    locks: publicLocks(session, req.auth),
    users: activeUsers(session),
    establishment: publicEstablishment(session),
    passwords: req.auth.role === 'guru' ? session.passwords : null,
    security: securityPayload(session, req.auth),
  });
});

app.post('/api/session/:code/level/:level/lock', authMiddleware, csrfMiddleware, requireSession, (req, res) => {
  const level = req.params.level;
  const session = req.sessionData;
  const entry = ensureLevel(session, level);
  if (!canEdit(req.auth, level, entry)) return res.status(403).json({ error: `Vous ne pouvez pas modifier le niveau ${level}.` });

  const action = req.body.action === 'release' ? 'release' : 'acquire';
  cleanupLocks(session);

  if (action === 'release') {
    if (entry.lock?.token === req.auth.token || req.auth.role === 'guru') entry.lock = null;
    auditLog('RELEASE_LOCK', { sessionCode: req.sessionCode, username: req.auth.username, role: req.auth.role, ip: clientIp(req), details: `level=${level}` });
    return res.json({ ok: true, locks: publicLocks(session, req.auth) });
  }

  if (entry.lock && entry.lock.token !== req.auth.token) {
    return res.status(409).json({ error: `Niveau verrouille par ${entry.lock.username}.`, lock: entry.lock });
  }

  entry.lock = {
    token: req.auth.token,
    username: req.auth.username,
    role: req.auth.role,
    expiresAt: Date.now() + LOCK_TTL_MS,
  };
  auditLog('ACQUIRE_LOCK', { sessionCode: req.sessionCode, username: req.auth.username, role: req.auth.role, ip: clientIp(req), details: `level=${level}` });
  res.json({ ok: true, locks: publicLocks(session, req.auth) });
});

app.put('/api/session/:code/level/:level', authMiddleware, csrfMiddleware, requireSession, (req, res) => {
  const level = req.params.level;
  const session = req.sessionData;
  const entry = ensureLevel(session, level);
  if (!canEdit(req.auth, level, entry)) return res.status(403).json({ error: `Vous ne pouvez pas modifier le niveau ${level}.` });
  cleanupLocks(session);

  if (entry.lock && entry.lock.token !== req.auth.token) {
    return res.status(409).json({ error: `Niveau verrouille par ${entry.lock.username}.` });
  }

  const baseRevision = Number(req.body.baseRevision ?? entry.revision);
  if (entry.revision && baseRevision !== entry.revision) {
    return res.status(409).json({
      error: 'Une version plus recente existe deja sur le serveur.',
      revision: entry.revision,
      state: entry.state,
    });
  }

  if (entry.state) {
    entry.history.unshift({
      savedAt: new Date().toISOString(),
      username: req.auth.username,
      revision: entry.revision,
      state: entry.state,
    });
    entry.history = entry.history.slice(0, HISTORY_LIMIT);
  }

  entry.state = req.body.state || null;
  entry.revision = (entry.revision || 0) + 1;
  entry.updatedAt = new Date().toISOString();
  entry.updatedBy = req.auth.username;
  if (entry.lock?.token === req.auth.token) entry.lock.expiresAt = Date.now() + LOCK_TTL_MS;

  saveSession(req.sessionCode);
  maybeAutoServerVersion(session, entry, level, req.auth, 'sauvegarde');
  saveSession(req.sessionCode);
  auditLog('UPDATE_LEVEL', { sessionCode: req.sessionCode, username: req.auth.username, role: req.auth.role, ip: clientIp(req), details: `level=${level} rev=${entry.revision}` });

  res.json({
    ok: true,
    level,
    revision: entry.revision,
    updatedAt: entry.updatedAt,
    updatedBy: entry.updatedBy,
    hasHistory: entry.history.length > 0,
    locks: publicLocks(session, req.auth),
  });
});

app.post('/api/session/:code/level/:level/restore', authMiddleware, csrfMiddleware, requireSession, (req, res) => {
  const level = req.params.level;
  const session = req.sessionData;
  const entry = session.levels[level];
  if (!canEdit(req.auth, level, entry)) return res.status(403).json({ error: `Vous ne pouvez pas restaurer le niveau ${level}.` });
  if (!entry?.history?.length) return res.status(404).json({ error: 'Aucun historique disponible.' });
  if (entry.lock && entry.lock.token !== req.auth.token && req.auth.role !== 'guru') {
    return res.status(409).json({ error: `Niveau verrouille par ${entry.lock.username}.` });
  }

  const current = entry.state;
  const restored = entry.history.shift();
  if (current) {
    entry.history.unshift({
      savedAt: new Date().toISOString(),
      username: `Avant restauration par ${req.auth.username}`,
      revision: entry.revision,
      state: current,
    });
  }
  entry.state = restored.state;
  entry.revision = (entry.revision || 0) + 1;
  entry.updatedAt = new Date().toISOString();
  entry.updatedBy = `Restauration par ${req.auth.username}`;

  saveSession(req.sessionCode);
  auditLog('RESTORE_LEVEL', { sessionCode: req.sessionCode, username: req.auth.username, role: req.auth.role, ip: clientIp(req), details: `level=${level}` });
  res.json({ ok: true, level, state: entry.state, revision: entry.revision, hasHistory: entry.history.length > 0 });
});

app.put('/api/session/:code/level/:level/workflow', authMiddleware, csrfMiddleware, requireSession, (req, res) => {
  const level = req.params.level;
  const session = req.sessionData;
  const entry = ensureLevel(session, level);
  const action = String(req.body.action || '');
  const current = normalizeWorkflow(entry.workflow).status;

  if (action === 'submit') {
    if (req.auth.role !== 'guru' && req.auth.role !== level) {
      return res.status(403).json({ error: `Vous ne pouvez pas terminer le niveau ${level}.` });
    }
    if (current === 'validated' && req.auth.role !== 'guru') {
      return res.status(409).json({ error: 'Ce niveau est deja valide.' });
    }
    entry.workflow = { status: 'submitted', updatedAt: new Date().toISOString(), updatedBy: req.auth.username };
    if (entry.lock?.token === req.auth.token) entry.lock = null;
  } else if (action === 'validate') {
    if (req.auth.role !== 'guru') return res.status(403).json({ error: 'Seul le Guru peut valider un niveau.' });
    entry.workflow = { status: 'validated', updatedAt: new Date().toISOString(), updatedBy: req.auth.username };
    entry.lock = null;
    maybeAutoServerVersion(session, entry, level, req.auth, 'validation');
  } else if (action === 'reopen') {
    if (req.auth.role !== 'guru') return res.status(403).json({ error: 'Seul le Guru peut rouvrir un niveau.' });
    entry.workflow = { status: 'draft', updatedAt: new Date().toISOString(), updatedBy: req.auth.username };
  } else {
    return res.status(400).json({ error: 'Action de workflow inconnue.' });
  }

  saveSession(req.sessionCode);
  auditLog('WORKFLOW_LEVEL', {
    sessionCode: req.sessionCode,
    username: req.auth.username,
    role: req.auth.role,
    ip: clientIp(req),
    details: `level=${level} action=${action} status=${entry.workflow.status}`,
  });
  res.json({ ok: true, level, workflow: entry.workflow, locks: publicLocks(session, req.auth) });
});

app.get('/api/session/:code/level/:level/comments', authMiddleware, requireSession, (req, res) => {
  const level = req.params.level;
  if (!canAccessLevel(req.auth, level)) return res.status(403).json({ error: `Vous ne pouvez pas consulter les commentaires du niveau ${level}.` });
  const entry = ensureLevel(req.sessionData, level);
  res.json({ comments: entry.comments || [] });
});

app.post('/api/session/:code/level/:level/comments', authMiddleware, csrfMiddleware, requireSession, (req, res) => {
  const level = req.params.level;
  if (req.auth.role === 'reader') return res.status(403).json({ error: 'Le profil Lecteur ne peut pas ajouter de commentaire.' });
  if (!canAccessLevel(req.auth, level)) return res.status(403).json({ error: `Vous ne pouvez pas commenter le niveau ${level}.` });
  const entry = ensureLevel(req.sessionData, level);
  const text = String(req.body.text || '').trim().slice(0, 1200);
  if (!text) return res.status(400).json({ error: 'Commentaire vide.' });
  const comment = {
    id: crypto.randomBytes(10).toString('hex'),
    createdAt: new Date().toISOString(),
    username: req.auth.username,
    role: req.auth.role,
    text,
  };
  entry.comments = [...(entry.comments || []), comment].slice(-COMMENTS_LIMIT);
  saveSession(req.sessionCode);
  auditLog('ADD_COMMENT', {
    sessionCode: req.sessionCode,
    username: req.auth.username,
    role: req.auth.role,
    ip: clientIp(req),
    details: `level=${level}`,
  });
  res.json({ ok: true, comment, commentCount: entry.comments.length });
});

app.put('/api/session/:code/level/:level/guru-note', authMiddleware, csrfMiddleware, requireSession, (req, res) => {
  if (req.auth.role !== 'guru') return res.status(403).json({ error: 'Seul le Guru peut modifier les notes privees.' });
  const level = req.params.level;
  const entry = ensureLevel(req.sessionData, level);
  entry.guruNote = String(req.body.note || '').trim().slice(0, 5000);
  saveSession(req.sessionCode);
  auditLog('UPDATE_GURU_NOTE', {
    sessionCode: req.sessionCode,
    username: req.auth.username,
    role: req.auth.role,
    ip: clientIp(req),
    details: `level=${level} chars=${entry.guruNote.length}`,
  });
  res.json({ ok: true, level, guruNote: entry.guruNote });
});

app.put('/api/session/:code/passwords', authMiddleware, csrfMiddleware, requireSession, (req, res) => {
  if (req.auth.role !== 'guru') return res.status(403).json({ error: 'Seul le Guru peut modifier les codes.' });
  const incoming = req.body.passwords || {};
  const session = req.sessionData;
  for (const role of Object.keys(defaultPasswords())) {
    const value = String(incoming[role] || '').trim();
    if (value) {
      const reason = weakPasswordReason(role, value);
      if (reason) return res.status(400).json({ error: `Code ${role} trop faible : ${reason}.` });
      session.passwords[role] = hashPassword(value);
    }
  }
  saveSession(req.sessionCode);
  auditLog('UPDATE_PASSWORDS', { sessionCode: req.sessionCode, username: req.auth.username, role: req.auth.role, ip: clientIp(req) });
  res.json({ ok: true, security: securityPayload(session, req.auth) });
});

app.put('/api/session/:code/establishment', authMiddleware, csrfMiddleware, requireSession, (req, res) => {
  if (req.auth.role !== 'guru') return res.status(403).json({ error: 'Seul le Guru peut modifier les parametres etablissement.' });
  req.sessionData.establishment = normalizeEstablishment(req.body.establishment || {});
  saveSession(req.sessionCode);
  auditLog('UPDATE_ESTABLISHMENT', {
    sessionCode: req.sessionCode,
    username: req.auth.username,
    role: req.auth.role,
    ip: clientIp(req),
    details: `name="${req.sessionData.establishment.name}" year=${req.sessionData.establishment.schoolYear}`,
  });
  res.json({ ok: true, establishment: publicEstablishment(req.sessionData) });
});

app.get('/api/session/:code/audit', authMiddleware, requireSession, (req, res) => {
  if (req.auth.role !== 'guru') return res.status(403).json({ error: 'Seul le Guru peut consulter le journal.' });
  if (!fs.existsSync(LOG_FILE)) return res.json({ entries: [] });
  const lines = fs.readFileSync(LOG_FILE, 'utf8')
    .split('\n')
    .filter(line => line.includes(`session=${req.sessionCode}`))
    .slice(-200)
    .reverse();
  res.json({ entries: lines });
});

app.get('/api/session/:code/audit/export', authMiddleware, requireSession, (req, res) => {
  if (req.auth.role !== 'guru') return res.status(403).json({ error: 'Seul le Guru peut exporter le journal.' });
  const entries = fs.existsSync(LOG_FILE)
    ? fs.readFileSync(LOG_FILE, 'utf8').split('\n').filter(line => line.includes(`session=${req.sessionCode}`))
    : [];
  auditLog('EXPORT_AUDIT', { sessionCode: req.sessionCode, username: req.auth.username, role: req.auth.role, ip: clientIp(req) });
  res.type('text/plain').send(entries.join('\n'));
});

app.get('/api/session/:code/export', authMiddleware, requireSession, (req, res) => {
  if (req.auth.role !== 'guru') return res.status(403).json({ error: 'Seul le Guru peut exporter la session serveur.' });
  auditLog('EXPORT_SESSION', { sessionCode: req.sessionCode, username: req.auth.username, role: req.auth.role, ip: clientIp(req) });
  res.json(exportableSession(req.sessionCode, req.sessionData));
});

app.delete('/api/session/:code', authMiddleware, csrfMiddleware, requireSession, (req, res) => {
  if (req.auth.role !== 'guru') return res.status(403).json({ error: 'Seul le Guru peut effacer une session.' });
  const confirmCode = safeCode(req.body.confirmCode);
  const confirmText = String(req.body.confirmText || '').trim().toUpperCase();
  if (confirmCode !== req.sessionCode || confirmText !== 'EFFACER') {
    return res.status(400).json({ error: 'Confirmation incorrecte : retapez le code de session et EFFACER.' });
  }
  const removed = purgeSessionFiles(req.sessionCode);
  res.clearCookie('cc_session');
  res.json({ ok: true, removed });
});

app.get('/api/session/:code/server-versions', authMiddleware, requireSession, (req, res) => {
  const versions = (req.sessionData.serverVersions || []).map(v => ({
    id: v.id,
    name: v.name,
    savedAt: v.savedAt,
    username: v.username,
    role: v.role,
    level: v.level || null,
    automatic: !!v.automatic,
    studentCount: v.studentCount || 0,
  }));
  res.json({ versions });
});

app.post('/api/session/:code/server-versions', authMiddleware, csrfMiddleware, requireSession, (req, res) => {
  const snapshot = req.body.snapshot;
  if (!snapshot || snapshot._type !== 'confection-classes-version') {
    return res.status(400).json({ error: 'Version invalide.' });
  }

  let storedSnapshot = snapshot;
  let level = snapshot.level || null;
  if (req.auth.role !== 'guru') {
    level = req.auth.role;
    storedSnapshot = {
      _type: snapshot._type,
      v: snapshot.v,
      name: snapshot.name,
      savedAt: snapshot.savedAt,
      data: {
        studentsByLevel: { [level]: snapshot.data?.studentsByLevel?.[level] || [] },
        structByLevel: { [level]: snapshot.data?.structByLevel?.[level] || [] },
      },
      behaviour: { [level]: snapshot.behaviour?.[level] || {} },
      studentMeta: { [level]: snapshot.studentMeta?.[level] || {} },
      relations: { [level]: snapshot.relations?.[level] || [] },
      customOptions: { [level]: snapshot.customOptions?.[level] || [] },
      config: { [level]: snapshot.config?.[level] || {} },
      locks: { [level]: snapshot.locks?.[level] || {} },
      classLocks: { [level]: snapshot.classLocks?.[level] || [] },
      level,
      resultByLevel: { [level]: snapshot.resultByLevel?.[level] || null },
    };
  }

  const version = makeServerVersion({
    snapshot: storedSnapshot,
    name: req.body.name || snapshot.name || 'Sauvegarde serveur',
    auth: req.auth,
    level,
    automatic: false,
  });

  addServerVersion(req.sessionData, version);
  saveSession(req.sessionCode);
  auditLog('SAVE_SERVER_VERSION', {
    sessionCode: req.sessionCode,
    username: req.auth.username,
    role: req.auth.role,
    ip: clientIp(req),
    details: `name="${version.name}" students=${version.studentCount}`,
  });
  res.json({ ok: true, version: { id: version.id, name: version.name, savedAt: version.savedAt, username: version.username, role: version.role, level: version.level, automatic: false, studentCount: version.studentCount } });
});

app.get('/api/session/:code/server-versions/:id', authMiddleware, requireSession, (req, res) => {
  const version = (req.sessionData.serverVersions || []).find(v => v.id === req.params.id);
  if (!version) return res.status(404).json({ error: 'Sauvegarde serveur introuvable.' });
  if (req.auth.role !== 'guru' && version.level !== req.auth.role) {
    return res.status(403).json({ error: 'Acces refuse a cette sauvegarde serveur.' });
  }
  res.json(version.snapshot);
});

app.post('/api/session/:code/server-versions/:id/restore', authMiddleware, csrfMiddleware, requireSession, (req, res) => {
  if (req.auth.role !== 'guru') return res.status(403).json({ error: 'Seul le Guru peut restaurer une sauvegarde serveur nommee.' });
  const version = (req.sessionData.serverVersions || []).find(v => v.id === req.params.id);
  if (!version) return res.status(404).json({ error: 'Sauvegarde serveur introuvable.' });
  const snapshot = version.snapshot;
  const levels = version.level
    ? [version.level]
    : Object.keys(snapshot?.data?.studentsByLevel || {});
  if (!levels.length) return res.status(400).json({ error: 'Aucun niveau restaurable dans cette sauvegarde.' });

  const restored = [];
  for (const level of levels) {
    const entry = ensureLevel(req.sessionData, level);
    if (entry.state) {
      entry.history.unshift({
        savedAt: new Date().toISOString(),
        username: `Avant restauration nommee par ${req.auth.username}`,
        revision: entry.revision,
        state: entry.state,
      });
      entry.history = entry.history.slice(0, HISTORY_LIMIT);
    }
    const levelSnapshot = snapshotForLevel({ state: snapshot }, level, `Restauration ${version.name}`);
    if (!levelSnapshot) continue;
    entry.state = levelSnapshot;
    entry.revision = (entry.revision || 0) + 1;
    entry.updatedAt = new Date().toISOString();
    entry.updatedBy = `Restauration par ${req.auth.username}`;
    entry.workflow = { status: 'draft', updatedAt: new Date().toISOString(), updatedBy: req.auth.username };
    entry.lock = null;
    restored.push(level);
  }
  saveSession(req.sessionCode);
  auditLog('RESTORE_SERVER_VERSION', {
    sessionCode: req.sessionCode,
    username: req.auth.username,
    role: req.auth.role,
    ip: clientIp(req),
    details: `version="${version.name}" levels=${restored.join(',')}`,
  });
  res.json({ ok: true, restored, levels: visibleLevels(req.sessionData, req.auth), locks: publicLocks(req.sessionData, req.auth) });
});

app.post('/api/session/:code/disconnect-others', authMiddleware, csrfMiddleware, requireSession, (req, res) => {
  if (req.auth.role !== 'guru') return res.status(403).json({ error: 'Seul le Guru peut deconnecter les utilisateurs.' });
  const session = req.sessionData;
  let disconnected = 0;
  for (const [token, auth] of activeTokens.entries()) {
    if (auth.sessionCode === req.sessionCode && token !== req.auth.token) {
      activeTokens.delete(token);
      delete session.users[token];
      disconnected += 1;
    }
  }
  for (const entry of Object.values(session.levels)) {
    if (entry.lock && entry.lock.token !== req.auth.token) entry.lock = null;
  }
  auditLog('DISCONNECT_OTHERS', {
    sessionCode: req.sessionCode,
    username: req.auth.username,
    role: req.auth.role,
    ip: clientIp(req),
    details: `count=${disconnected}`,
  });
  res.json({ ok: true, disconnected, users: activeUsers(session), locks: publicLocks(session, req.auth) });
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'Erreur serveur.' });
});

app.listen(PORT, () => {
  console.log(`=== Serveur Confection des Classes HTTP demarre sur ${PORT} ===`);
});
