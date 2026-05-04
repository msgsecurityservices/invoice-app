// ===== DATA STORE =====
// ===== GOOGLE SHEETS CONFIG =====
// After deploying your Apps Script, paste the URL in the Settings panel inside the app.
let SCRIPT_URL = localStorage.getItem('sw_script_url') || '';

// Local cache keeps UI snappy between sessions
const CACHE_KEY = 'MSG_cache';
function loadCache() {
    try { const d = localStorage.getItem(CACHE_KEY); if (d) return JSON.parse(d); } catch (e) { }
    return { clients: [], invoices: [] };
}
function saveCache() {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ clients: DB.clients, invoices: DB.invoices }));
}

let DB = loadCache();

// ── Core API helper ──
async function apiCall(action, payload) {
    if (!SCRIPT_URL) throw new Error('NO_URL');
    const res = await fetch(SCRIPT_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain' },
        body: JSON.stringify(Object.assign({ action: action }, payload || {}))
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const json = await res.json();
    if (json.error) throw new Error(json.error);
    return json;
}

// Pull everything from Sheets into DB
async function syncFromSheets() {
    showSyncStatus('syncing');
    try {
        const data = await apiCall('getAll');
        DB.clients = data.clients || [];
        DB.invoices = data.invoices || [];
        saveCache();
        showSyncStatus('ok');
        return true;
    } catch (e) {
        if (e.message === 'NO_URL') showSyncStatus('no_url');
        else { showSyncStatus('error'); console.error('Sync:', e); }
        return false;
    }
}

// Push entire DB to Sheets (also always updates local cache)
async function saveData() {
    saveCache();
    if (!SCRIPT_URL) return;
    showSyncStatus('syncing');
    try {
        await apiCall('saveAll', { clients: DB.clients, invoices: DB.invoices });
        showSyncStatus('ok');
    } catch (e) {
        showSyncStatus('error');
        console.error('Save error:', e);
    }
}

function showSyncStatus(state) {
    const el = document.getElementById('sync-status');
    if (!el) return;
    const map = {
        syncing: { icon: '🔄', text: 'Syncing…', color: 'var(--gold)' },
        ok: { icon: '☁️', text: 'Synced', color: '#27ae60' },
        error: { icon: '⚠️', text: 'Sync error', color: 'var(--red)' },
        no_url: { icon: '🔗', text: 'Not connected', color: 'var(--text2)' }
    };
    const s = map[state] || map.no_url;
    el.innerHTML = '<span style="color:' + s.color + ';font-size:12px">' + s.icon + ' ' + s.text + '</span>';
}

// ===== CREDENTIALS (SHA-256 hashed — password never stored in plain text) =====
// To change password: use the built-in "Change Password" tool in Settings
// Default password stored as hash only — see documentation
const CREDS = {
    username: 'admin',
    // SHA-256 hash of password — not reversible
    passwordHash: 'e7ec9cbf3dc1a42562a5e500d5768001933624ea8d8f3ea0602092c42d4bc857'
};

// ===== COMPANY INFO =====
const COMPANY = {
    name: 'MSG Security Services',
    address: 'Sajjana Society, Yerwada Pune, Maharashtra 411006',
    city: 'Pune, Maharashtra – 411001',
    phone: '+91 8149862034',
    email: 'msgsecurityservices@gmail.com',
    gstin: '27AAAAA0000A1Z5',
    pan: 'AAAAA0000A',
    bank: 'HDFC Bank',
    account: '12345678901234',
    ifsc: 'HDFC0001234',
    branch: 'MG Road Branch'
};

// ===== HOMEPAGE =====
function openLogin() {
    document.getElementById('login-modal').classList.add('open');
    setTimeout(() => document.getElementById('login-user').focus(), 100);
}

function scrollToServices() {
    document.getElementById('services-section').scrollIntoView({ behavior: 'smooth' });
}

// ===== LOGIN =====
async function hashPassword(password) {
    const encoder = new TextEncoder();
    const data = encoder.encode(password);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
}

async function doLogin() {
    const u = document.getElementById('login-user').value.trim();
    const p = document.getElementById('login-pass').value;
    const err = document.getElementById('login-error');
    const btn = document.querySelector('.btn-login');

    if (!u || !p) { err.style.display = 'block'; err.textContent = '❌ Please enter username and password'; return; }

    // Get stored hash (from localStorage if changed, else from code)
    const storedHash = localStorage.getItem('sw_pwd_hash') || CREDS.passwordHash;
    const storedUser = localStorage.getItem('sw_username') || CREDS.username;

    btn.textContent = 'Verifying...';
    btn.disabled = true;

    // Add artificial delay to prevent brute-force
    await new Promise(r => setTimeout(r, 600));

    const inputHash = await hashPassword(p);

    btn.textContent = 'Sign In →';
    btn.disabled = false;

    if (u === storedUser && inputHash === storedHash) {
        err.style.display = 'none';
        document.getElementById('login-modal').classList.remove('open');
        document.getElementById('home-page').classList.remove('active');
        document.getElementById('app-page').classList.add('active');
        initApp();
    } else {
        err.style.display = 'block';
        err.textContent = '❌ Invalid username or password';
        document.getElementById('login-pass').value = '';
        // Flash the input red briefly
        const passEl = document.getElementById('login-pass');
        passEl.style.borderColor = 'var(--red)';
        setTimeout(() => passEl.style.borderColor = '', 1500);
    }
}

function logout() {
    document.getElementById('app-page').classList.remove('active');
    document.getElementById('home-page').classList.add('active');
    document.getElementById('login-user').value = '';
    document.getElementById('login-pass').value = '';
}

// ===== APP INIT =====
async function initApp() {
    setTodayDate();
    // Render from cache immediately so UI isn't blank
    refreshDashboard();
    populateClientDropdowns();
    renderClientsGrid();
    renderInvoices();
    addClientServiceRow();
    // Then pull fresh data from Google Sheets
    const synced = await syncFromSheets();
    if (synced) {
        refreshDashboard();
        populateClientDropdowns();
        renderClientsGrid();
        renderInvoices();
    }
}

function setTodayDate() {
    const today = new Date().toISOString().split('T')[0];
    const el = document.getElementById('inv-date');
    if (el) el.value = today;
}

// ===== NAVIGATION =====
function showPanel(name, navEl) {
    closeAppSidebar();
    document.querySelectorAll('.nav-item').forEach(el => el.classList.remove('active'));
    if (navEl) navEl.classList.add('active');
    document.querySelectorAll('.panel').forEach(p => p.classList.remove('active'));
    document.getElementById('panel-' + name).classList.add('active');

    const titles = {
        dashboard: ['Dashboard', 'Overview'],
        generate: ['Generate Invoice', 'New invoice wizard'],
        invoices: ['All Invoices', 'View and manage invoices'],
        clients: ['Clients', 'Manage your clients'],
        addclient: ['Add Client', 'Register a new client'],
        settings: ['⚙️ Settings', 'Google Sheets & account']
    };

    const t = titles[name] || [name, ''];
    document.getElementById('panel-title').innerHTML = t[0] + ' <span>' + t[1] + '</span>';

    const actions = document.getElementById('header-actions');
    actions.innerHTML = '';

    if (name === 'invoices') {
        renderInvoices();
    }
    if (name === 'clients') {
        renderClientsGrid();
    }
    if (name === 'generate') {
        resetWizard();
        populateClientDropdowns();
    }
    if (name === 'settings') {
        const urlEl = document.getElementById('settings-url');
        if (urlEl) urlEl.value = localStorage.getItem('sw_script_url') || '';
        // Always load gallery from localStorage first (has actual image data)
        _siteConfig = loadSiteConfig();
        var localGallery = loadGalleryFromLocal();
        if (localGallery.length) _galleryCache = localGallery;
        fetchPublicData().then(function (data) {
            if (data) {
                if (data.phone !== undefined && data.phone) _publicContact.phone = data.phone;
                if (data.wa !== undefined && data.wa) _publicContact.wa = data.wa;
                if (data.email !== undefined && data.email) _publicContact.email = data.email;
                // Don't overwrite _galleryCache from Sheets — Sheets only has metadata, not image data
            }
            loadContactSettings();
            renderAdminGallery();
            renderHardcodedGalleryList();
        });
    }
    if (name === 'dashboard') {
        refreshDashboard();
    }
}

// ===== DASHBOARD =====
function refreshDashboard() {
    const total = DB.invoices.length;
    const clients = DB.clients.length;
    const gst = DB.invoices.filter(i => i.withGST).length;
    const now = new Date();
    const month = DB.invoices.filter(i => {
        const d = new Date(i.date);
        return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
    }).length;

    document.getElementById('stat-total').textContent = total;
    document.getElementById('stat-clients').textContent = clients;
    document.getElementById('stat-gst').textContent = gst;
    document.getElementById('stat-month').textContent = month;

    // Recent invoices
    const recent = [...DB.invoices].sort((a, b) => new Date(b.date) - new Date(a.date)).slice(0, 5);
    const rc = document.getElementById('dash-recent');
    if (!recent.length) {
        rc.innerHTML = '<div class="empty-state" style="padding:30px 0"><div class="emoji">📄</div><p>No invoices yet</p></div>';
    } else {
        rc.innerHTML = recent.map(inv => `
      <div style="display:flex;align-items:center;justify-content:space-between;padding:10px 0;border-bottom:1px solid var(--cream2)">
        <div>
          <div style="font-size:13px;font-weight:600;color:var(--navy)">${inv.clientName}</div>
          <div style="font-size:11px;color:var(--text2)">${formatDate(inv.date)} · ${inv.period}</div>
        </div>
        <div style="text-align:right">
          <div style="font-size:13px;font-weight:700;color:var(--navy)">₹${fmt(inv.grandTotal)}</div>
          <span class="tag ${inv.withGST ? 'tag-gst' : 'tag-nogst'}">${inv.withGST ? 'GST' : 'No GST'}</span>
        </div>
      </div>
    `).join('');
    }

    // Client overview
    const dc = document.getElementById('dash-clients');
    if (!DB.clients.length) {
        dc.innerHTML = '<div class="empty-state" style="padding:30px 0"><div class="emoji">🏢</div><p>No clients added</p></div>';
    } else {
        dc.innerHTML = DB.clients.map(c => {
            const count = DB.invoices.filter(i => i.clientId === c.id).length;
            return `<div style="display:flex;align-items:center;justify-content:space-between;padding:10px 0;border-bottom:1px solid var(--cream2)">
        <div style="display:flex;align-items:center;gap:10px">
          <div style="width:32px;height:32px;background:var(--navy);border-radius:8px;display:flex;align-items:center;justify-content:center;color:var(--gold);font-family:'Playfair Display',serif;font-size:14px;font-weight:700">${c.name[0].toUpperCase()}</div>
          <div>
            <div style="font-size:13px;font-weight:600;color:var(--navy)">${c.name}</div>
            <div style="font-size:11px;color:var(--text2)">${c.city || '—'}</div>
          </div>
        </div>
        <div style="font-size:12px;color:var(--text2)">${count} invoices</div>
      </div>`;
        }).join('');
    }
}

// ===== WIZARD =====
let currentWizardStep = 1;
let currentInvoiceData = {};

function resetWizard() {
    currentWizardStep = 1;
    currentInvoiceData = {};
    document.querySelectorAll('.wizard-step').forEach(s => s.classList.remove('active'));
    document.getElementById('wstep1').classList.add('active');
    updateWizardProgress(1);
    document.getElementById('inv-client').value = '';
    document.getElementById('client-preview-box').style.display = 'none';
    setTodayDate();
    generateInvNumber();
}

function updateWizardProgress(step) {
    for (let i = 1; i <= 3; i++) {
        const el = document.getElementById('ws' + i);
        el.className = 'wizard-step-btn';
        if (i < step) el.classList.add('done');
        else if (i === step) el.classList.add('current');
    }
}

function wizardNext(from) {
    if (from === 1) {
        const client = document.getElementById('inv-client').value;
        if (!client) { showToast('Please select a client', 'error'); return; }
        loadClientDefaults();
        generateInvNumber();
        document.getElementById('wstep1').classList.remove('active');
        document.getElementById('wstep2').classList.add('active');
        currentWizardStep = 2;
        updateWizardProgress(2);
        recalcInvoice();
    } else if (from === 2) {
        buildPreview();
        document.getElementById('wstep2').classList.remove('active');
        document.getElementById('wstep3').classList.add('active');
        currentWizardStep = 3;
        updateWizardProgress(3);
    }
}

function wizardBack(from) {
    if (from === 2) {
        document.getElementById('wstep2').classList.remove('active');
        document.getElementById('wstep1').classList.add('active');
        currentWizardStep = 1;
        updateWizardProgress(1);
    } else if (from === 3) {
        document.getElementById('wstep3').classList.remove('active');
        document.getElementById('wstep2').classList.add('active');
        currentWizardStep = 2;
        updateWizardProgress(2);
    }
}

function loadClientDefaults() {
    const clientId = document.getElementById('inv-client').value;
    if (!clientId) {
        document.getElementById('client-preview-box').style.display = 'none';
        return;
    }
    const client = DB.clients.find(c => c.id === clientId);
    if (!client) return;

    // Show client info
    const preview = document.getElementById('client-preview-box');
    preview.style.display = 'block';
    preview.innerHTML = `
    <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:12px">
      <div><strong>📍 Address:</strong><br>${client.address}, ${client.city}</div>
      <div><strong>💳 Billing:</strong><br>${client.gstType === 'gst' ? '📑 With GST (' + client.gstRate + '%)' : '📃 Without GST'}</div>
      <div><strong>🏦 GSTIN:</strong><br>${client.gstin || 'Not applicable'}</div>
    </div>
  `;

    // Populate service rows
    const tbody = document.getElementById('service-items-body');
    tbody.innerHTML = '';
    if (client.services && client.services.length) {
        client.services.forEach(svc => addServiceRow(svc));
    } else {
        addServiceRow();
    }

    // GST section
    const gstSec = document.getElementById('gst-section');
    if (client.gstType === 'gst') {
        gstSec.style.display = 'block';
        document.getElementById('inv-gst-rate').value = client.gstRate || 18;
        document.getElementById('inv-gstin').value = client.gstin || '';
    } else {
        gstSec.style.display = 'none';
    }

    const now = new Date();
    const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    document.getElementById('inv-period').value = months[now.getMonth()] + ' ' + now.getFullYear();

    recalcInvoice();
}

function generateInvNumber() {
    const clientId = document.getElementById('inv-client').value;
    if (!clientId) return;
    const client = DB.clients.find(c => c.id === clientId);
    if (!client) return;

    const isGST = client.gstType === 'gst';
    const prefix = isGST ? 'GST' : 'INV';

    // Count existing invoices for this type
    const existing = DB.invoices.filter(i => i.withGST === isGST);
    const num = existing.length + 1;
    const year = new Date().getFullYear();
    const short = String(year).slice(2) + '-' + String(year + 1).slice(2);
    document.getElementById('inv-number').value = `${prefix}/${short}/${String(num).padStart(3, '0')}`;
}

let _svcRowCounter = 0;
function addServiceRow(defaults = {}) {
    const tbody = document.getElementById('service-items-body');
    const row = document.createElement('tr');
    const rowId = 'srow_' + (++_svcRowCounter);
    row.id = rowId;
    row.innerHTML = `
    <td>
      <select style="padding:7px 10px;border:1.5px solid var(--border);border-radius:6px;font-family:'DM Sans';font-size:13px;min-width:140px" onchange="recalcInvoice()">
        <option value="Security Guard" ${defaults.type === 'Security Guard' ? 'selected' : ''}>🔒 Security Guard</option>
        <option value="Security Supervisor" ${defaults.type === 'Security Supervisor' ? 'selected' : ''}>👮 Security Supervisor</option>
        <option value="Housekeeping Staff" ${defaults.type === 'Housekeeping Staff' ? 'selected' : ''}>🧹 Housekeeping Staff</option>
        <option value="Housekeeping Supervisor" ${defaults.type === 'Housekeeping Supervisor' ? 'selected' : ''}>🧽 HK Supervisor</option>
        <option value="Other" ${defaults.type === 'Other' ? 'selected' : ''}>📦 Other</option>
      </select>
    </td>
    <td><input type="number" value="${defaults.staff || 1}" min="1" style="width:70px" oninput="recalcInvoice()"></td>
    <td><input type="number" class="days-input" value="31" min="1" max="31" style="width:60px" oninput="recalcInvoice()"></td>
    <td><input type="number" value="${defaults.rate || 0}" min="0" style="width:110px" oninput="recalcInvoice()"></td>
    <td style="font-weight:600;color:var(--navy);min-width:100px" class="amt-cell">₹0</td>
    <td><button class="btn-icon del" onclick="this.closest('tr').remove();recalcInvoice()">🗑️</button></td>
  `;
    tbody.appendChild(row);

    // Sync days
    const daysMain = document.getElementById('inv-days');
    if (daysMain) {
        row.querySelector('.days-input').value = daysMain.value || 31;
    }

    if (defaults.rate) recalcInvoice();
}

function addClientServiceRow(defaults = {}) {
    const tbody = document.getElementById('client-services-body');
    const row = document.createElement('tr');
    row.innerHTML = `
    <td>
      <select style="padding:7px 10px;border:1.5px solid var(--border);border-radius:6px;font-family:'DM Sans';font-size:13px;min-width:160px">
        <option value="Security Guard" ${defaults.type === 'Security Guard' ? 'selected' : ''}>🔒 Security Guard</option>
        <option value="Security Supervisor" ${defaults.type === 'Security Supervisor' ? 'selected' : ''}>👮 Security Supervisor</option>
        <option value="Housekeeping Staff" ${defaults.type === 'Housekeeping Staff' ? 'selected' : ''}>🧹 Housekeeping Staff</option>
        <option value="Housekeeping Supervisor" ${defaults.type === 'Housekeeping Supervisor' ? 'selected' : ''}>🧽 HK Supervisor</option>
        <option value="Other" ${defaults.type === 'Other' ? 'selected' : ''}>📦 Other</option>
      </select>
    </td>
    <td><input type="text" value="${defaults.desc || ''}" placeholder="Description" style="width:180px"></td>
    <td><input type="number" value="${defaults.staff || 1}" min="1" style="width:70px"></td>
    <td><input type="number" value="${defaults.rate || 0}" min="0" placeholder="0.00" style="width:120px"></td>
    <td><button class="btn-icon del" onclick="this.closest('tr').remove()">🗑️</button></td>
  `;
    tbody.appendChild(row);
}

function recalcInvoice() {
    const days = parseInt(document.getElementById('inv-days')?.value) || 31;

    // Sync all day fields
    document.querySelectorAll('#service-items-body tr').forEach(row => {
        const dayInput = row.querySelector('.days-input');
        if (dayInput) dayInput.value = days;
    });

    let subtotal = 0;
    document.querySelectorAll('#service-items-body tr').forEach(row => {
        const inputs = row.querySelectorAll('input[type=number]');
        if (inputs.length < 3) return;
        const staff = parseFloat(inputs[0].value) || 0;
        const d = parseFloat(inputs[1].value) || 0;
        const rate = parseFloat(inputs[2].value) || 0;
        const finalAmt = (rate / 31) * d * staff;

        const amtEl = row.querySelector('.amt-cell');
        if (amtEl) amtEl.textContent = '₹' + fmt(finalAmt);
        subtotal += finalAmt;
    });

    const clientId = document.getElementById('inv-client')?.value;
    const client = DB.clients.find(c => c.id === clientId);
    const withGST = client && client.gstType === 'gst';
    const gstRate = parseFloat(document.getElementById('inv-gst-rate')?.value) || 18;
    const gstAmt = withGST ? (subtotal * gstRate / 100) : 0;
    const cgst = gstAmt / 2;
    const sgst = gstAmt / 2;
    const grand = subtotal + gstAmt;

    const sumEl = document.getElementById('inv-summary');
    if (sumEl) {
        let html = `<div style="background:var(--cream);border:1px solid var(--cream2);border-radius:10px;padding:16px;margin-top:8px;max-width:320px;margin-left:auto">`;
        html += `<div style="display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px solid var(--cream2);font-size:13px"><span>Subtotal</span><span>₹${fmt(subtotal)}</span></div>`;
        if (withGST) {
            html += `<div style="display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px solid var(--cream2);font-size:13px"><span>CGST (${gstRate / 2}%)</span><span>₹${fmt(cgst)}</span></div>`;
            html += `<div style="display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px solid var(--cream2);font-size:13px"><span>SGST (${gstRate / 2}%)</span><span>₹${fmt(sgst)}</span></div>`;
        }
        html += `<div style="display:flex;justify-content:space-between;padding:8px 0;font-size:15px;font-weight:700;color:var(--navy)"><span>Total</span><span>₹${fmt(grand)}</span></div></div>`;
        sumEl.innerHTML = html;
    }

    currentInvoiceData = { subtotal, gstAmt, cgst, sgst, grand, withGST, gstRate };
}

function buildPreview() {
    recalcInvoice();
    const clientId = document.getElementById('inv-client').value;
    const client = DB.clients.find(c => c.id === clientId);
    if (!client) return;

    const date = document.getElementById('inv-date').value;
    const period = document.getElementById('inv-period').value;
    const invNum = document.getElementById('inv-number').value;
    const days = document.getElementById('inv-days').value;

    const rows = [];
    document.querySelectorAll('#service-items-body tr').forEach(row => {
        const sel = row.querySelector('select');
        const inputs = row.querySelectorAll('input[type=number]');
        if (!sel || inputs.length < 3) return;
        const type = sel.value;
        const staff = parseFloat(inputs[0].value) || 0;
        const d = parseFloat(inputs[1].value) || 0;
        const rate = parseFloat(inputs[2].value) || 0;
        const amt = (rate / 31) * d * staff;
        rows.push({ type, staff, days: d, rate, amt });
    });

    const { subtotal, cgst, sgst, gstAmt, grand, withGST, gstRate } = currentInvoiceData;

    currentInvoiceData.client = client;
    currentInvoiceData.date = date;
    currentInvoiceData.period = period;
    currentInvoiceData.invNum = invNum;
    currentInvoiceData.days = days;
    currentInvoiceData.rows = rows;

    document.getElementById('invoice-preview-container').innerHTML = buildInvoiceHTML(currentInvoiceData);
}

function buildInvoiceHTML(data, readOnly = false) {
    const { client, date, period, invNum, rows, subtotal, cgst, sgst, gstAmt, grand, withGST, gstRate } = data;
    const clientName = client?.name || data.clientName || '';
    const clientAddr = client?.address || data.clientAddress || '';
    const clientCity = client?.city || data.clientCity || '';
    const clientGstin = client?.gstin || data.clientGstin || '';

    let tableRows = '';
    (rows || []).forEach(r => {
        tableRows += `<tr>
      <td>${r.type}</td>
      <td>${r.staff}</td>
      <td>${r.days}</td>
      <td>₹${fmt(r.rate)}/month</td>
      <td>₹${fmt(r.amt)}</td>
    </tr>`;
    });

    let gstRows = '';
    if (withGST) {
        gstRows = `
      <div class="inv-total-row"><span>CGST (${gstRate / 2}%)</span><span>₹${fmt(cgst)}</span></div>
      <div class="inv-total-row"><span>SGST (${gstRate / 2}%)</span><span>₹${fmt(sgst)}</span></div>
    `;
    }

    return `
  <div class="invoice-preview" id="printable-invoice">
    <div class="invoice-header-bar">
      <div>
        <div class="invoice-company-name">${COMPANY.name}</div>
        <div class="invoice-company-sub">Security & Housekeeping Services</div>
        <div style="font-size:12px;color:rgba(255,255,255,0.45);margin-top:12px;line-height:1.7">
          ${COMPANY.address}<br>
          ${COMPANY.city}<br>
          GSTIN: ${COMPANY.gstin}
        </div>
      </div>
      <div class="invoice-title-block">
        <div class="invoice-word">${withGST ? 'TAX INVOICE' : 'INVOICE'}</div>
        <div class="invoice-num-display"># ${invNum}</div>
        <div style="margin-top:16px;font-size:12px;color:rgba(255,255,255,0.45);text-align:right">
          Date: ${formatDate(date)}<br>
          Period: ${period}
        </div>
      </div>
    </div>
    <div class="invoice-body">
      <div class="inv-meta-grid">
        <div>
          <div class="inv-meta-label">Bill To</div>
          <div class="inv-meta-value">
            <strong>${clientName}</strong><br>
            ${clientAddr}<br>
            ${clientCity}
            ${clientGstin && withGST ? '<br>GSTIN: ' + clientGstin : ''}
          </div>
        </div>
        <div style="text-align:right">
          <div class="inv-meta-label">Invoice Details</div>
          <div class="inv-meta-value">
            Invoice No: <strong>${invNum}</strong><br>
            Date: ${formatDate(date)}<br>
            Period: ${period}<br>
            Terms: ${client?.terms || 'Net 30 days'}
          </div>
        </div>
      </div>

      <table class="inv-table">
        <thead>
          <tr>
            <th>Service Description</th>
            <th>Staff</th>
            <th>Days</th>
            <th>Rate</th>
            <th>Amount</th>
          </tr>
        </thead>
        <tbody>${tableRows}</tbody>
      </table>

      <div class="inv-totals">
        <div class="inv-total-row"><span>Subtotal</span><span>₹${fmt(subtotal)}</span></div>
        ${gstRows}
        <div class="inv-total-row grand"><span>TOTAL AMOUNT</span><span>₹${fmt(grand)}</span></div>
      </div>

      <div class="inv-footer">
        <div class="inv-bank-details">
          <strong>Bank Details for NEFT/RTGS</strong><br>
          Bank: ${COMPANY.bank}<br>
          A/C No: ${COMPANY.account}<br>
          IFSC: ${COMPANY.ifsc}<br>
          Branch: ${COMPANY.branch}
        </div>
        <div class="inv-sign">
          <div class="inv-sign-line"></div>
          <div class="inv-sign-label">Authorised Signatory</div>
          <div style="font-size:12px;color:var(--text2);margin-top:4px">${COMPANY.name}</div>
        </div>
      </div>
    </div>
  </div>`;
}

function saveInvoice() {
    const d = currentInvoiceData;
    if (!d.client || !d.rows || !d.rows.length) {
        showToast('Invoice data incomplete', 'error'); return;
    }

    const inv = {
        id: 'inv_' + Date.now(),
        invoiceNum: d.invNum,
        clientId: d.client.id,
        clientName: d.client.name,
        clientAddress: d.client.address,
        clientCity: d.client.city,
        clientGstin: d.client.gstin,
        date: d.date,
        period: d.period,
        days: d.days,
        rows: d.rows,
        subtotal: d.subtotal,
        cgst: d.cgst,
        sgst: d.sgst,
        gstAmt: d.gstAmt,
        grand: d.grandTotal || d.grand,
        withGST: d.withGST,
        gstRate: d.gstRate,
        createdAt: new Date().toISOString()
    };

    inv.grandTotal = inv.grand;

    DB.invoices.push(inv);
    saveData();
    showToast('✅ Invoice saved successfully!', 'success');
    setTimeout(() => {
        showPanel('invoices', document.querySelectorAll('.nav-item')[2]);
        renderInvoices();
        refreshDashboard();
        populateClientDropdowns();
    }, 800);
}

// ===== PRINT =====
function printWithIframe(htmlContent) {
    // Remove any existing print iframe
    const old = document.getElementById('__print_iframe');
    if (old) old.remove();

    const iframe = document.createElement('iframe');
    iframe.id = '__print_iframe';
    iframe.style.cssText = 'position:fixed;top:-9999px;left:-9999px;width:0;height:0;border:none';
    document.body.appendChild(iframe);

    const doc = iframe.contentDocument || iframe.contentWindow.document;
    doc.open();
    doc.write('<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Invoice</title>' + getPrintStyles() + '</head><body>' + htmlContent + '</body></html>');
    doc.close();

    iframe.onload = function () {
        try {
            iframe.contentWindow.focus();
            iframe.contentWindow.print();
        } catch (e) {
            console.error('Print failed:', e);
        }
    };
    // Fallback: trigger after short delay if onload doesn't fire
    setTimeout(function () {
        try {
            iframe.contentWindow.focus();
            iframe.contentWindow.print();
        } catch (e) { }
    }, 500);
}

function printCurrentInvoice() {
    const content = document.getElementById('printable-invoice');
    if (!content) { showToast('Nothing to print', 'error'); return; }
    printWithIframe(content.outerHTML);
}

function printViewedInvoice() {
    const content = document.getElementById('view-printable');
    if (!content) { showToast('Nothing to print', 'error'); return; }
    printWithIframe(content.outerHTML);
}

// ===== PDF DOWNLOAD =====
function downloadInvoiceAsPDF(htmlContent, filename) {
    // Use a hidden iframe + print-to-PDF approach (works without external library)
    const old = document.getElementById('__pdf_iframe');
    if (old) old.remove();

    const iframe = document.createElement('iframe');
    iframe.id = '__pdf_iframe';
    iframe.style.cssText = 'position:fixed;top:-9999px;left:-9999px;width:800px;height:1200px;border:none;opacity:0';
    document.body.appendChild(iframe);

    const doc = iframe.contentDocument || iframe.contentWindow.document;
    doc.open();
doc.write(`
  <!DOCTYPE html>
  <html>
    <head>
      <meta charset="UTF-8">
      <title>${filename}</title>
      ${getPrintStyles()}
      <style>
        @page { size: A4; margin: 10mm; }
        body { margin: 0; padding: 0; }
        .invoice-preview { max-width: 100%; border: none; }
      </style>
    </head>
    <body>
      ${htmlContent}
    </body>
  </html>
`);
doc.close();

    showToast('📄 Preparing PDF download... Use "Save as PDF" in the print dialog.', 'success');

    setTimeout(function () {
        try {
            iframe.contentWindow.focus();
            iframe.contentWindow.print();
        } catch (e) {
            console.error('PDF download error:', e);
            showToast('Could not open print dialog', 'error');
        }
    }, 600);
}

function downloadCurrentInvoicePDF() {
    const content = document.getElementById('printable-invoice');
    if (!content) { showToast('Nothing to download', 'error'); return; }
    const invNum = (document.getElementById('inv-number') || {}).value || 'invoice';
    downloadInvoiceAsPDF(content.outerHTML, 'Invoice-' + invNum + '.pdf');
}

function downloadViewedInvoicePDF() {
    const content = document.getElementById('view-printable');
    if (!content) { showToast('Nothing to download', 'error'); return; }
    downloadInvoiceAsPDF(content.outerHTML, 'Invoice.pdf');
}

// ===== MOBILE NAV (homepage) =====
function toggleMobileNav() {
    var drawer = document.getElementById('mobile-nav-drawer');
    var overlay = document.getElementById('mobile-nav-overlay');
    var isOpen = drawer && drawer.classList.contains('open');
    if (isOpen) { closeMobileNav(); } else { openMobileNav(); }
}
function openMobileNav() {
    var drawer = document.getElementById('mobile-nav-drawer');
    var overlay = document.getElementById('mobile-nav-overlay');
    if (drawer) drawer.classList.add('open');
    if (overlay) overlay.classList.add('open');
    document.body.style.overflow = 'hidden';
}
function closeMobileNav() {
    var drawer = document.getElementById('mobile-nav-drawer');
    var overlay = document.getElementById('mobile-nav-overlay');
    if (drawer) drawer.classList.remove('open');
    if (overlay) overlay.classList.remove('open');
    document.body.style.overflow = '';
}

// ===== MOBILE SIDEBAR (app panel) =====
function toggleAppSidebar() {
    var sidebar = document.querySelector('.app-sidebar');
    var overlay = document.getElementById('app-sidebar-overlay');
    var isOpen = sidebar && sidebar.classList.contains('mobile-open');
    if (isOpen) { closeAppSidebar(); } else { openAppSidebar(); }
}
function openAppSidebar() {
    var sidebar = document.querySelector('.app-sidebar');
    var overlay = document.getElementById('app-sidebar-overlay');
    if (sidebar) sidebar.classList.add('mobile-open');
    if (overlay) overlay.classList.add('open');
    document.body.style.overflow = 'hidden';
}
function closeAppSidebar() {
    var sidebar = document.querySelector('.app-sidebar');
    var overlay = document.getElementById('app-sidebar-overlay');
    if (sidebar) sidebar.classList.remove('mobile-open');
    if (overlay) overlay.classList.remove('open');
    document.body.style.overflow = '';
}

function getPrintStyles() {
    return `<style>
    body{font-family:'DM Sans',sans-serif;margin:0;padding:20px;background:white}
    .invoice-preview{max-width:800px;margin:0 auto;border:1px solid #ddd}
    .invoice-header-bar{background:#0d1b2a;padding:36px 48px;display:flex;align-items:flex-start;justify-content:space-between}
    .invoice-company-name{font-size:28px;font-weight:900;color:white;font-family:Georgia,serif}
    .invoice-company-sub{font-size:12px;color:rgba(255,255,255,0.5);text-transform:uppercase;letter-spacing:1px}
    .invoice-word{font-size:36px;font-weight:900;color:#c9a84c;font-family:Georgia,serif}
    .invoice-num-display{font-size:14px;color:rgba(255,255,255,0.6);margin-top:4px;font-family:monospace}
    .invoice-body{padding:40px 48px;background:white}
    .inv-meta-grid{display:grid;grid-template-columns:1fr 1fr;gap:32px;margin-bottom:36px}
    .inv-meta-label{font-size:10px;font-weight:600;text-transform:uppercase;letter-spacing:1px;color:#4a5e72;margin-bottom:4px}
    .inv-meta-value{font-size:14px;color:#1a2d42;line-height:1.5}
    .inv-meta-value strong{font-size:16px;font-weight:700;color:#0d1b2a}
    .inv-table{width:100%;border-collapse:collapse;margin-bottom:28px}
    .inv-table thead tr{background:#0d1b2a;color:white}
    .inv-table th{padding:12px 16px;text-align:left;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.5px}
    .inv-table th:last-child{text-align:right}
    .inv-table td{padding:13px 16px;border-bottom:1px solid #f2ead8;font-size:13px}
    .inv-table td:last-child{text-align:right;font-weight:500}
    .inv-totals{margin-left:auto;width:280px}
    .inv-total-row{display:flex;justify-content:space-between;padding:8px 0;font-size:13px;color:#4a5e72;border-bottom:1px solid #f2ead8}
    .inv-total-row.grand{background:#0d1b2a;color:white;padding:14px 16px;border-radius:8px;border:none;margin-top:8px;font-size:15px;font-weight:700}
    .inv-total-row.grand span:last-child{color:#c9a84c}
    .inv-footer{margin-top:40px;padding-top:24px;border-top:2px solid #f2ead8;display:flex;justify-content:space-between;align-items:flex-end}
    .inv-bank-details{font-size:12px;color:#4a5e72;line-height:1.7}
    .inv-bank-details strong{color:#0d1b2a;font-size:13px}
    .inv-sign{text-align:right}
    .inv-sign-line{width:140px;height:1px;background:#0d1b2a;margin:40px 0 6px auto}
    .inv-sign-label{font-size:11px;color:#4a5e72}
  </style>`;
}

// ===== INVOICES LIST =====
function renderInvoices() {
    const search = (document.getElementById('search-invoice')?.value || '').toLowerCase();
    const clientFilter = document.getElementById('filter-client')?.value || '';
    const gstFilter = document.getElementById('filter-gst')?.value || '';
    const yearFilter = document.getElementById('filter-year')?.value || '';

    let invs = [...DB.invoices].sort((a, b) => new Date(b.date) - new Date(a.date));

    if (search) {
        invs = invs.filter(i =>
            i.clientName?.toLowerCase().includes(search) ||
            i.invoiceNum?.toLowerCase().includes(search) ||
            i.period?.toLowerCase().includes(search)
        );
    }
    if (clientFilter) invs = invs.filter(i => i.clientId === clientFilter);
    if (gstFilter === 'gst') invs = invs.filter(i => i.withGST);
    if (gstFilter === 'nogst') invs = invs.filter(i => !i.withGST);
    if (yearFilter) invs = invs.filter(i => new Date(i.date).getFullYear() == yearFilter);

    // Update year filter options
    const years = [...new Set(DB.invoices.map(i => new Date(i.date).getFullYear()))].sort((a, b) => b - a);
    const yf = document.getElementById('filter-year');
    if (yf) {
        const cur = yf.value;
        yf.innerHTML = '<option value="">All Years</option>' + years.map(y => `<option value="${y}" ${y == cur ? 'selected' : ''}>${y}</option>`).join('');
    }

    const container = document.getElementById('invoices-table-container');
    if (!invs.length) {
        container.innerHTML = `<div class="empty-state"><div class="emoji">📄</div><h3>No Invoices Found</h3><p>Generate your first invoice or adjust your filters</p></div>`;
        return;
    }

    container.innerHTML = `
    <table class="invoices-table">
      <thead>
        <tr>
          <th>Invoice #</th>
          <th>Client</th>
          <th>Period</th>
          <th>Date</th>
          <th>Type</th>
          <th>Services</th>
          <th>Amount</th>
          <th>Actions</th>
        </tr>
      </thead>
      <tbody>
        ${invs.map(inv => `
          <tr>
            <td><span class="invoice-num">${inv.invoiceNum}</span></td>
            <td>
              <div style="font-weight:600;color:var(--navy)">${inv.clientName}</div>
              <div style="font-size:11px;color:var(--text2)">${inv.clientCity || ''}</div>
            </td>
            <td style="font-size:13px">${inv.period}</td>
            <td style="font-size:13px">${formatDate(inv.date)}</td>
            <td><span class="tag ${inv.withGST ? 'tag-gst' : 'tag-nogst'}">${inv.withGST ? 'GST' : 'No GST'}</span></td>
            <td>
              ${(inv.rows || []).map(r => `<span class="tag ${r.type.includes('House') ? 'tag-hk' : 'tag-security'}" style="margin:2px;font-size:10px">${r.type.split(' ')[0]}</span>`).join('')}
            </td>
            <td style="font-weight:700;color:var(--navy)">₹${fmt(inv.grandTotal || inv.grand)}</td>
            <td>
              <div class="table-actions">
                <button class="btn-icon" title="View" data-id="${inv.id}" data-action="view">👁️</button>
                <button class="btn-icon" title="Edit" data-id="${inv.id}" data-action="edit">✏️</button>
                <button class="btn-icon" title="Print" data-id="${inv.id}" data-action="print">🖨️</button>
                <button class="btn-icon del" title="Delete" data-id="${inv.id}" data-action="delete">🗑️</button>
              </div>
            </td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;
}

function viewInvoice(id) {
    const inv = DB.invoices.find(i => i.id === id);
    if (!inv) return;
    const client = DB.clients.find(c => c.id === inv.clientId) || {};

    const data = {
        ...inv,
        client: { name: inv.clientName, address: inv.clientAddress, city: inv.clientCity, gstin: inv.clientGstin, terms: client.terms },
        invNum: inv.invoiceNum,
        subtotal: inv.subtotal,
        cgst: inv.cgst,
        sgst: inv.sgst,
        gstAmt: inv.gstAmt,
        grand: inv.grandTotal || inv.grand
    };

    const html = buildInvoiceHTML(data).replace('id="printable-invoice"', 'id="view-printable"');
    document.getElementById('view-modal-body').innerHTML = html;
    document.getElementById('view-invoice-modal').classList.add('open');
}

function closeViewModal() {
    document.getElementById('view-invoice-modal').classList.remove('open');
}

function editInvoice(id) {
    const inv = DB.invoices.find(i => i.id === id);
    if (!inv) return;

    let rowsHTML = (inv.rows || []).map((r, idx) => `
    <tr>
      <td>
        <select style="padding:7px 10px;border:1.5px solid var(--border);border-radius:6px;font-family:'DM Sans';font-size:13px;min-width:160px" name="etype_${idx}">
          <option value="Security Guard" ${r.type === 'Security Guard' ? 'selected' : ''}>🔒 Security Guard</option>
          <option value="Security Supervisor" ${r.type === 'Security Supervisor' ? 'selected' : ''}>👮 Security Supervisor</option>
          <option value="Housekeeping Staff" ${r.type === 'Housekeeping Staff' ? 'selected' : ''}>🧹 Housekeeping Staff</option>
          <option value="Housekeeping Supervisor" ${r.type === 'Housekeeping Supervisor' ? 'selected' : ''}>🧽 HK Supervisor</option>
          <option value="Other" ${r.type === 'Other' ? 'selected' : ''}>📦 Other</option>
        </select>
      </td>
      <td><input type="number" name="estaff_${idx}" value="${r.staff}" min="1" style="width:70px" oninput="editRecalc()"></td>
      <td><input type="number" name="edays_${idx}" value="${r.days}" min="1" max="31" style="width:60px" oninput="editRecalc()"></td>
      <td><input type="number" name="erate_${idx}" value="${r.rate}" min="0" style="width:110px" oninput="editRecalc()"></td>
      <td id="eamt_${idx}" style="font-weight:600;color:var(--navy)">₹${fmt(r.amt)}</td>
      <td><button class="btn-icon del" onclick="this.closest('tr').remove();editRecalc()">🗑️</button></td>
    </tr>
  `).join('');

    document.getElementById('edit-modal-body').innerHTML = `
    <input type="hidden" id="edit-inv-id" value="${id}">
    <div class="form-row cols-3" style="margin-bottom:20px">
      <div class="field-group">
        <label class="field-label">Invoice Date</label>
        <input class="field-input" type="date" id="edit-date" value="${inv.date}">
      </div>
      <div class="field-group">
        <label class="field-label">Period</label>
        <input class="field-input" type="text" id="edit-period" value="${inv.period}">
      </div>
      <div class="field-group">
        <label class="field-label">Days</label>
        <input class="field-input" type="number" id="edit-days" value="${inv.days}" min="1" max="31" oninput="editRecalc()">
      </div>
    </div>
    <div style="overflow-x:auto">
      <table class="service-items-table" id="edit-svc-table">
        <thead>
          <tr>
            <th>Service</th><th>Staff</th><th>Days</th><th>Rate/Month</th><th>Amount</th><th></th>
          </tr>
        </thead>
        <tbody id="edit-svc-body">${rowsHTML}</tbody>
      </table>
    </div>
    <button class="btn-outline-sm" style="margin-top:10px" onclick="addEditServiceRow()">+ Add Row</button>
    <div id="edit-summary" style="margin-top:16px"></div>
  `;

    editRecalc();
    document.getElementById('edit-invoice-modal').classList.add('open');
}

let _editRowCount = 0;
function addEditServiceRow() {
    _editRowCount++;
    const idx = 'new_' + _editRowCount;
    const row = document.createElement('tr');
    row.innerHTML = `
    <td>
      <select style="padding:7px 10px;border:1.5px solid var(--border);border-radius:6px;font-family:'DM Sans';font-size:13px;min-width:160px" name="etype_${idx}">
        <option>🔒 Security Guard</option>
        <option>👮 Security Supervisor</option>
        <option>🧹 Housekeeping Staff</option>
      </select>
    </td>
    <td><input type="number" name="estaff_${idx}" value="1" min="1" style="width:70px" oninput="editRecalc()"></td>
    <td><input type="number" name="edays_${idx}" value="31" style="width:60px" oninput="editRecalc()"></td>
    <td><input type="number" name="erate_${idx}" value="0" style="width:110px" oninput="editRecalc()"></td>
    <td id="eamt_${idx}" style="font-weight:600">₹0</td>
    <td><button class="btn-icon del" onclick="this.closest('tr').remove();editRecalc()">🗑️</button></td>
  `;
    document.getElementById('edit-svc-body').appendChild(row);
}

function editRecalc() {
    let subtotal = 0;
    document.querySelectorAll('#edit-svc-body tr').forEach((row, idx) => {
        const inputs = row.querySelectorAll('input[type=number]');
        if (inputs.length < 3) return;
        const staff = parseFloat(inputs[0].value) || 0;
        const d = parseFloat(inputs[1].value) || 0;
        const rate = parseFloat(inputs[2].value) || 0;
        const amt = (rate / 31) * d * staff;
        const amtCell = row.cells[4];
        if (amtCell) amtCell.textContent = '₹' + fmt(amt);
        subtotal += amt;
    });

    const invId = document.getElementById('edit-inv-id')?.value;
    const inv = DB.invoices.find(i => i.id === invId);
    const withGST = inv?.withGST;
    const gstRate = inv?.gstRate || 18;
    const gst = withGST ? subtotal * gstRate / 100 : 0;
    const grand = subtotal + gst;

    const sumEl = document.getElementById('edit-summary');
    if (sumEl) {
        sumEl.innerHTML = `<div style="max-width:260px;margin-left:auto;background:var(--cream);border-radius:8px;padding:12px 16px;font-size:13px">
      <div style="display:flex;justify-content:space-between;padding:4px 0;border-bottom:1px solid var(--cream2)"><span>Subtotal</span><span>₹${fmt(subtotal)}</span></div>
      ${withGST ? `<div style="display:flex;justify-content:space-between;padding:4px 0;border-bottom:1px solid var(--cream2)"><span>GST (${gstRate}%)</span><span>₹${fmt(gst)}</span></div>` : ''}
      <div style="display:flex;justify-content:space-between;padding:6px 0;font-weight:700;color:var(--navy)"><span>Total</span><span>₹${fmt(grand)}</span></div>
    </div>`;
    }
}

function saveEditedInvoice() {
    const id = document.getElementById('edit-inv-id').value;
    const inv = DB.invoices.find(i => i.id === id);
    if (!inv) return;

    inv.date = document.getElementById('edit-date').value;
    inv.period = document.getElementById('edit-period').value;
    inv.days = document.getElementById('edit-days').value;

    const rows = [];
    let subtotal = 0;
    document.querySelectorAll('#edit-svc-body tr').forEach(row => {
        const sel = row.querySelector('select');
        const inputs = row.querySelectorAll('input[type=number]');
        if (!sel || inputs.length < 3) return;
        const type = sel.value.replace(/^[^\s]+ /, '');
        const staff = parseFloat(inputs[0].value) || 0;
        const d = parseFloat(inputs[1].value) || 0;
        const rate = parseFloat(inputs[2].value) || 0;
        const amt = (rate / 31) * d * staff;
        rows.push({ type, staff, days: d, rate, amt });
        subtotal += amt;
    });

    const gstRate = inv.gstRate || 18;
    const gstAmt = inv.withGST ? subtotal * gstRate / 100 : 0;
    const cgst = gstAmt / 2;
    const sgst = gstAmt / 2;
    const grand = subtotal + gstAmt;

    inv.rows = rows;
    inv.subtotal = subtotal;
    inv.cgst = cgst;
    inv.sgst = sgst;
    inv.gstAmt = gstAmt;
    inv.grand = grand;
    inv.grandTotal = grand;

    saveData();
    closeEditModal();
    renderInvoices();
    refreshDashboard();
    showToast('✅ Invoice updated!', 'success');
}

function closeEditModal() {
    document.getElementById('edit-invoice-modal').classList.remove('open');
}

function deleteInvoice(id) {
    if (!confirm('Are you sure you want to delete this invoice? This cannot be undone.')) return;
    DB.invoices = DB.invoices.filter(i => i.id !== id);
    saveData();
    renderInvoices();
    refreshDashboard();
    showToast('Invoice deleted', 'error');
}

function printInvoice(id) {
    const inv = DB.invoices.find(i => i.id === id);
    if (!inv) return;
    const client = DB.clients.find(c => c.id === inv.clientId) || {};
    const data = {
        ...inv,
        client: { name: inv.clientName, address: inv.clientAddress, city: inv.clientCity, gstin: inv.clientGstin, terms: client.terms },
        invNum: inv.invoiceNum,
        grand: inv.grandTotal || inv.grand
    };
    const html = buildInvoiceHTML(data);
    printWithIframe(html.replace(/class="invoice-preview"/, 'class="invoice-preview" style="margin:0;border:none"'));
}

// ===== CLIENTS =====
function saveClient() {
    const id = document.getElementById('edit-client-id').value || 'c_' + Date.now();
    const name = document.getElementById('c-name').value.trim();
    if (!name) { showToast('Client name is required', 'error'); return; }

    const services = [];
    document.querySelectorAll('#client-services-body tr').forEach(row => {
        const sel = row.querySelector('select');
        const inputs = row.querySelectorAll('input');
        if (!sel || inputs.length < 3) return;
        services.push({
            type: sel.value,
            desc: inputs[0].value,
            staff: parseInt(inputs[1].value) || 1,
            rate: parseFloat(inputs[2].value) || 0
        });
    });

    const client = {
        id,
        name,
        contact: document.getElementById('c-contact').value,
        address: document.getElementById('c-address').value,
        city: document.getElementById('c-city').value,
        state: document.getElementById('c-state').value,
        pin: document.getElementById('c-pin').value,
        phone: document.getElementById('c-phone').value,
        email: document.getElementById('c-email').value,
        gstType: document.querySelector('input[name="c-gst"]:checked')?.value || 'gst',
        gstin: document.getElementById('c-gstin').value,
        gstRate: parseInt(document.getElementById('c-gst-rate').value) || 18,
        terms: document.getElementById('c-terms').value,
        services,
        createdAt: new Date().toISOString()
    };

    const existing = DB.clients.findIndex(c => c.id === id);
    if (existing >= 0) DB.clients[existing] = client;
    else DB.clients.push(client);

    saveData();
    showToast('✅ Client saved!', 'success');
    clearClientForm();
    refreshDashboard();
    populateClientDropdowns();
}

function clearClientForm() {
    ['c-name', 'c-contact', 'c-address', 'c-city', 'c-state', 'c-pin', 'c-phone', 'c-email', 'c-gstin', 'c-terms'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = '';
    });
    document.getElementById('edit-client-id').value = '';
    document.getElementById('c-form-title') && (document.getElementById('c-form-title').textContent = 'Add New Client');
    document.getElementById('client-form-title').textContent = 'Add New Client';
    document.getElementById('client-services-body').innerHTML = '';
    addClientServiceRow();
}

