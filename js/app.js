// ==========================================================================
// DDC STEEL·OS — CORE CONTROLLER, MULTI-WORKSPACE ROUTER & TELEMETRY ENGINE
// ==========================================================================

if (window.Chart && window.ChartDataLabels) {
    Chart.register(ChartDataLabels);
}

let rawTransData = [];
let currentData = [];
let rawInvData = [];
let currentInvData = [];
let rawTransDetailData = [];
let charts = {};

let selectedInvKeys = new Set();
let selectedTransKeys = new Set();
let selectedInvThick = new Set();
let selectedTransThick = new Set();

let invModalInstance = null;
let transModalInstance = null;
let currentTransType = 'NHAP';
let currentTransDetailData = [];
let currentTableData = [];

let rawProgressData = [];
let rawImportPlanData = [];
let rawZ93Data = [];
let rawIncomingData = [];
let rawTransferData = [];
let rawActualInvData = [];
let masterItemsData = [];

let currentTotals = { in: 0, out: 0, ton: 0 };
let isUserAuthenticated = false;
let pendingSaveAction = null;
let currentZ93Project = null;
let globalSteelType = 'ALL';
let currentProgressMode = 'NORMAL';
let activeWorkspaceKey = 'overview';

const WORKSPACE_MAP = {
    overview: 'overviewWorkspace',
    warehouse3d: 'warehouse3dArea',
    progress: 'progressArea',
    incoming: 'incomingArea',
    transfer: 'transferArea',
    z93: 'z93Area',
    diary: 'tableSection',
    over: 'overAllocatedArea'
};

const SIDE_PANEL_IDS = ['progressArea', 'overAllocatedArea', 'z93Area', 'incomingArea', 'transferArea', 'tableSection', 'warehouse3dArea'];

window.addEventListener('DOMContentLoaded', () => {
    syncThemeIcon();

    invModalInstance = new bootstrap.Modal(document.getElementById('inventoryModal'));
    transModalInstance = new bootstrap.Modal(document.getElementById('transactionModal'));

    if (window.jQuery && $.fn.select2) {
        $('#projectFilter').select2().on('select2:select', function () {
            this.dispatchEvent(new Event('change'));
        });
        $('#filterInvCategory, #filterInvBatch, #filterInvProject').select2({
            dropdownParent: $('#inventoryModal')
        }).on('select2:select', function () {
            this.dispatchEvent(new Event('change'));
        });
        $('#filterTransSpec, #filterTransProject').select2({
            dropdownParent: $('#transactionModal')
        }).on('select2:select', function () {
            this.dispatchEvent(new Event('change'));
        });
    }

    const bindDebouncedInput = (id, fn) => {
        const el = document.getElementById(id);
        if (el) el.addEventListener('input', debounce(fn));
    };
    bindDebouncedInput('filterTableCode', updateTableView);
    bindDebouncedInput('filterTableName', updateTableView);
    bindDebouncedInput('filterTableSpec', updateTableView);
    bindDebouncedInput('searchInv', () => filterInventoryData());
    bindDebouncedInput('searchTrans', () => filterTransactionData());
    bindDebouncedInput('searchProgress', showProgressGrid);
    bindDebouncedInput('searchZ93', () => currentZ93Project ? showZ93Detail(currentZ93Project) : showZ93Grid());
    bindDebouncedInput('searchIncoming', showIncomingGrid);
    bindDebouncedInput('searchTransfer', showTransferGrid);
    bindDebouncedInput('search3D', () => {
        if (window.Warehouse3D) Warehouse3D.setSearch(document.getElementById('search3D').value);
    });

    bootstrapData();
});

// -------------------- ADAPTIVE DARK / LIGHT THEME ENGINE --------------------
function syncThemeIcon() {
    const theme = document.documentElement.getAttribute('data-theme') || 'light';
    const ico = document.getElementById('icoThemeToggle');
    if (ico) {
        ico.className = theme === 'dark' ? 'fa-solid fa-sun' : 'fa-solid fa-moon';
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
        metaTheme.setAttribute('content', theme === 'dark' ? '#090b10' : '#ffffff');
    }
}

