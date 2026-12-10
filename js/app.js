// ============================================================
// BỘ ĐIỀU KHIỂN CHÍNH (STATE, FILTERS, BOOTSTRAP & API MODAL)
// ============================================================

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

const SIDE_PANEL_IDS = ['progressArea', 'overAllocatedArea', 'z93Area', 'incomingArea', 'transferArea', 'tableSection', 'warehouse3dArea'];

window.addEventListener('DOMContentLoaded', () => {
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

    // Gắn debounce cho tất cả ô tìm kiếm để gõ mượt 60fps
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

function applyDataset(data) {
    rawTransData = data.transactions || [];
    rawInvData = data.inventory || [];
    rawProgressData = data.progress || [];
    rawImportPlanData = data.importPlan || [];
    rawZ93Data = data.z93 || [];
    rawIncomingData = data.incoming || [];
    rawTransferData = data.transfer || [];
    rawActualInvData = data.actualInv || [];
    masterItemsData = data.masterItems || [];

    normalizeAllProjects();
    populateProjectFilter();
    filterData();

    // Cập nhật panel đang mở nếu có
    if (document.getElementById('progressArea').style.display !== 'none') showProgressGrid();
    if (document.getElementById('z93Area').style.display !== 'none') showZ93Grid();
    if (document.getElementById('incomingArea').style.display !== 'none') showIncomingGrid();
    if (document.getElementById('transferArea').style.display !== 'none') showTransferGrid();
    if (document.getElementById('overAllocatedArea').style.display !== 'none') renderOverAllocatedTable();
    if (document.getElementById('warehouse3dArea').style.display !== 'none' && window.Warehouse3D) Warehouse3D.refresh();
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

// Khởi động siêu tốc: hiện ngay Cache/Snapshot trong <100ms, đồng bộ ngầm với Google Sheet nếu có API URL
async function bootstrapData() {
    setTopLoading(true);
    const apiUrl = getApiUrl();

    // 1. Hiện dữ liệu ngay lập tức từ IndexedDB Cache hoặc Snapshot
    const cached = await SteelCache.get();
    if (cached && cached.data) {
        applyDataset(cached.data);
        const timeStr = new Date(cached.savedAt).toLocaleTimeString('vi-VN');
        updateConnectionBadge(apiUrl ? 'syncing' : 'snapshot', apiUrl ? 'Đang đồng bộ Live...' : 'Dữ liệu Cache / Snapshot', `Lưu lúc ${timeStr}`);
    } else {
        const snap = await SteelAPI.loadSnapshot();
        if (snap) {
            applyDataset(snap);
            const genAt = snap.generatedAt || 'Google Sheet';
            updateConnectionBadge(apiUrl ? 'syncing' : 'snapshot', apiUrl ? 'Đang đồng bộ Live...' : 'Dữ liệu Snapshot thật', `Trích xuất: ${genAt}`);
        }
    }

    // 2. Nếu có cấu hình Live API URL -> đồng bộ dữ liệu mới nhất từ Google Sheet ở chế độ nền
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
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin me-2"></i>Đang tải...';
    }

    try {
        if (apiUrl) {
            updateConnectionBadge('syncing', 'Đang đồng bộ Sheet...', 'Vui lòng chờ vài giây');
            const liveData = await SteelAPI.fetchLive(forceRefresh);
            if (liveData) {
                applyDataset(liveData);
                await SteelCache.set(liveData);
                const nowStr = new Date().toLocaleTimeString('vi-VN');
                updateConnectionBadge('live', 'Google Sheet Live', `Đồng bộ lúc ${nowStr}`);
                if (forceRefresh) showAppToast("Đã cập nhật dữ liệu mới nhất từ Google Sheet!", "success");
            }
        } else {
            const snap = await SteelAPI.loadSnapshot();
            if (snap) {
                applyDataset(snap);
                updateConnectionBadge('snapshot', 'Dữ liệu Snapshot thật', 'Bấm để kết nối Sheet Live');
                if (forceRefresh) showAppToast("Đang dùng dữ liệu Snapshot. Bấm nút góc dưới Sidebar để kết nối Google Sheet Live!", "info");
            }
        }
    } catch (err) {
        updateConnectionBadge('error', 'Lỗi kết nối API', err.message.slice(0, 35));
        showAppToast("Không thể đồng bộ Google Sheet: " + err.message, "danger");
    } finally {
        setTopLoading(false);
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = '<i class="fa-solid fa-rotate me-2"></i>Làm mới';
        }
    }
}

// -------------------- LỌC VẬT TƯ / THỜI GIAN / DỰ ÁN --------------------
function changeSteelType(type) {
    globalSteelType = type;
    const typeName = globalSteelType === 'TAM' ? "THÉP TẤM" : (globalSteelType === 'HINH' ? "THÉP HÌNH" : "TỔNG QUAN");
    const mainTitle = document.querySelector('.main-header h2');
    if (mainTitle) {
        mainTitle.innerHTML = globalSteelType === 'ALL'
            ? `<i class="fa-solid fa-layer-group me-2"></i> BÁO CÁO NHẬP XUẤT & TỒN KHO THÉP (TỔNG QUAN)`
            : `<i class="fa-solid fa-layer-group me-2"></i> BÁO CÁO NHẬP XUẤT & TỒN KHO (${typeName})`;
    }

    filterData();
    if (document.getElementById('progressArea').style.display !== 'none') showProgressGrid();
    if (document.getElementById('z93Area').style.display !== 'none') showZ93Grid();
    if (document.getElementById('incomingArea').style.display !== 'none') showIncomingGrid();
    if (document.getElementById('transferArea').style.display !== 'none') showTransferGrid();
    if (document.getElementById('overAllocatedArea').style.display !== 'none') renderOverAllocatedTable();
    if (document.getElementById('warehouse3dArea').style.display !== 'none' && window.Warehouse3D) Warehouse3D.refresh();
}

function populateProjectFilter() {
    const projs = new Set();
    masterItemsData.forEach(r => { if (r.project) projs.add(r.project); });
    const pSelect = document.getElementById('projectFilter');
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
        c.style.display = 'block';
        const uniqueVals = getUniqueTimeValues(mode);
        if (mode === 'date') {
            c.innerHTML = `<input type="text" id="dateFilter" class="form-control bg-white fw-bold text-primary shadow-sm" placeholder="Chọn ngày..." readonly><div class="mt-1 text-muted" style="font-size: 0.7rem;"><i class="fa-solid fa-calendar-check me-1"></i> Bấm để mở Lịch</div>`;
            delete _flatpickrInstances["#dateFilter"];
            ensureFlatpickr("#dateFilter", { mode: "multiple", dateFormat: "Y-m-d", locale: "vn", onChange: () => filterData() });
        } else {
            const optionsHtml = uniqueVals.map(v => `<li><div class="form-check custom-check px-4 py-2 border-bottom"><input class="form-check-input filter-checkbox shadow-sm" type="checkbox" value="${v}" id="chk-${v}" onchange="updateFilterLabel(); filterData();"><label class="form-check-label w-100 text-dark fw-bold" style="cursor:pointer;" for="chk-${v}">${v}</label></div></li>`).join('');
            c.innerHTML = `<div class="dropdown"><button class="btn btn-light dropdown-toggle w-100 text-start fw-bold bg-white shadow-sm" type="button" id="dropdownMenuButton" data-bs-toggle="dropdown" data-bs-auto-close="outside"><i class="fa-solid fa-list-check me-1"></i> Chọn danh sách...</button><ul class="dropdown-menu w-100 shadow" style="max-height: 250px; overflow-y: auto; padding: 0;">${optionsHtml}</ul></div><div class="mt-1 text-muted" style="font-size: 0.7rem;"><i class="fa-solid fa-check-double me-1"></i> Mở ra & Tích chọn</div>`;
        }
    }
    filterData();
}