function editClientNav(id) {
    const c = DB.clients.find(cl => cl.id === id);
    if (!c) return;

    document.getElementById('edit-client-id').value = c.id;
    document.getElementById('c-name').value = c.name || '';
    document.getElementById('c-contact').value = c.contact || '';
    document.getElementById('c-address').value = c.address || '';
    document.getElementById('c-city').value = c.city || '';
    document.getElementById('c-state').value = c.state || '';
    document.getElementById('c-pin').value = c.pin || '';
    document.getElementById('c-phone').value = c.phone || '';
    document.getElementById('c-email').value = c.email || '';
    document.getElementById('c-gstin').value = c.gstin || '';
    document.getElementById('c-terms').value = c.terms || '';
    document.getElementById('c-gst-rate').value = c.gstRate || 18;
    document.getElementById('client-form-title').textContent = 'Edit Client: ' + c.name;

    if (c.gstType === 'gst') document.getElementById('c-gst-yes').checked = true;
    else document.getElementById('c-gst-no').checked = true;

    document.getElementById('client-services-body').innerHTML = '';
    (c.services || []).forEach(s => addClientServiceRow(s));
    if (!c.services?.length) addClientServiceRow();

    showPanel('addclient', document.querySelectorAll('.nav-item')[4]);
}

function deleteClient(id) {
    const invCount = DB.invoices.filter(i => i.clientId === id).length;
    if (invCount > 0) {
        if (!confirm(`This client has ${invCount} invoice(s). Deleting will NOT remove invoices. Continue?`)) return;
    } else {
        if (!confirm('Delete this client?')) return;
    }
    DB.clients = DB.clients.filter(c => c.id !== id);
    saveData();
    renderClientsGrid();
    refreshDashboard();
    populateClientDropdowns();
    showToast('Client removed', 'error');
}