function toggleAppTheme() {
    const current = document.documentElement.getAttribute('data-theme') || 'light';
    const next = current === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem('STEEL_OS_THEME_V2', next); } catch (e) {}
    syncThemeIcon();
    if (typeof rerenderChartsForTheme === 'function') {
        rerenderChartsForTheme();
    }
}

// -------------------- DATA BOOTSTRAP & LIVE GOOGLE SHEET SYNC --------------------
function isHeaderLeakRow(r) {
    const code = String(r?.code || '').trim().toLowerCase();
    const name = String(r?.name || '').trim().toLowerCase();
    return code === 'material' || code === 'mã vật tư' || code === 'mã vt' || name === 'material description';
}

function applyDataset(data) {
    rawTransData = (data.transactions || []).filter(r => !isHeaderLeakRow(r));
    rawInvData = (data.inventory || []).filter(r => !isHeaderLeakRow(r));
    rawProgressData = (data.progress || []).filter(r => !isHeaderLeakRow(r));
    rawImportPlanData = data.importPlan || [];
    rawZ93Data = (data.z93 || []).filter(r => !isHeaderLeakRow(r));
    rawIncomingData = (data.incoming || []).filter(r => !isHeaderLeakRow(r));
    rawTransferData = (data.transfer || []).filter(r => !isHeaderLeakRow(r));
    rawActualInvData = (data.actualInv || []).filter(r => !isHeaderLeakRow(r));
    masterItemsData = (data.masterItems || []).filter(r => !isHeaderLeakRow(r));

    normalizeAllProjects();
    populateProjectFilter();
    filterData();

    refreshActiveWorkspaceContent();
}

function refreshActiveWorkspaceContent() {
    if (activeWorkspaceKey === 'progress') showProgressGrid();
    else if (activeWorkspaceKey === 'z93') showZ93Grid();
    else if (activeWorkspaceKey === 'incoming') showIncomingGrid();
    else if (activeWorkspaceKey === 'transfer') showTransferGrid();
    else if (activeWorkspaceKey === 'over') renderOverAllocatedTable();
    else if (activeWorkspaceKey === 'diary') updateTableView();
    else if (activeWorkspaceKey === 'warehouse3d' && window.Warehouse3D) Warehouse3D.refresh();
}

async function persistCurrentDataToCache() {
    await SteelCache.set({
        transactions: rawTransData,
        inventory: rawInvData,
        progress: rawProgressData,
        importPlan: rawImportPlanData,
        z93: rawZ93Data,
        incoming: rawIncomingData,
        transfer: rawTransferData,
        actualInv: rawActualInvData,
        masterItems: masterItemsData
    });
}

async function bootstrapData() {
    setTopLoading(true);
    const apiUrl = getApiUrl();

    const cached = await SteelCache.get();
    if (cached && cached.data) {
        applyDataset(cached.data);
        const timeStr = new Date(cached.savedAt).toLocaleTimeString('vi-VN');
        updateConnectionBadge(apiUrl ? 'syncing' : 'snapshot', apiUrl ? 'Đang đồng bộ...' : 'Cache cục bộ', `Lưu lúc ${timeStr}`);
    } else {
        const snap = await SteelAPI.loadSnapshot();
        if (snap) {
            applyDataset(snap);
            const genAt = snap.generatedAt || 'Google Sheet';
            updateConnectionBadge(apiUrl ? 'syncing' : 'snapshot', apiUrl ? 'Đang đồng bộ...' : 'Snapshot thật', `${genAt}`);
        }
    }

    if (apiUrl) {
        await refreshData(false);
    } else {
        setTopLoading(false);
    }
}