function updateFilterLabel() {
    const checkboxes = document.querySelectorAll('.filter-checkbox:checked');
    const btn = document.getElementById('dropdownMenuButton');
    if (!btn) return;
    if (checkboxes.length === 0) btn.innerHTML = '<i class="fa-solid fa-list-check me-1"></i> Chọn danh sách...';
    else if (checkboxes.length === 1) btn.innerHTML = '<i class="fa-solid fa-list-check me-1"></i> Đã chọn: ' + checkboxes[0].value;
    else btn.innerHTML = '<i class="fa-solid fa-list-check me-1"></i> Đã chọn ' + checkboxes.length + ' mục';
}

function resetFilters() {
    document.getElementById('dateMode').value = 'all';
    document.getElementById('projectFilter').value = 'ALL';
    if (window.jQuery && $.fn.select2) $('#projectFilter').trigger('change.select2');
    updateDateInput();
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
}

function renderDashboard() {
    const pSelected = document.getElementById('projectFilter').value;
    const isTimeFiltered = hasActiveDateSelection();

    let tOut = 0, tInPhysical = 0;
    const projStats = {};
    const monthStats = {};

    currentData.forEach(r => {
        const logic = getTransactionLogic(r.qty, r.type);
        if (!projStats[r.project]) projStats[r.project] = { in: 0, out: 0, ton: 0, inPhysical: 0 };
        const dObj = parseDateObj(r.date);
        const mKey = dObj ? `${dObj.getFullYear()}-${String(dObj.getMonth() + 1).padStart(2, '0')}` : null;
        if (mKey && (logic.out > 0 || logic.in > 0)) {
            if (!monthStats[mKey]) monthStats[mKey] = { in: 0, out: 0 };
            monthStats[mKey].out += logic.out;
            monthStats[mKey].in += logic.in;
        }
        if (logic.out > 0) { tOut += logic.out; projStats[r.project].out += logic.out; }
        if (logic.in > 0) { tInPhysical += logic.in; projStats[r.project].inPhysical += logic.in; }
    });

    let tTon = 0;
    rawInvData.forEach(r => {
        if (!isMatchSteelType(r)) return;
        if (pSelected === 'ALL' || r.project === pSelected) tTon += r.qty;
        if (!projStats[r.project]) projStats[r.project] = { in: 0, out: 0, ton: 0, inPhysical: 0 };
        projStats[r.project].ton += r.qty;
    });

    Object.keys(projStats).forEach(proj => {
        projStats[proj].in = isTimeFiltered ? projStats[proj].inPhysical : (projStats[proj].ton + projStats[proj].out);
    });

    const finalTotalIn = isTimeFiltered ? tInPhysical : (tTon + tOut);
    document.getElementById('titleTotalIn').innerText = isTimeFiltered ? "TỔNG THÉP NHẬP (TRONG KỲ)" : "TỔNG THÉP NHẬP (TỒN + XUẤT)";

    currentTotals = { in: finalTotalIn, out: tOut, ton: tTon };
    document.getElementById('txtTotalIn').innerText = fmt(finalTotalIn);
    document.getElementById('txtTotalOut').innerText = fmt(tOut);
    document.getElementById('txtBalance').innerText = fmt(tTon);

    updateTableView();
    renderCharts(projStats, monthStats, finalTotalIn, tOut, tTon);

    const ticketStatus = {};
    rawProgressData.forEach(r => {
        if (!isMatchSteelType(r)) return;
        if (pSelected !== 'ALL' && r.project !== pSelected) return;
        const key = (r.colL || "") + "|" + (r.colM || "");
        if (!ticketStatus[key]) ticketStatus[key] = { hasOver: false, hasMissing: false };
        const m = getProgressItemMetrics(r);
        if (m.isOver) ticketStatus[key].hasOver = true;
        if (m.isMissing) ticketStatus[key].hasMissing = true;
    });
    const overGroupsCount = Object.values(ticketStatus).filter(st => st.hasOver && !st.hasMissing).length;
    const txtOver = document.getElementById('txtTotalOver');
    if (txtOver) {
        txtOver.innerText = overGroupsCount;
        txtOver.classList.toggle('d-none', overGroupsCount === 0);
    }
}