function renderClientsGrid() {
    const grid = document.getElementById('clients-grid');
    if (!DB.clients.length) {
        grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1">
      <div class="emoji">🏢</div>
      <h3>No Clients Yet</h3>
      <p>Add your first client to start generating invoices</p>
      <button class="btn-sm btn-gold" onclick="showPanel('addclient', document.querySelectorAll('.nav-item')[4])">+ Add Client</button>
    </div>`;
        return;
    }

    grid.innerHTML = DB.clients.map(c => {
        const invCount = DB.invoices.filter(i => i.clientId === c.id).length;
        const lastInv = DB.invoices.filter(i => i.clientId === c.id).sort((a, b) => new Date(b.date) - new Date(a.date))[0];
        return `
    <div class="client-card">
      <div class="client-card-header">
        <div class="client-avatar">${c.name[0].toUpperCase()}</div>
        <div style="display:flex;gap:6px">
          <button class="btn-icon" title="Edit" onclick="editClientNav('${c.id}')">✏️</button>
          <button class="btn-icon del" title="Delete" onclick="deleteClient('${c.id}')">🗑️</button>
        </div>
      </div>
      <div class="client-name">${c.name}</div>
      <div class="client-addr">${c.address ? c.address + ', ' : ''}${c.city || ''} ${c.pin || ''}</div>

      <div class="client-meta">
        <span class="tag ${c.gstType === 'gst' ? 'tag-gst' : 'tag-nogst'}">${c.gstType === 'gst' ? 'GST ' + c.gstRate + '%' : 'No GST'}</span>
        ${c.services?.map(s => `<span class="tag ${s.type.includes('House') ? 'tag-hk' : 'tag-security'}">${s.type.split(' ')[0]}: ${s.staff} × ₹${fmt(s.rate)}</span>`).join('') || ''}
      </div>
      <div style="margin-top:12px;padding-top:12px;border-top:1px solid var(--cream2);display:flex;justify-content:space-between;align-items:center;font-size:12px;color:var(--text2)">
        <span>📄 ${invCount} invoices</span>
        <span>${lastInv ? 'Last: ' + formatDate(lastInv.date) : 'No invoices yet'}</span>
      </div>
      ${c.phone ? `<div style="margin-top:8px;font-size:12px;color:var(--text2)">📞 ${c.phone}</div>` : ''}
    </div>`;
    }).join('');
}

function populateClientDropdowns() {
    const selects = ['inv-client', 'filter-client'];
    selects.forEach(id => {
        const el = document.getElementById(id);
        if (!el) return;
        const cur = el.value;
        el.innerHTML = id === 'inv-client'
            ? '<option value="">-- Select a client --</option>'
            : '<option value="">All Clients</option>';
        DB.clients.forEach(c => {
            const opt = document.createElement('option');
            opt.value = c.id;
            opt.textContent = c.name;
            if (c.id === cur) opt.selected = true;
            el.appendChild(opt);
        });
    });
}

// ===== HELPERS =====
function fmt(n) {
    if (isNaN(n)) return '0.00';
    return parseFloat(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatDate(d) {
    if (!d) return '—';
    const dt = new Date(d);
    return dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function showToast(msg, type = 'success') {
    const t = document.getElementById('toast');
    t.textContent = msg;
    t.className = 'toast ' + type;
    t.classList.add('show');
    setTimeout(() => t.classList.remove('show'), 3000);
}

// ===== SETTINGS & PASSWORD MANAGEMENT =====

function loadCredentialsInfo() {
    const username = localStorage.getItem('sw_username') || CREDS.username;
    const hasCustomPwd = !!localStorage.getItem('sw_pwd_hash');
    const el = document.getElementById('creds-info');
    if (!el) return;
    el.innerHTML = `
    <div style="background:var(--cream);border:1px solid var(--cream2);border-radius:10px;padding:16px 20px">
      <div style="display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px solid var(--cream2)">
        <span>👤 Username</span>
        <strong style="color:var(--navy);font-family:'DM Mono',monospace">${username}</strong>
      </div>
      <div style="display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px solid var(--cream2)">
        <span>🔑 Password</span>
        <strong style="color:var(--navy)">••••••••</strong>
      </div>
      <div style="display:flex;justify-content:space-between;padding:6px 0">
        <span>🔐 Storage type</span>
        <span class="tag tag-gst">SHA-256 Hash Only</span>
      </div>
      <div style="display:flex;justify-content:space-between;padding:6px 0">
        <span>📝 Password source</span>
        <span class="tag ${hasCustomPwd ? 'tag-security' : 'tag-nogst'}">${hasCustomPwd ? 'Custom (set by you)' : 'Default (please change)'}</span>
      </div>
    </div>
  `;
}

function checkPwdStrength() {
    const pwd = document.getElementById('new-password').value;
    const bar = document.getElementById('pwd-strength-bar');
    const label = document.getElementById('pwd-strength-label');
    const bars = [document.getElementById('ps1'), document.getElementById('ps2'), document.getElementById('ps3'), document.getElementById('ps4')];

    bar.style.display = pwd.length ? 'block' : 'none';
    if (!pwd.length) return;

    let score = 0;
    if (pwd.length >= 8) score++;
    if (pwd.length >= 12) score++;
    if (/[A-Z]/.test(pwd) && /[a-z]/.test(pwd)) score++;
    if (/[0-9]/.test(pwd) && /[^A-Za-z0-9]/.test(pwd)) score++;

    const colors = ['#e74c3c', '#e67e22', '#f1c40f', '#27ae60'];
    const labels = ['Weak', 'Fair', 'Good', 'Strong'];
    bars.forEach((b, i) => b.style.background = i < score ? colors[score - 1] : 'var(--cream2)');
    label.textContent = 'Strength: ' + (labels[score - 1] || 'Very Weak');
    label.style.color = colors[score - 1] || '#e74c3c';
}

async function changeUsername() {
    const newUser = document.getElementById('new-username').value.trim();
    if (!newUser) { showToast('Please enter a new username', 'error'); return; }
    if (newUser.length < 3) { showToast('Username must be at least 3 characters', 'error'); return; }
    localStorage.setItem('sw_username', newUser);
    document.getElementById('new-username').value = '';
    loadCredentialsInfo();
    showToast('✅ Username updated! Use it on next login.', 'success');
}

async function changePassword() {
    const curr = document.getElementById('curr-password').value;
    const newPwd = document.getElementById('new-password').value;
    const confirm = document.getElementById('confirm-password').value;

    if (!curr || !newPwd || !confirm) {
        showToast('Please fill all password fields', 'error'); return;
    }
    if (newPwd.length < 8) {
        showToast('New password must be at least 8 characters', 'error'); return;
    }
    if (newPwd !== confirm) {
        showToast('New passwords do not match', 'error');
        document.getElementById('confirm-password').style.borderColor = 'var(--red)';
        setTimeout(() => document.getElementById('confirm-password').style.borderColor = '', 1500);
        return;
    }

    // Verify current password
    const storedHash = localStorage.getItem('sw_pwd_hash') || CREDS.passwordHash;
    const currHash = await hashPassword(curr);
    if (currHash !== storedHash) {
        showToast('❌ Current password is incorrect', 'error');
        document.getElementById('curr-password').style.borderColor = 'var(--red)';
        setTimeout(() => document.getElementById('curr-password').style.borderColor = '', 1500);
        document.getElementById('curr-password').value = '';
        return;
    }

    // Save new hash
    const newHash = await hashPassword(newPwd);
    localStorage.setItem('sw_pwd_hash', newHash);

    // Clear fields
    ['curr-password', 'new-password', 'confirm-password'].forEach(id => document.getElementById(id).value = '');
    document.getElementById('pwd-strength-bar').style.display = 'none';

    loadCredentialsInfo();
    showToast('✅ Password changed successfully!', 'success');
}

// ===== EVENT DELEGATION for invoice table buttons =====
document.addEventListener('click', function (e) {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const action = btn.getAttribute('data-action');
    const id = btn.getAttribute('data-id');
    if (!id) return;
    if (action === 'view') viewInvoice(id);
    if (action === 'edit') editInvoice(id);
    if (action === 'print') printInvoice(id);
    if (action === 'delete') deleteInvoice(id);
});

// ===== SETTINGS FUNCTIONS =====
async function saveScriptUrl() {
    const url = document.getElementById('settings-url').value.trim();
    const result = document.getElementById('url-test-result');
    if (!url) { result.innerHTML = '<span style="color:var(--red)">Please enter a URL</span>'; return; }
    if (!url.includes('script.google.com')) {
        result.innerHTML = '<span style="color:var(--red)">This does not look like an Apps Script URL</span>'; return;
    }
    result.innerHTML = '<span style="color:var(--gold)">Testing connection...</span>';
    localStorage.setItem('sw_script_url', url);
    SCRIPT_URL = url;
    try {
        const data = await apiCall('getAll');
        DB.clients = data.clients || [];
        DB.invoices = data.invoices || [];
        saveCache();
        refreshDashboard(); populateClientDropdowns(); renderClientsGrid(); renderInvoices();
        showSyncStatus('ok');
        result.innerHTML = '<span style="color:#27ae60">✅ Connected! ' + DB.clients.length + ' clients, ' + DB.invoices.length + ' invoices loaded.</span>';
    } catch (e) {
        showSyncStatus('error');
        result.innerHTML = '<span style="color:var(--red)">❌ Connection failed: ' + e.message + '. Make sure the script is deployed with access set to Anyone.</span>';
    }
}

async function manualSync() {
    const synced = await syncFromSheets();
    if (synced) {
        refreshDashboard(); populateClientDropdowns(); renderClientsGrid(); renderInvoices();
        showToast('✅ Synced from Google Sheets!', 'success');
    } else {
        showToast('Sync failed — check your URL in Settings', 'error');
    }
}

// ===== CONTACT SETTINGS =====
function loadContactSettings() {
    const sp = document.getElementById('settings-phone');
    const sw = document.getElementById('settings-wa');
    const se = document.getElementById('settings-email');
    if (sp) sp.value = _publicContact.phone || '';
    if (sw) sw.value = _publicContact.wa || '';
    if (se) se.value = _publicContact.email || '';
    updatePublicPhoneDisplay();
}

async function saveContactSettings() {
    const phone = document.getElementById('settings-phone').value.trim();
    const wa = document.getElementById('settings-wa').value.trim();
    const email = document.getElementById('settings-email').value.trim();
    const ok = await saveContactToSheets(phone, wa, email);
    if (ok) {
        _publicContact = { phone, wa, email };
        updatePublicPhoneDisplay();
        showToast('Contact info saved!', 'success');
    }
}

function updatePublicPhoneDisplay() {
    const phone = _publicContact.phone || '';
    const wa = _publicContact.wa || '';
    // Homepage section
    const phoneDisplay = document.getElementById('contact-phone-display');
    const callLink = document.getElementById('contact-call-link');
    const phoneText = document.getElementById('contact-phone-text');
    const waLink = document.getElementById('contact-wa-link');
    if (phone && phoneDisplay) {
        phoneDisplay.style.display = 'block';
        if (callLink) callLink.href = 'tel:' + String(phone).replace(/\s/g, '');
        if (phoneText) phoneText.textContent = phone;
    }
    if (wa && waLink) waLink.href = 'https://wa.me/' + String(wa).replace(/\D/g, '');
    // Modal
    const cmRow = document.getElementById('cm-phone-row');
    const cmCall = document.getElementById('cm-call-btn');
    const cmWa = document.getElementById('cm-wa-btn');
    if (phone && cmRow) {
        cmRow.style.display = 'block';
        if (cmCall) { cmCall.href = 'tel:' + String(phone).replace(/\s/g, ''); cmCall.innerHTML = '📞 ' + phone; }
    }
    if (wa && cmWa) cmWa.href = 'https://wa.me/' + String(wa).replace(/\D/g, '');
}

// ===== CONTACT MODAL =====
function openContactModal() {
    updatePublicPhoneDisplay();
    document.getElementById('contact-modal').classList.add('open');
}
function closeContactModal() {
    document.getElementById('contact-modal').classList.remove('open');
}

function submitContactForm(source) {
    const p = (source === 'modal') ? 'cm' : 'cf';
    const name = (document.getElementById(p + '-name') || {}).value || '';
    const email = (document.getElementById(p + '-email') || {}).value || '';
    const phone = (document.getElementById(p + '-phone-input') || document.getElementById(p + '-phone') || {}).value || '';
    const service = (document.getElementById(p + '-service') || {}).value || '';
    const budget = (document.getElementById(p + '-budget') || {}).value || '';
    const msg = (document.getElementById(p + '-message') || {}).value || '';
    const resultEl = document.getElementById(p + '-result');

    if (!name.trim() || !email.trim() || !phone.trim()) {
        if (resultEl) { resultEl.style.display = 'block'; resultEl.style.color = 'var(--red)'; resultEl.textContent = 'Please fill Name, Email and Phone.'; }
        return;
    }

    const adminEmail = _publicContact.email || '';
    const waNum = (_publicContact.wa || '').replace(/\D/g, '');

    const body = 'New Enquiry from MSG Security Services Website\n\nName: ' + name.trim() +
        '\nEmail: ' + email.trim() + '\nPhone: ' + phone.trim() +
        '\nService: ' + (service || 'Not specified') +
        '\nBudget: ' + (budget || 'Not mentioned') +
        '\nMessage: ' + (msg || 'None') +
        '\nSubmitted: ' + new Date().toLocaleString();

    if (adminEmail) {
        window.open('mailto:' + adminEmail + '?subject=' + encodeURIComponent('New Enquiry - ' + name.trim()) + '&body=' + encodeURIComponent(body), '_blank');
    }
    if (waNum) {
        setTimeout(function () { window.open('https://wa.me/' + waNum + '?text=' + encodeURIComponent(body), '_blank'); }, 700);
    }

    if (resultEl) { resultEl.style.display = 'block'; resultEl.style.color = '#27ae60'; resultEl.textContent = 'Your enquiry has been sent! We will contact you shortly.'; }
    ['name', 'email', 'phone-input', 'service', 'budget', 'message'].forEach(function (f) {
        const el = document.getElementById(p + '-' + f) || document.getElementById(p + '-phone');
        if (el) el.value = '';
    });
}

// Triple-click on logo to reveal admin login
(function () {
    var clicks = 0, timer;
    document.addEventListener('click', function (e) {
        if (!e.target.closest('.nav-logo')) return;
        clicks++; clearTimeout(timer);
        timer = setTimeout(function () { clicks = 0; }, 600);
        if (clicks >= 3) { clicks = 0; openLogin(); }
    });
})();

// ===== SHARED DATA: Contact & Gallery (stored in Google Sheets) =====
// These are visible to ALL visitors — fetched from Sheets on every page load.
// Admin credentials and the Script URL stay in localStorage (they're config, not content).

var _publicContact = { phone: '', wa: '', email: '' };
var _galleryCache = [];

// ── Gallery localStorage cache (persists across refreshes without Sheets) ──
var GALLERY_CACHE_KEY = 'MSG_gallery_cache';

function saveGalleryToLocal(imgs) {
    try { localStorage.setItem(GALLERY_CACHE_KEY, JSON.stringify(imgs)); } catch (e) { console.warn('Gallery localStorage save failed:', e); }
}

function loadGalleryFromLocal() {
    try { var d = localStorage.getItem(GALLERY_CACHE_KEY); return d ? JSON.parse(d) : []; } catch (e) { return []; }
}

async function fetchPublicData() {
    var url = localStorage.getItem('sw_script_url') || '';
    if (!url) return null;
    try {
        var res = await fetch(url + '?action=getPublic');
        if (!res.ok) return null;
        return await res.json();
    } catch (e) { return null; }
}

async function saveGalleryToSheets(imgs) {
    // Always save to localStorage first so gallery persists without Sheets
    saveGalleryToLocal(imgs);
    if (!SCRIPT_URL) {
        // No Sheets connected — localStorage-only mode, that's fine
        return true;
    }
    try {
        // Strip large base64 src before sending to Sheets to avoid [] truncation.
        // We store only metadata in Sheets; the full image stays in localStorage.
        var sheetsPayload = imgs.map(function (img) {
            return { id: img.id, caption: img.caption, hasLocalSrc: true };
        });
        await apiCall('saveGallery', { gallery: sheetsPayload });
        return true;
    } catch (e) {
        // Sheets failed but localStorage already saved — not a hard failure
        console.warn('Gallery Sheets sync failed (local copy saved):', e.message);
        return true;
    }
}

async function saveContactToSheets(phone, wa, email) {
    if (!SCRIPT_URL) { showToast('Connect Google Sheets in Settings first', 'error'); return false; }
    try {
        await apiCall('saveContact', { phone: phone, wa: wa, email: email });
        return true;
    } catch (e) { showToast('Failed to save contact: ' + e.message, 'error'); return false; }
}

// ===== GALLERY =====
function readFileAsDataURL(file) {
    return new Promise(function (resolve, reject) {
        var reader = new FileReader();
        reader.onload = function (e) { resolve(e.target.result); };
        reader.onerror = function () { reject(new Error('Failed to read ' + file.name)); };
        reader.readAsDataURL(file);
    });
}

async function uploadGalleryImages(input) {
    var files = Array.from(input.files);
    if (!files.length) return;
    var lbl = document.getElementById('gallery-upload-label');
    if (lbl) lbl.textContent = '\u23f3 Uploading\u2026';

    var gallery = _galleryCache.slice();
    // Read each file sequentially to avoid race conditions and ID collisions
    for (var i = 0; i < files.length; i++) {
        try {
            var src = await readFileAsDataURL(files[i]);
            var uniqueId = 'img_' + Date.now() + '_' + i + '_' + Math.floor(Math.random() * 99999);
            gallery.push({ id: uniqueId, src: src, caption: files[i].name.replace(/\.[^\.]+$/, '') });
        } catch (e) {
            showToast('Could not read file: ' + files[i].name, 'error');
        }
    }

    var ok = await saveGalleryToSheets(gallery);
    if (ok) {
        _galleryCache = gallery;
        renderAdminGallery();
        renderHomepageGallery();
        showToast('Gallery saved! ' + files.length + ' image' + (files.length !== 1 ? 's' : '') + ' added.', 'success');
    }
    if (lbl) lbl.innerHTML = '\ud83d\udcf7 Upload Images';
    input.value = '';
}

function renderAdminGallery() {
    var gallery = _galleryCache;
    var grid = document.getElementById('admin-gallery-grid');
    var lbl = document.getElementById('gallery-count-label');
    if (!grid) return;
    if (lbl) lbl.textContent = gallery.length + ' image' + (gallery.length !== 1 ? 's' : '');
    if (!gallery.length) { grid.innerHTML = '<div style="font-size:13px;color:var(--text2);padding:8px 0">No images yet. Use the Upload button above to add gallery images.</div>'; return; }
    grid.innerHTML = gallery.map(function (img) {
        return '<div style="position:relative;border-radius:10px;overflow:hidden;aspect-ratio:4/3;background:var(--cream2)">'
            + '<img src="' + img.src + '" style="width:100%;height:100%;object-fit:cover" alt="' + img.caption + '">'
            + '<button onclick="deleteGalleryImage(\'' + img.id + '\')" style="position:absolute;top:6px;right:6px;background:rgba(192,57,43,0.9);border:none;color:white;border-radius:6px;width:26px;height:26px;cursor:pointer;font-size:14px;display:flex;align-items:center;justify-content:center;line-height:1">\u2715</button>'
            + '<div style="position:absolute;bottom:0;left:0;right:0;background:rgba(0,0,0,0.55);padding:5px 8px;font-size:11px;color:white;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + img.caption + '</div>'
            + '</div>';
    }).join('');
}

async function deleteGalleryImage(id) {
    if (!confirm('Remove this image from the gallery?')) return;
    var gallery = _galleryCache.filter(function (img) { return img.id !== id; });
    var ok = await saveGalleryToSheets(gallery);
    if (ok) { _galleryCache = gallery; renderAdminGallery(); renderHomepageGallery(); showToast('Image removed', 'error'); }
}

function renderHomepageGallery() {
    // var gallery = _galleryCache;
    var grid = document.getElementById('homepage-gallery');
    if (!grid) return;

    // Build combined gallery: hardcoded files first, then localStorage uploads
    var hardcoded = (_siteConfig && _siteConfig.gallery) ? _siteConfig.gallery : [];
    var uploaded = _galleryCache || [];

    var hardcodedItems = hardcoded.map(function (item) {
        return { src: 'assets/gallery/' + item.filename, caption: item.caption || item.filename, id: 'hc_' + item.filename };
    });
    var allItems = hardcodedItems.concat(uploaded);

    if (!allItems.length) { grid.innerHTML = '<div class="gallery-empty">Gallery coming soon!</div>'; return; }
    grid.innerHTML = allItems.map(function (img) {
        return '<div class="gallery-item" onclick="openLightboxByUrl(\'' + img.src.replace(/'/g, "\\'") + '\',\'' + (img.caption || '').replace(/'/g, "\\'") + '\')">'
            + '<img src="' + img.src + '" alt="' + img.caption + '" loading="lazy">'
            + '<div class="gallery-overlay"><div class="gallery-caption">' + img.caption + '</div></div>'
            + '</div>';
    }).join('');
}

function openLightboxByUrl(src, caption) {
    document.getElementById('lightbox-img').src = src;
    document.getElementById('lightbox').classList.add('open');
    document.body.style.overflow = 'hidden';
}
//     if (!gallery.length) { grid.innerHTML = '<div class="gallery-empty">Gallery coming soon!</div>'; return; }
//     grid.innerHTML = gallery.map(function (img) {
//         return '<div class="gallery-item" onclick="openLightbox(\'' + img.id + '\')">'
//             + '<img src="' + img.src + '" alt="' + img.caption + '" loading="lazy">'
//             + '<div class="gallery-overlay"><div class="gallery-caption">' + img.caption + '</div></div>'
//             + '</div>';
//     }).join('');
// }

function openLightbox(id) {
    var img = _galleryCache.find(function (i) { return i.id === id; });
    if (!img) return;
    openLightboxByUrl(img.src, img.caption);
    // document.getElementById('lightbox-img').src = img.src;
    // document.getElementById('lightbox').classList.add('open');
    // document.body.style.overflow = 'hidden';
}
function closeLightbox() {
    document.getElementById('lightbox').classList.remove('open');
    document.body.style.overflow = '';
}

// ===== HARDCODED SITE CONFIG =====
// Gallery images from assets/gallery/ folder — visible to ALL visitors without login
// Admin can update these from Settings panel; stored in localStorage as site config
var SITE_CONFIG_KEY = 'MSG_site_config';

var DEFAULT_SITE_CONFIG = {
    // Add your gallery images here (place files in assets/gallery/)
    gallery: [
        // Example: { filename: 'team-photo.jpg', caption: 'Our Security Team' }
    ],
    contact: {
        phone: '+91 8149862034',
        wa: '918149862034',
        email: 'msgsecurityservices@gmail.com'
    }
};

function loadSiteConfig() {
    try {
        var d = localStorage.getItem(SITE_CONFIG_KEY);
        if (d) return JSON.parse(d);
    } catch (e) {}
    return JSON.parse(JSON.stringify(DEFAULT_SITE_CONFIG));
}

function saveSiteConfig(config) {
    try { localStorage.setItem(SITE_CONFIG_KEY, JSON.stringify(config)); } catch (e) {}
}

var _siteConfig = loadSiteConfig();

// Merge _publicContact from site config on init
(function () {
    if (_siteConfig.contact) {
        _publicContact.phone = _siteConfig.contact.phone || _publicContact.phone;
        _publicContact.wa = _siteConfig.contact.wa || _publicContact.wa;
        _publicContact.email = _siteConfig.contact.email || _publicContact.email;
    }
})();

// ===== HARDCODED GALLERY ADMIN FUNCTIONS =====
function renderHardcodedGalleryList() {
    var list = document.getElementById('hardcoded-gallery-list');
    if (!list) return;
    var gallery = _siteConfig.gallery || [];
    if (!gallery.length) {
        list.innerHTML = '<div style="font-size:13px;color:var(--text2);padding:8px 0 4px">No hardcoded images yet. Add filenames below.</div>';
        return;
    }
    list.innerHTML = '<div style="display:flex;flex-direction:column;gap:8px">' + gallery.map(function (item, idx) {
        return '<div style="display:flex;align-items:center;gap:10px;background:var(--cream);border:1px solid var(--cream2);border-radius:8px;padding:8px 12px">'
            + '<span style="font-size:18px">🖼️</span>'
            + '<div style="flex:1;min-width:0">'
            + '<div style="font-size:13px;font-weight:600;color:var(--navy);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">assets/gallery/' + item.filename + '</div>'
            + '<div style="font-size:12px;color:var(--text2)">' + (item.caption || 'No caption') + '</div>'
            + '</div>'
            + '<button onclick="removeHardcodedEntry(' + idx + ')" style="background:rgba(192,57,43,0.1);border:1px solid rgba(192,57,43,0.2);color:var(--red);border-radius:6px;padding:4px 10px;font-size:12px;cursor:pointer">Remove</button>'
            + '</div>';
    }).join('') + '</div>';
}

function addHardcodedGalleryEntry() {
    var filename = (document.getElementById('new-gallery-filename').value || '').trim();
    var caption = (document.getElementById('new-gallery-caption').value || '').trim();
    if (!filename) { showToast('Enter a filename', 'error'); return; }
    if (!_siteConfig.gallery) _siteConfig.gallery = [];
    _siteConfig.gallery.push({ filename: filename, caption: caption || filename.replace(/\.[^.]+$/, '') });
    document.getElementById('new-gallery-filename').value = '';
    document.getElementById('new-gallery-caption').value = '';
    renderHardcodedGalleryList();
    showToast('Entry added — click Save Gallery Config to apply', 'success');
}

function removeHardcodedEntry(idx) {
    _siteConfig.gallery.splice(idx, 1);
    renderHardcodedGalleryList();
}

function saveHardcodedGallery() {
    saveSiteConfig(_siteConfig);
    renderHomepageGallery();
    showToast('✅ Gallery config saved! Visitors will now see these images.', 'success');
}

// ===== SAVE CONTACT (hardcoded approach) =====
async function saveContactSettings() {
    var phone = document.getElementById('settings-phone').value.trim();
    var wa = document.getElementById('settings-wa').value.trim();
    var email = document.getElementById('settings-email').value.trim();

    // Save to site config (localStorage — immediate, device-local)
    _siteConfig.contact = { phone: phone, wa: wa, email: email };
    saveSiteConfig(_siteConfig);
    _publicContact = { phone: phone, wa: wa, email: email };
    updatePublicPhoneDisplay();
    showToast('✅ Contact info saved! Visible to all visitors on this device.', 'success');

    // Also try to push to Sheets if connected (for cross-device)
    if (SCRIPT_URL) {
        try { await saveContactToSheets(phone, wa, email); } catch (e) {}
    }
}

// On every page load: load gallery + contact from site config immediately
document.addEventListener('DOMContentLoaded', async function () {
    // Load site config contact first
    _siteConfig = loadSiteConfig();
    if (_siteConfig.contact) {
        _publicContact.phone = _siteConfig.contact.phone || _publicContact.phone;
        _publicContact.wa = _siteConfig.contact.wa || _publicContact.wa;
        _publicContact.email = _siteConfig.contact.email || _publicContact.email;
    }
    updatePublicPhoneDisplay();

    // Render hardcoded gallery from assets/gallery/
    renderHomepageGallery();

    // Also load localStorage-uploaded images (supplement)
    var localGallery = loadGalleryFromLocal();
    if (localGallery.length) {
        _galleryCache = localGallery;
        renderHomepageGallery();
    }

    // Try fetching from Sheets for cross-device contact sync
    var data = await fetchPublicData();
    if (data) {
        if (data.phone !== undefined && data.phone) _publicContact.phone = data.phone;
        if (data.wa !== undefined && data.wa) _publicContact.wa = data.wa;
        if (data.email !== undefined && data.email) _publicContact.email = data.email;
    }
    updatePublicPhoneDisplay();
    // if (!localGallery.length) renderHomepageGallery();
});

// ===== SAMPLE DATA =====
function seedData() {
    if (DB.clients.length > 0) return;

    DB.clients = [
        {
            id: 'c_demo1',
            name: 'Reliance Corporate Park',
            contact: 'Rajesh Sharma',
            address: 'Plot 15, MIDC Industrial Area',
            city: 'Navi Mumbai',
            state: 'Maharashtra',
            pin: '400710',
            phone: '022-67891234',
            email: 'admin@reliancecorp.com',
            gstType: 'gst',
            gstin: '27RELIANCE001Z5',
            gstRate: 18,
            terms: 'Net 30 days',
            services: [
                { type: 'Security Guard', desc: 'Armed security', staff: 4, rate: 18500 },
                { type: 'Housekeeping Staff', desc: 'Office cleaning', staff: 2, rate: 14000 }
            ],
            createdAt: new Date().toISOString()
        },
        {
            id: 'c_demo2',
            name: 'Sunrise Residency',
            contact: 'Mrs. Priya Nair',
            address: '88, Baner Road',
            city: 'Pune',
            state: 'Maharashtra',
            pin: '411045',
            phone: '020-66554433',
            email: 'manager@sunriseresi.com',
            gstType: 'nogst',
            gstin: '',
            gstRate: 18,
            terms: 'Net 15 days',
            services: [
                { type: 'Security Guard', desc: 'Night security', staff: 2, rate: 17000 }
            ],
            createdAt: new Date().toISOString()
        }
    ];

    saveData();
}

seedData();