async function refreshData(forceRefresh = false) {
    const apiUrl = getApiUrl();
    const btn = document.getElementById('btnRefreshData');
    setTopLoading(true);
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i><span class="os-hide-md">Đang tải...</span>';
    }

    try {
        if (apiUrl) {
            updateConnectionBadge('syncing', 'Đang đồng bộ...', 'Kết nối Sheet');
            const liveData = await SteelAPI.fetchLive(forceRefresh);
            if (liveData) {
                applyDataset(liveData);
                await SteelCache.set(liveData);
                const nowStr = new Date().toLocaleTimeString('vi-VN');
                updateConnectionBadge('live', 'Sheet Live', `Lúc ${nowStr}`);
                if (forceRefresh) showAppToast("Đã cập nhật dữ liệu mới nhất từ Google Sheet!", "success");
            }
        } else {
            const snap = await SteelAPI.loadSnapshot();
            if (snap) {
                applyDataset(snap);
                updateConnectionBadge('snapshot', 'Snapshot thật', 'Bấm kết nối API');
                if (forceRefresh) showAppToast("Đang dùng dữ liệu Snapshot. Bấm nút Kết nối trên thanh trên cùng để đồng bộ Google Sheet Live!", "info");
            }
        }
    } catch (err) {
        updateConnectionBadge('error', 'Lỗi kết nối', err.message.slice(0, 28));
        showAppToast("Không thể đồng bộ Google Sheet: " + err.message, "danger");
    } finally {
        setTopLoading(false);
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = '<i class="fa-solid fa-arrows-rotate"></i><span class="os-hide-md">Đồng bộ</span>';
        }
    }
}

// -------------------- FILTERS: MATERIAL TYPE, TIME & PROJECT --------------------
function changeSteelType(type) {
    globalSteelType = type;
    filterData();
    refreshActiveWorkspaceContent();
}

function populateProjectFilter() {
    const projs = new Set();
    masterItemsData.forEach(r => { if (r.project) projs.add(r.project); });
    rawInvData.forEach(r => { if (r.project) projs.add(r.project); });
    rawTransData.forEach(r => { if (r.project) projs.add(r.project); });

    const pSelect = document.getElementById('projectFilter');
    if (!pSelect) return;
    const prevVal = pSelect.value || 'ALL';
    pSelect.innerHTML = '<option value="ALL">-- Tất cả Dự án --</option>' +
        Array.from(projs).sort().map(p => `<option value="${escapeHtml(p)}">${escapeHtml(p)}</option>`).join('');
    if (projs.has(prevVal)) pSelect.value = prevVal;
    if (window.jQuery && $.fn.select2) $('#projectFilter').trigger('change.select2');
}

function getUniqueTimeValues(mode) {
    const values = new Set();
    rawTransData.forEach(r => {
        const dObj = parseDateObj(r.date);
        if (!dObj) return;
        if (mode === 'date') {
            values.add(`${dObj.getFullYear()}-${String(dObj.getMonth() + 1).padStart(2, '0')}-${String(dObj.getDate()).padStart(2, '0')}`);
        } else if (mode === 'month') {
            values.add(`${dObj.getFullYear()}-${String(dObj.getMonth() + 1).padStart(2, '0')}`);
        } else if (mode === 'week') {
            const start = new Date(dObj.getFullYear(), 0, 1);
            const week = Math.ceil((((dObj - start) / 86400000) + start.getDay() + 1) / 7);
            values.add(`${dObj.getFullYear()}-W${String(week).padStart(2, '0')}`);
        }
    });
    return Array.from(values).sort((a, b) => b.localeCompare(a));
}

function updateDateInput() {
    const mode = document.getElementById('dateMode').value;
    const c = document.getElementById('dateInputContainer');
    if (mode === 'all') {
        c.style.display = 'none';
        c.innerHTML = '';
    } else {
        c.style.display = 'flex';
        const uniqueVals = getUniqueTimeValues(mode);
        if (mode === 'date') {
            c.innerHTML = `<input type="text" id="dateFilter" class="form-control os-input" style="min-width:175px;" placeholder="Chọn ngày..." readonly>`;
            delete _flatpickrInstances["#dateFilter"];
            ensureFlatpickr("#dateFilter", { mode: "multiple", dateFormat: "Y-m-d", locale: "vn", onChange: () => filterData() });
        } else {
            const optionsHtml = uniqueVals.map(v => `<li><div class="form-check px-3 py-2 border-bottom"><input class="form-check-input filter-checkbox" type="checkbox" value="${v}" id="chk-${v}" onchange="updateFilterLabel(); filterData();"><label class="form-check-label w-100 fw-bold" style="cursor:pointer;" for="chk-${v}">${v}</label></div></li>`).join('');
            c.innerHTML = `<div class="dropdown"><button class="btn os-input dropdown-toggle text-start" style="min-width:185px;" type="button" id="dropdownMenuButton" data-bs-toggle="dropdown" data-bs-auto-close="outside"><i class="fa-solid fa-list-check me-1 text-sky"></i> Chọn kỳ...</button><ul class="dropdown-menu os-thick-menu" style="min-width:210px;">${optionsHtml}</ul></div>`;
        }
    }
    filterData();
}