// -------------------- ĐIỀU HƯỚNG SIDEBAR & PANEL --------------------
function hideAllSidePanels() {
    document.getElementById('chartsArea').style.display = 'none';
    if (window.Warehouse3D) Warehouse3D.pause();
    SIDE_PANEL_IDS.forEach(id => {
        const el = document.getElementById(id);
        if (el) el.style.display = 'none';
    });
}

function setMobileNavActive(key) {
    document.querySelectorAll('#mobileBottomNav .mobile-nav-btn').forEach(btn => {
        btn.classList.toggle('active', btn.getAttribute('data-mnav') === key);
    });
}

function showChartsView() {
    if (window.Warehouse3D) Warehouse3D.pause();
    SIDE_PANEL_IDS.forEach(id => {
        const el = document.getElementById(id);
        if (el) el.style.display = 'none';
    });
    const chartArea = document.getElementById('chartsArea');
    chartArea.style.display = 'flex';
    setActiveSidebarItem(document.querySelector('.sidebar-item[data-panel="home"]'));
    setMobileNavActive('home');
    chartArea.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function showSidePanel(panelId, renderFn) {
    const panel = document.getElementById(panelId);
    if (!panel) return;
    hideAllSidePanels();
    panel.style.display = panelId === 'tableSection' ? 'block' : 'flex';
    if (renderFn) renderFn();
    panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function toggleSidePanel(panelId, renderFn) {
    const panel = document.getElementById(panelId);
    if (panel && panel.style.display !== 'none') showChartsView();
    else showSidePanel(panelId, renderFn);
}

function closeProgressArea() { showChartsView(); }
function closeOverAllocatedView() { showChartsView(); }
function toggleProgressArea() { toggleSidePanel('progressArea', showProgressGrid); }
function openOverAllocatedView() { showSidePanel('overAllocatedArea', renderOverAllocatedTable); }
function toggleZ93Area() { toggleSidePanel('z93Area', showZ93Grid); }
function toggleIncomingArea() { toggleSidePanel('incomingArea', showIncomingGrid); }
function toggleTransferArea() { toggleSidePanel('transferArea', showTransferGrid); }
function toggleWarehouse3DArea() { toggleSidePanel('warehouse3dArea', () => { if (window.Warehouse3D) Warehouse3D.open(); }); }

function toggleSidebar() {
    const wrapper = document.getElementById('wrapper');
    wrapper.classList.toggle('toggled');
    if (window.innerWidth < 992) {
        document.body.classList.toggle('sidebar-open-mobile', wrapper.classList.contains('toggled'));
    }
}
function closeSidebarMobile() {
    if (window.innerWidth < 992) {
        document.getElementById('wrapper').classList.remove('toggled');
        document.body.classList.remove('sidebar-open-mobile');
    }
}
function setActiveSidebarItem(el) {
    document.querySelectorAll('.sidebar-item').forEach(item => item.classList.remove('active'));
    if (el) el.classList.add('active');
}

function resetViews(el) {
    showChartsView();
    setActiveSidebarItem(el || document.querySelector('.sidebar-item[data-panel="home"]'));
    closeSidebarMobile();
}

function toggleAreaFromSidebar(panelId, el) {
    switch (panelId) {
        case 'progressArea': toggleProgressArea(); break;
        case 'z93Area': toggleZ93Area(); break;
        case 'incomingArea': toggleIncomingArea(); break;
        case 'transferArea': toggleTransferArea(); break;
        case 'warehouse3dArea': toggleWarehouse3DArea(); break;
    }
    setActiveSidebarItem(el);
    if (panelId === 'progressArea' || panelId === 'warehouse3dArea') setMobileNavActive(panelId);
    else setMobileNavActive('menu');
    closeSidebarMobile();
}

// -------------------- BẢO MẬT MẬT KHẨU --------------------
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
    showSidePanel('tableSection', updateTableView);
    const btn = document.getElementById('btnUnlockDiary');
    if (btn) {
        btn.innerHTML = '<i class="fa-solid fa-lock-open" style="color: #10b981;"></i> Nhật Ký (Đã Mở)';
        setActiveSidebarItem(btn);
    }
    closeSidebarMobile();
}

function unlockOverAllocated() {
    openOverAllocatedView();
    const btn = document.getElementById('btnUnlockOver');
    if (btn) {
        btn.innerHTML = '<i class="fa-solid fa-lock-open" style="color: #10b981;"></i> Lệnh Cấp Dư (Đã Mở)';
        setActiveSidebarItem(btn);
    }
    closeSidebarMobile();
}

// -------------------- MODAL CẤU HÌNH API GOOGLE SHEETS --------------------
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