function updateFilterLabel() {
    const checkboxes = document.querySelectorAll('.filter-checkbox:checked');
    const btn = document.getElementById('dropdownMenuButton');
    if (!btn) return;
    if (checkboxes.length === 0) btn.innerHTML = '<i class="fa-solid fa-list-check me-1 text-sky"></i> Chọn kỳ...';
    else if (checkboxes.length === 1) btn.innerHTML = '<i class="fa-solid fa-list-check me-1 text-sky"></i> ' + checkboxes[0].value;
    else btn.innerHTML = '<i class="fa-solid fa-list-check me-1 text-sky"></i> Đã chọn ' + checkboxes.length + ' kỳ';
}

function resetFilters() {
    document.getElementById('dateMode').value = 'all';
    document.getElementById('projectFilter').value = 'ALL';
    if (window.jQuery && $.fn.select2) $('#projectFilter').trigger('change.select2');
    updateDateInput();
    refreshActiveWorkspaceContent();
}

function getSelectedDatesForFilter() {
    const mode = document.getElementById('dateMode').value;
    if (mode === 'date') {
        const fpInput = document.getElementById('dateFilter');
        return (fpInput && fpInput.value) ? fpInput.value.split(', ').filter(Boolean) : [];
    }
    if (mode === 'month' || mode === 'week') {
        return Array.from(document.querySelectorAll('.filter-checkbox:checked')).map(cb => cb.value);
    }
    return [];
}

function hasActiveDateSelection() {
    const mode = document.getElementById('dateMode').value;
    return mode !== 'all' && getSelectedDatesForFilter().length > 0;
}

function filterData() {
    const p = document.getElementById('projectFilter').value;
    const mode = document.getElementById('dateMode').value;
    const selectedDates = getSelectedDatesForFilter();

    currentData = rawTransData.filter(r => {
        if (!isMatchSteelType(r)) return false;
        if (p !== 'ALL' && r.project !== p) return false;
        if (mode !== 'all' && selectedDates.length > 0 && r.date) {
            const dObj = parseDateObj(r.date);
            if (!dObj) return false;
            let valToMatch = "";
            if (mode === 'date') valToMatch = `${dObj.getFullYear()}-${String(dObj.getMonth() + 1).padStart(2, '0')}-${String(dObj.getDate()).padStart(2, '0')}`;
            else if (mode === 'month') valToMatch = `${dObj.getFullYear()}-${String(dObj.getMonth() + 1).padStart(2, '0')}`;
            else if (mode === 'week') {
                const start = new Date(dObj.getFullYear(), 0, 1);
                const week = Math.ceil((((dObj - start) / 86400000) + start.getDay() + 1) / 7);
                valToMatch = `${dObj.getFullYear()}-W${String(week).padStart(2, '0')}`;
            }
            if (!selectedDates.includes(valToMatch)) return false;
        }
        return true;
    });

    renderDashboard();
    if (activeWorkspaceKey !== 'overview') {
        refreshActiveWorkspaceContent();
    }
}

// -------------------- EXECUTIVE TELEMETRY & LIVE BADGE COMPUTATION --------------------
function renderDashboard() {
    const pSelected = document.getElementById('projectFilter').value;
    const isTimeFiltered = hasActiveDateSelection();

    let tOut = 0, tInPhysical = 0;
    const projStats = {};
    const monthStats = {};

    // Build full project stats so Leaderboard always knows all active projects, while filtering KPIs accurately
    rawTransData.forEach(r => {
        if (!isMatchSteelType(r)) return;
        const mode = document.getElementById('dateMode').value;
        const selectedDates = getSelectedDatesForFilter();
        if (mode !== 'all' && selectedDates.length > 0 && r.date) {
            const dObj = parseDateObj(r.date);
            if (!dObj) return;
            let valToMatch = "";
            if (mode === 'date') valToMatch = `${dObj.getFullYear()}-${String(dObj.getMonth() + 1).padStart(2, '0')}-${String(dObj.getDate()).padStart(2, '0')}`;
            else if (mode === 'month') valToMatch = `${dObj.getFullYear()}-${String(dObj.getMonth() + 1).padStart(2, '0')}`;
            else if (mode === 'week') {
                const start = new Date(dObj.getFullYear(), 0, 1);
                const week = Math.ceil((((dObj - start) / 86400000) + start.getDay() + 1) / 7);
                valToMatch = `${dObj.getFullYear()}-W${String(week).padStart(2, '0')}`;
            }
            if (!selectedDates.includes(valToMatch)) return;
        }

        const logic = getTransactionLogic(r.qty, r.type);
        if (!projStats[r.project]) projStats[r.project] = { in: 0, out: 0, ton: 0, inPhysical: 0 };
        if (logic.out > 0) projStats[r.project].out += logic.out;
        if (logic.in > 0) projStats[r.project].inPhysical += logic.in;

        if (pSelected === 'ALL' || r.project === pSelected) {
            const dObj = parseDateObj(r.date);
            const mKey = dObj ? `${dObj.getFullYear()}-${String(dObj.getMonth() + 1).padStart(2, '0')}` : null;
            if (mKey && (logic.out > 0 || logic.in > 0)) {
                if (!monthStats[mKey]) monthStats[mKey] = { in: 0, out: 0 };
                monthStats[mKey].out += logic.out;
                monthStats[mKey].in += logic.in;
            }
            if (logic.out > 0) tOut += logic.out;
            if (logic.in > 0) tInPhysical += logic.in;
        }
    });

    let tTon = 0;
    rawInvData.forEach(r => {
        if (!isMatchSteelType(r)) return;
        if (pSelected === 'ALL' || r.project === pSelected) tTon += r.qty;
        if (!projStats[r.project]) projStats[r.project] = { in: 0, out: 0, ton: 0, inPhysical: 0 };
        projStats[r.project].ton += r.qty;
    });

    let activeProjectCount = 0;
    Object.keys(projStats).forEach(proj => {
        projStats[proj].in = isTimeFiltered ? projStats[proj].inPhysical : (projStats[proj].ton + projStats[proj].out);
        if (proj && (projStats[proj].in > 0 || projStats[proj].out > 0 || projStats[proj].ton > 0)) {
            activeProjectCount++;
        }
    });

    const finalTotalIn = isTimeFiltered ? tInPhysical : (tTon + tOut);
    const outPct = finalTotalIn > 0 ? Math.min(100, (tOut / finalTotalIn) * 100) : 0;
    const balPct = finalTotalIn > 0 ? Math.min(100, (tTon / finalTotalIn) * 100) : 0;

    document.getElementById('titleTotalIn').innerText = isTimeFiltered ? "TỔNG THÉP NHẬP (TRONG KỲ)" : "TỔNG THÉP NHẬP (TỒN + XUẤT)";

    currentTotals = { in: finalTotalIn, out: tOut, ton: tTon };
    document.getElementById('txtTotalIn').innerText = fmt(finalTotalIn);
    document.getElementById('txtTotalOut').innerText = fmt(tOut);
    document.getElementById('txtBalance').innerText = fmt(tTon);

    const setElText = (id, txt) => { const el = document.getElementById(id); if (el) el.textContent = txt; };
    setElText('subTonIn', `≈ ${fmt(roundQty(finalTotalIn / 1000, 1))} Tấn`);
    setElText('subTonOut', `≈ ${fmt(roundQty(tOut / 1000, 1))} Tấn`);
    setElText('subTonBal', `≈ ${fmt(roundQty(tTon / 1000, 1))} Tấn`);
    setElText('badgeOutRate', `${outPct.toFixed(1)}% Giải ngân`);
    setElText('badgeBalRate', `${balPct.toFixed(1)}% Lưu kho`);

    const barOut = document.getElementById('barOutPct');
    if (barOut) barOut.style.width = `${outPct.toFixed(1)}%`;
    const barBal = document.getElementById('barBalPct');
    if (barBal) barBal.style.width = `${balPct.toFixed(1)}%`;

    // Operational Pulse & Live Navigation Badges
    const ticketStatus = {};
    rawProgressData.forEach(r => {
        if (!isMatchSteelType(r)) return;
        if (pSelected !== 'ALL' && r.project !== pSelected) return;
        const key = (r.colL || "") + "|" + (r.colM || "");
        if (key === "|") return;
        if (!ticketStatus[key]) ticketStatus[key] = { hasOver: false, hasMissing: false };
        const m = getProgressItemMetrics(r);
        if (m.isOver) ticketStatus[key].hasOver = true;
        if (m.isMissing) ticketStatus[key].hasMissing = true;
    });

    const overGroupsCount = Object.values(ticketStatus).filter(st => st.hasOver && !st.hasMissing).length;
    const openTicketsCount = Object.values(ticketStatus).filter(st => st.hasMissing).length;

    // 3D occupied bays count (46 main plate bays: B-1..10, B2-1..10, A1-1..13, A2-1..13)
    const occupiedBays = new Set();
    (rawActualInvData || []).forEach(it => {
        const loc = String(it.location || '').trim().toUpperCase();
        if (/^(A1|A2)-(?:[1-9]|1[0-3])$/.test(loc) || /^(B|B2)-(?:[1-9]|10)$/.test(loc)) {
            if ((parseFloat(it.qty) || 0) > 0) occupiedBays.add(loc);
        }
    });

    // Pending incoming POs
    const incPoMap = {};
    (rawIncomingData || []).forEach(r => {
        if (!isMatchSteelType(r)) return;
        if (pSelected !== 'ALL' && r.project !== pSelected) return;
        const po = r.po || 'CHƯA CÓ PO';
        if (!incPoMap[po]) incPoMap[po] = { req: 0, rcv: 0 };
        incPoMap[po].req += (r.qty || 0);
        incPoMap[po].rcv += (r.rcvQty || 0);
    });
    const pendingIncCount = Object.values(incPoMap).filter(g => g.req > 0 && g.rcv < g.req).length;

    // Pending transfer projects
    const transProjMap = {};
    (rawTransferData || []).forEach(r => {
        if (!isMatchSteelType(r)) return;
        if (pSelected !== 'ALL' && r.project !== pSelected) return;
        const pk = r.project || 'CHƯA RÕ DỰ ÁN';
        if (!transProjMap[pk]) transProjMap[pk] = { req: 0, rcv: 0 };
        transProjMap[pk].req += (r.qty || 0);
        transProjMap[pk].rcv += (r.rcvQty || 0);
    });
    const pendingTransCount = Object.values(transProjMap).filter(g => g.req > 0 && g.rcv < g.req).length;

    setElText('kpiActiveProjects', pSelected === 'ALL' ? String(activeProjectCount) : '1');
    setElText('kpi3dOccupied', `${occupiedBays.size}/46`);
    setElText('kpiOpenTickets', String(openTicketsCount));

    const updateNavChip = (id, count) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.textContent = count;
        el.style.display = count > 0 ? 'inline-block' : 'none';
    };
    updateNavChip('navBadgeProgress', openTicketsCount);
    updateNavChip('navBadgeIncoming', pendingIncCount);
    updateNavChip('navBadgeTransfer', pendingTransCount);

    ['txtTotalOver', 'txtTotalOverMenu'].forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            el.innerText = overGroupsCount;
            el.classList.toggle('d-none', overGroupsCount === 0);
        }
    });

    updateTableView();
    renderCharts(projStats, monthStats, finalTotalIn, tOut, tTon);
}

// -------------------- MULTI-WORKSPACE SPA ROUTER --------------------
function switchWorkspace(viewKey) {
    const targetDomId = WORKSPACE_MAP[viewKey] || 'overviewWorkspace';
    activeWorkspaceKey = WORKSPACE_MAP[viewKey] ? viewKey : 'overview';

    if (activeWorkspaceKey !== 'warehouse3d' && window.Warehouse3D) {
        Warehouse3D.pause();
    }

    Object.values(WORKSPACE_MAP).forEach(domId => {
        const el = document.getElementById(domId);
        if (!el) return;
        const isTarget = domId === targetDomId;
        el.style.display = isTarget ? 'block' : 'none';
        el.classList.toggle('is-active', isTarget);
    });

    // Update Desktop Dock Tabs
    document.querySelectorAll('.os-nav-dock .os-nav-tab[data-view]').forEach(tab => {
        tab.classList.toggle('active', tab.getAttribute('data-view') === activeWorkspaceKey);
    });
    const adminBtn = document.getElementById('osAdminDropdownBtn');
    if (adminBtn) {
        adminBtn.classList.toggle('active', activeWorkspaceKey === 'diary' || activeWorkspaceKey === 'over');
    }

    // Update Mobile Bottom Nav
    const mobileKey = ['overview', 'warehouse3d', 'progress'].includes(activeWorkspaceKey) ? activeWorkspaceKey : 'more';
    setMobileNavActive(mobileKey);

    // Trigger Workspace Renderers
    if (activeWorkspaceKey === 'overview') {
        requestAnimationFrame(() => {
            if (typeof rerenderChartsForTheme === 'function') {
                rerenderChartsForTheme();
            }
        });
    } else if (activeWorkspaceKey === 'warehouse3d') {
        if (window.Warehouse3D) Warehouse3D.open();
    } else if (activeWorkspaceKey === 'progress') {
        currentProgressMode = 'NORMAL';
        showProgressGrid();
    } else if (activeWorkspaceKey === 'incoming') {
        showIncomingGrid();
    } else if (activeWorkspaceKey === 'transfer') {
        showTransferGrid();
    } else if (activeWorkspaceKey === 'z93') {
        showZ93Grid();
    } else if (activeWorkspaceKey === 'diary') {
        updateTableView();
    } else if (activeWorkspaceKey === 'over') {
        renderOverAllocatedTable();
    }

    try {
        if (document.activeElement && document.activeElement.blur) {
            document.activeElement.blur();
        }
    } catch (e) {}
    window.scrollTo({ top: 0, behavior: 'auto' });
}

function setMobileNavActive(key) {
    document.querySelectorAll('#mobileBottomNav .mobile-nav-btn').forEach(btn => {
        btn.classList.toggle('active', btn.getAttribute('data-mnav') === key);
    });
}

// Mobile More Sheet
function toggleMobileMoreSheet() {
    const sheet = document.getElementById('mobileMoreSheet');
    const backdrop = document.getElementById('mobileSheetBackdrop');
    if (!sheet || !backdrop) return;
    const willOpen = !sheet.classList.contains('is-open');
    sheet.classList.toggle('is-open', willOpen);
    backdrop.classList.toggle('is-open', willOpen);
}

function closeMobileMoreSheet() {
    document.getElementById('mobileMoreSheet')?.classList.remove('is-open');
    document.getElementById('mobileSheetBackdrop')?.classList.remove('is-open');
}

// Backward-compatible navigation helpers used across panels / buttons
function showChartsView() { switchWorkspace('overview'); }
function resetViews() { switchWorkspace('overview'); }
function closeProgressArea() { switchWorkspace('overview'); }
function closeOverAllocatedView() { switchWorkspace('overview'); }
function toggleProgressArea() { switchWorkspace(activeWorkspaceKey === 'progress' ? 'overview' : 'progress'); }
function openOverAllocatedView() { switchWorkspace('over'); }
function toggleZ93Area() { switchWorkspace(activeWorkspaceKey === 'z93' ? 'overview' : 'z93'); }
function toggleIncomingArea() { switchWorkspace(activeWorkspaceKey === 'incoming' ? 'overview' : 'incoming'); }
function toggleTransferArea() { switchWorkspace(activeWorkspaceKey === 'transfer' ? 'overview' : 'transfer'); }
function toggleWarehouse3DArea() { switchWorkspace(activeWorkspaceKey === 'warehouse3d' ? 'overview' : 'warehouse3d'); }
function toggleSidebar() { toggleMobileMoreSheet(); }
function closeSidebarMobile() { closeMobileMoreSheet(); }
function toggleAreaFromSidebar(panelId) {
    const reverseMap = {
        progressArea: 'progress',
        z93Area: 'z93',
        incomingArea: 'incoming',
        transferArea: 'transfer',
        warehouse3dArea: 'warehouse3d',
        tableSection: 'diary',
        overAllocatedArea: 'over'
    };
    switchWorkspace(reverseMap[panelId] || 'overview');
}

// -------------------- PASSWORD SECURITY --------------------
function openPasswordModal(actionType = 'progress') {
    pendingSaveAction = actionType;
    if (isUserAuthenticated) {
        executePendingAction();
        return;
    }
    document.getElementById('savePasswordInput').value = '';
    document.getElementById('passwordError').style.display = 'none';
    bootstrap.Modal.getOrCreateInstance(document.getElementById('passwordModal')).show();
    setTimeout(() => document.getElementById('savePasswordInput').focus(), 350);
}

function verifyPasswordAndSave() {
    const inputEl = document.getElementById('savePasswordInput');
    const errorMsg = document.getElementById('passwordError');
    if (inputEl.value === window.APP_CONFIG.CORRECT_PASSWORD) {
        errorMsg.style.display = 'none';
        isUserAuthenticated = true;
        inputEl.value = '';
        bootstrap.Modal.getOrCreateInstance(document.getElementById('passwordModal')).hide();
        executePendingAction();
    } else {
        errorMsg.style.display = 'block';
        inputEl.focus();
    }
}

function executePendingAction() {
    if (pendingSaveAction === 'progress') saveProgress();
    else if (pendingSaveAction === 'incoming') saveIncoming();
    else if (pendingSaveAction === 'transfer') saveTransfer();
    else if (pendingSaveAction === 'unlock_over') unlockOverAllocated();
    else if (pendingSaveAction === 'unlock_diary') unlockDiary();
}

function unlockDiary() {
    const ico = document.getElementById('icoUnlockDiary');
    const lbl = document.getElementById('lblUnlockDiary');
    if (ico) ico.className = 'fa-solid fa-lock-open text-emerald';
    if (lbl) lbl.textContent = 'Nhật Ký Nhập Xuất (Đã Mở)';
    switchWorkspace('diary');
}

function unlockOverAllocated() {
    const ico = document.getElementById('icoUnlockOver');
    const lbl = document.getElementById('lblUnlockOver');
    if (ico) ico.className = 'fa-solid fa-lock-open text-emerald';
    if (lbl) lbl.textContent = 'Xử Lý Lệnh Cấp Dư (Đã Mở)';
    switchWorkspace('over');
}

// -------------------- GOOGLE SHEETS API CONFIG MODAL --------------------
async function openApiConfigModal() {
    document.getElementById('apiUrlInput').value = getApiUrl();
    const cached = await SteelCache.get();
    const infoEl = document.getElementById('cacheInfoText');
    if (infoEl) {
        infoEl.textContent = cached
            ? `Đang có cache (${(cached.data.transactions || []).length} giao dịch) lưu lúc ${new Date(cached.savedAt).toLocaleString('vi-VN')}`
            : 'Chưa có dữ liệu trong IndexedDB Cache.';
    }
    bootstrap.Modal.getOrCreateInstance(document.getElementById('apiConfigModal')).show();
}

async function saveApiConfig() {
    const url = document.getElementById('apiUrlInput').value.trim();
    if (url) {
        if (url.includes('docs.google.com/spreadsheets')) {
            showAppToast("Bạn đang dán nhầm link Google Sheet! Hãy dán link Apps Script Web App (https://script.google.com/macros/s/.../exec).", "warning");
            return;
        }
        if (!/^https?:\/\//i.test(url)) {
            showAppToast("Đường dẫn API không hợp lệ (phải bắt đầu bằng https://).", "warning");
            return;
        }
    }
    setApiUrl(url);
    bootstrap.Modal.getInstance(document.getElementById('apiConfigModal')).hide();
    await refreshData(true);
}

async function clearLocalCacheAction() {
    await SteelCache.clear();
    const infoEl = document.getElementById('cacheInfoText');
    if (infoEl) infoEl.textContent = 'Đã xóa bộ nhớ đệm IndexedDB.';
    showAppToast("Đã xóa Cache cục bộ thành công!", "info");
}
