// ============================================================
// CÁC PANEL CHỨC NĂNG: TIẾN ĐỘ, CẤP DƯ, Z93, HÀNG VỀ, ĐIỀU CHUYỂN
// ============================================================

let currentAllocatingKey = null;
let currentAllocatingCode = '';
let currentAllocatingMaxQty = 0;
let currentAllocatingAlreadyIssued = 0;
let currentAllocatingRemainingQty = 0;
let pendingAllocDeductions = {}; // uniqueKey -> [{ loc, code, batch, project, delta }]

// -------------------- TIẾN ĐỘ CẤP THÉP --------------------
function showProgressGrid() {
    pendingAllocDeductions = {};
    document.getElementById('progressGridView').style.display = 'flex';
    document.getElementById('progressDetailView').style.display = 'none';
    document.getElementById('btnBackToGrid').style.display = 'none';
    document.getElementById('progressTitle').innerHTML = '<i class="fa-solid fa-folder-open me-2"></i>DANH SÁCH SỐ PHIẾU / LỆNH (CỘT L &amp; M)';

    const dateFilter = document.getElementById('filterProgressDate');
    const pdfBtn = document.getElementById('btnExportProgressPDF');
    if (dateFilter) dateFilter.style.display = 'none';
    if (pdfBtn) pdfBtn.style.display = 'none';

    const globalDateFilter = document.getElementById('filterGlobalProgressDate');
    const globalPdfBtn = document.getElementById('btnExportGlobalProgressPDF');
    if (globalDateFilter) {
        globalDateFilter.style.display = 'block';
        ensureFlatpickr("#filterGlobalProgressDate", { dateFormat: "d/m/Y", allowInput: true, locale: "vn" });
    }
    if (globalPdfBtn) globalPdfBtn.style.display = 'inline-block';

    const searchBox = document.getElementById('searchProgress');
    if (searchBox) searchBox.style.display = 'block';

    const statusFilterEl = document.getElementById('filterProgressStatus');
    if (statusFilterEl) statusFilterEl.style.display = currentProgressMode === 'OVER' ? 'none' : 'flex';

    const gridView = document.getElementById('progressGridView');
    const pSelected = document.getElementById('projectFilter').value;
    const searchInput = searchBox ? searchBox.value.toLowerCase().trim() : "";

    const filteredData = rawProgressData.filter(r => isMatchSteelType(r) && (pSelected === 'ALL' || r.project === pSelected));
    const groups = {};

    filteredData.forEach(r => {
        const docKey = (r.colL || "") + "|" + (r.colM || "");
        if (docKey === "|") return;
        if (!groups[docKey]) {
            groups[docKey] = {
                date: r.date || "-", colL: r.colL || "(Trống)", colM: r.colM || "(Trống)", project: r.project,
                count: 0, totalQty: 0, totalProgQty: 0, lastUpdated: r.lastUpdated || "",
                hasOver: false, hasMissing: false
            };
        }
        groups[docKey].count++;
        groups[docKey].totalQty += (r.qty || 0);
        groups[docKey].totalProgQty += (r.progQty || 0);

        const m = getProgressItemMetrics(r);
        if (m.isOver) groups[docKey].hasOver = true;
        if (m.isMissing) groups[docKey].hasMissing = true;
        if (r.lastUpdated) groups[docKey].lastUpdated = r.lastUpdated;
    });

    let groupKeys = Object.keys(groups).filter(k => {
        const g = groups[k];
        const isMovedToOverTab = g.hasOver && !g.hasMissing;

        if (currentProgressMode === 'OVER') {
            if (!isMovedToOverTab) return false;
        } else {
            if (isMovedToOverTab) return false;
            const chkCompleted = document.getElementById('chkCompleted')?.checked || false;
            const chkAll = document.getElementById('chkAll')?.checked || false;
            const filterMode = chkAll ? "ALL" : (chkCompleted ? "COMPLETED" : "UNFINISHED");
            const isCompleted = !g.hasMissing;
            if (filterMode === 'UNFINISHED' && isCompleted) return false;
            if (filterMode === 'COMPLETED' && !isCompleted) return false;
        }

        if (searchInput) {
            return g.date.toLowerCase().includes(searchInput) ||
                g.colL.toLowerCase().includes(searchInput) ||
                g.colM.toLowerCase().includes(searchInput) ||
                (g.project && g.project.toLowerCase().includes(searchInput));
        }
        return true;
    });

    if (groupKeys.length === 0) {
        gridView.innerHTML = '<div class="col-12 text-center py-5"><h5 class="text-secondary"><i class="fa-solid fa-box-open me-2"></i>Không có phiếu/lệnh nào cho bộ lọc này.</h5></div>';
        return;
    }

    groupKeys.sort((a, b) => {
        const gA = groups[a], gB = groups[b];
        const isOverA = (gA.totalProgQty > gA.totalQty && gA.totalQty > 0) ? 1 : 0;
        const isOverB = (gB.totalProgQty > gB.totalQty && gB.totalQty > 0) ? 1 : 0;
        return isOverB - isOverA;
    });

    const htmlParts = groupKeys.map(k => {
        const g = groups[k];
        const safeKey = escapeJsStr(k);
        const isOverAllocated = g.hasOver;
        const isExactlyCompleted = !g.hasMissing;

        const pct = g.totalQty > 0 ? Math.min(100, Math.round((g.totalProgQty / g.totalQty) * 100)) : (isExactlyCompleted ? 100 : 0);
        let stateClass = '';
        let statusPill = `<span class="os-op-status st-pending"><i class="fa-regular fa-clock me-1"></i>Đang cấp · ${pct}%</span>`;
        let barColor = 'var(--os-amber)';

        if (isOverAllocated) {
            stateClass = 'state-over';
            statusPill = `<span class="os-op-status st-over"><i class="fa-solid fa-triangle-exclamation me-1"></i>Cấp Dư</span>`;
            barColor = 'var(--os-rose)';
        } else if (isExactlyCompleted) {
            stateClass = 'state-done';
            statusPill = `<span class="os-op-status st-done"><i class="fa-solid fa-check-double me-1"></i>Hoàn thành</span>`;
            barColor = 'var(--os-emerald)';
        }

        return `
        <div class="col-sm-6 col-lg-4 col-xxl-3">
            <div class="os-op-card ${stateClass}" onclick="showProgressDetail('${safeKey}')">
                <div class="os-op-top">
                    <div>
                        <div class="os-op-code" title="Phiếu: ${escapeHtml(g.colL)}"><i class="fa-solid fa-file-lines text-sky me-1"></i>P: ${escapeHtml(g.colL)}</div>
                        <small class="os-muted"><i class="fa-regular fa-calendar me-1"></i>${escapeHtml(g.date)}</small>
                    </div>
                    ${statusPill}
                </div>

                <div class="os-op-meta">
                    <div class="text-truncate"><i class="fa-solid fa-hashtag me-1"></i>Lệnh: <strong>${escapeHtml(g.colM)}</strong></div>
                    <div class="text-truncate" title="${escapeHtml(g.project)}"><i class="fa-regular fa-building me-1"></i>Dự án: <strong class="os-op-proj">${escapeHtml(g.project || '-')}</strong></div>
                    <div class="text-truncate"><i class="fa-solid fa-clock-rotate-left me-1"></i>Cấp gần nhất: <strong class="${g.lastUpdated ? 'text-emerald' : 'text-rose'}">${escapeHtml(g.lastUpdated || 'Chưa cấp phát')}</strong></div>
                </div>

                <div class="os-op-progress-wrap">
                    <div class="os-op-progress-lbls">
                        <span>Đã cấp: ${fmt(g.totalProgQty)}</span>
                        <span>YC: ${fmt(g.totalQty)}</span>
                    </div>
                    <div class="os-op-progress-bar">
                        <div class="os-op-progress-fill" style="width:${pct}%; background:${barColor};"></div>
                    </div>
                </div>

                <div class="os-op-foot">
                    <span class="os-op-sku-pill">${g.count} Mã VT</span>
                    <span class="fw-bold text-sky small">Chi tiết <i class="fa-solid fa-arrow-right ms-1"></i></span>
                </div>
            </div>
        </div>`;
    });

    gridView.innerHTML = htmlParts.join('');
}

function showProgressDetail(groupKey) {
    pendingAllocDeductions = {};
    document.getElementById('progressGridView').style.display = 'none';
    document.getElementById('progressDetailView').style.display = 'block';
    document.getElementById('btnBackToGrid').style.display = 'inline-block';

    const dateFilter = document.getElementById('filterProgressDate');
    const pdfBtn = document.getElementById('btnExportProgressPDF');
    if (dateFilter) {
        dateFilter.style.display = 'block';
        dateFilter.value = '';
        ensureFlatpickr("#filterProgressDate", { dateFormat: "d/m/Y", allowInput: true, locale: "vn" });
    }
    if (pdfBtn) pdfBtn.style.display = 'inline-block';

    const globalDateFilter = document.getElementById('filterGlobalProgressDate');
    const globalPdfBtn = document.getElementById('btnExportGlobalProgressPDF');
    if (globalDateFilter) globalDateFilter.style.display = 'none';
    if (globalPdfBtn) globalPdfBtn.style.display = 'none';

    const searchBox = document.getElementById('searchProgress');
    if (searchBox) searchBox.style.display = 'none';
    const statusFilterEl = document.getElementById('filterProgressStatus');
    if (statusFilterEl) statusFilterEl.style.display = 'none';

    const pSelected = document.getElementById('projectFilter').value;
    const detailItems = rawProgressData.filter(r =>
        isMatchSteelType(r) &&
        (pSelected === 'ALL' || r.project === pSelected) &&
        ((r.colL || "") + "|" + (r.colM || "")) === groupKey
    );

    const firstItem = detailItems[0] || {};
    document.getElementById('progressTitle').innerHTML = `<i class="fa-solid fa-list-check me-2"></i>PHIẾU: <span class="text-dark">${escapeHtml(firstItem.colL || '-')}</span> | LỆNH: <span class="text-dark">${escapeHtml(firstItem.colM || '-')}</span> <span class="badge bg-white text-dark ms-2 border shadow-sm"><i class="fa-regular fa-calendar me-1"></i> ${escapeHtml(firstItem.date || '-')}</span>`;

    const theadTr = document.querySelector('#progressDetailView thead tr');
    const extraTh = document.getElementById('th-deduction');
    if (currentProgressMode === 'OVER') {
        if (!extraTh) theadTr.insertAdjacentHTML('beforeend', '<th id="th-deduction" class="text-center bg-danger text-white border-start border-light" style="width: 180px;">Xử Lý Khấu Trừ</th>');
    } else if (extraTh) {
        extraTh.remove();
    }

    const htmlParts = detailItems.map(item => {
        const manualPcs = (item.manualQty !== null && item.manualQty !== undefined && item.manualQty > 0) ? parseFloat(item.manualQty) : null;
        const colO_text = (item.colO || '').replace(/\[SL:\s*(\d+(?:\.\d+)?)]/g, '').trim();
        const isAltUnitKG = (item.altUnit || '').toUpperCase().trim() === 'KG';
        const hasConversion = (item.hsqd > 0) && !isAltUnitKG;
        const baseKg = hasConversion ? (item.qty * item.hsqd) : (item.qtyKG > 0 ? item.qtyKG : item.qty);
        const basePcs = hasConversion ? item.qty : 0;
        const reqPcs = manualPcs !== null ? manualPcs : basePcs;
        const maxInputQty = reqPcs > 0 ? reqPcs : baseKg;
        const inputUnit = reqPcs > 0 ? (isAltUnitKG ? 'Tấm' : (item.altUnit || 'Tấm')) : 'KG';

        let reqDisplay = `${fmt(baseKg)} <br>`;
        reqDisplay += reqPcs > 0
            ? `<span class="text-danger fw-bold" id="lbl-req-pcs-${item.uniqueKey}">(${fmt(reqPcs)} ${escapeHtml(inputUnit)})</span>`
            : `<span class="text-muted small" id="lbl-req-pcs-${item.uniqueKey}">(Chưa có SL)</span>`;

        const syncHtml = !hasConversion
            ? `<div class="input-group input-group-sm shadow-sm" style="width: 105px; margin: 0 auto;">
                    <input type="number" id="sync-val-${item.uniqueKey}" class="form-control text-center px-1 border-primary text-primary" value="${manualPcs || ''}" placeholder="Nhập SL..." style="font-weight: bold;">
                    <button class="btn btn-primary px-2" onclick="applyManualSync('${escapeJsStr(item.uniqueKey)}', 'Tấm')" title="Đồng bộ quy đổi"><i class="fa-solid fa-rotate"></i></button>
               </div>`
            : `<span class="text-success small fw-bold"><i class="fa-solid fa-check"></i> Có sẵn</span>`;

        const isDone = (item.progQty >= maxInputQty && maxInputQty > 0);
        let badgeStatus = isDone ? '<span class="badge bg-success">Hoàn thành</span>' : '<span class="badge bg-warning text-dark">Chưa xong</span>';
        let inputColor = isDone ? '#198754' : '#0dcaf0';
        let textClass = isDone ? 'text-success' : 'text-info';

        if (item.progQty > maxInputQty && maxInputQty > 0) {
            badgeStatus = '<span class="badge bg-danger shadow-sm"><i class="fa-solid fa-triangle-exclamation me-1"></i>Cấp Dư</span>';
            inputColor = '#dc3545';
            textClass = 'text-danger';
        }

        const lastUpdatedUI = item.lastUpdated
            ? `<span class="badge bg-light text-success border border-success shadow-sm" style="font-size: 0.75rem;"><i class="fa-regular fa-clock me-1"></i>${escapeHtml(item.lastUpdated)}</span>`
            : `<span class="badge bg-light text-secondary border">-</span>`;

        let extraTd = '';
        if (currentProgressMode === 'OVER') {
            const pQty = parseFloat(item.progQty) || 0;
            if (pQty > maxInputQty && maxInputQty > 0) {
                const overQty = roundQty(pQty - maxInputQty, 3);
                const availablePhieus = getAvailablePhieuBu(item.code, item.colL, item.project, item.date);
                if (availablePhieus.length > 0) {
                    const options = availablePhieus.map(p => `<option value="${escapeHtml(p.phieu)}">${escapeHtml(p.phieu)} (${escapeHtml(p.project)})</option>`).join('');
                    extraTd = `<td class="text-center bg-danger bg-opacity-10 border-start border-danger" style="min-width: 170px;">
                        <div class="d-flex flex-column gap-1 p-1">
                            <span class="badge bg-danger shadow-sm mb-1">Dư tối đa: ${fmt(overQty)}</span>
                            <input type="number" id="input-bu-${item.uniqueKey}" class="form-control form-control-sm border-danger fw-bold text-center text-danger shadow-sm" value="${overQty}" max="${overQty}" min="0.01" step="0.01">
                            <select class="form-select form-select-sm border-danger text-danger fw-bold shadow-sm" id="select-bu-${item.uniqueKey}"><option value="">- Chọn Phiếu bù -</option>${options}</select>
                            <button class="btn btn-sm btn-danger fw-bold w-100 shadow-sm" onclick="applyDeduction('${escapeJsStr(item.uniqueKey)}', '${escapeJsStr(item.code)}', ${overQty})"><i class="fa-solid fa-right-left me-1"></i> Chuyển Bù</button>
                        </div>
                    </td>`;
                } else {
                    extraTd = `<td class="text-center bg-danger bg-opacity-10 border-start border-danger align-middle p-2" style="min-width: 170px;">
                        <span class="badge bg-danger shadow-sm mb-2 fs-6">Đang dư: ${fmt(overQty)}</span><br>
                        <span class="text-secondary small fw-bold"><i class="fa-solid fa-ban text-danger me-1"></i>Chưa có Phiếu/Lệnh phù hợp để bù.</span>
                    </td>`;
                }
            } else {
                extraTd = `<td class="text-center bg-danger bg-opacity-10 border-start border-danger align-middle"><span class="text-muted small">-</span></td>`;
            }
        }

        const stockLocCount = new Set((rawActualInvData || []).filter(s => String(s.code || '').trim().toUpperCase() === String(item.code || '').trim().toUpperCase() && (parseFloat(s.qty) || 0) > 0).map(s => String(s.location || '').trim().toUpperCase()).filter(Boolean)).size;
        const locBtnBadge = stockLocCount > 0 ? `<span class="badge bg-primary ms-1" style="font-size:0.65rem;">${stockLocCount} ô</span>` : '';
        return `<tr class="align-middle">
            <td class="text-center fw-bold text-dark">${escapeHtml(item.date)}</td>
            <td class="text-center text-nowrap">${lastUpdatedUI}</td>
            <td class="text-center"><span class="badge bg-secondary">${escapeHtml(item.code)}</span></td>
            <td class="fw-bold text-primary">${escapeHtml(item.name)}</td>
            <td><small class="bg-white border p-1 rounded fw-bold">${escapeHtml(item.spec)}</small></td>
            <td class="text-end fw-bold text-dark" style="font-size: 1.05em;">${reqDisplay}</td>
            <td class="text-center">${syncHtml}</td>
            <td class="text-center">
                <input type="number" id="prog-input-${item.uniqueKey}" class="form-control form-control-sm text-center fw-bold ${textClass} input-prog shadow-sm" style="width: 80px; margin: 0 auto; border-color: ${inputColor}; background-color: #e9ecef; cursor: not-allowed;" value="${item.progQty}" data-key="${escapeHtml(item.uniqueKey)}" data-coll="${escapeHtml(item.colL)}" data-colm="${escapeHtml(item.colM)}" data-code="${escapeHtml(item.code)}" data-spec="${escapeHtml(item.spec)}" data-name="${escapeHtml(item.name)}" data-project="${escapeHtml(item.project)}" onchange="updateRowStatus(this, ${maxInputQty}, '${escapeJsStr(item.uniqueKey)}')" readonly>
            </td>
            <td class="text-center">
                <input type="text" id="colo-${item.uniqueKey}" class="form-control form-control-sm text-center border-secondary input-colo shadow-sm" placeholder="..." value="${escapeHtml(colO_text)}">
            </td>
            <td class="text-center">
                <div class="input-group input-group-sm shadow-sm" style="min-width: 155px;">
                    <input type="text" id="loc-input-${item.uniqueKey}" class="form-control text-center border-secondary input-colp" placeholder="Vị trí..." value="${escapeHtml(item.colP || '')}">
                    <button class="btn btn-outline-primary fw-bold px-2 d-inline-flex align-items-center" type="button" onclick="openAllocationModal('${escapeJsStr(item.uniqueKey)}', '${escapeJsStr(item.code)}', ${maxInputQty}, ${item.progQty})" title="Chọn vị trí xuất từ tồn kho thực tế">
                        <i class="fa-solid fa-boxes-stacked"></i>${locBtnBadge}
                    </button>
                </div>
            </td>
            <td class="text-center">${escapeHtml(item.unit)}</td>
            <td class="text-center" id="status-row-${item.uniqueKey}">${badgeStatus}</td>
            <td><small class="text-muted">${escapeHtml(item.project)}</small></td>
            ${extraTd}
        </tr>`;
    });

    document.getElementById('progressTableBody').innerHTML = htmlParts.join('');
}

function updateRowStatus(input, maxQty, uniqueKey) {
    const val = parseFloat(input.value) || 0;
    const badgeContainer = document.getElementById(`status-row-${uniqueKey}`);
    input.classList.remove('text-info', 'text-success', 'text-danger');
    if (val > maxQty && maxQty > 0) {
        badgeContainer.innerHTML = `<span class="badge bg-danger shadow-sm"><i class="fa-solid fa-triangle-exclamation me-1"></i>Cấp Dư</span>`;
        input.classList.add('text-danger');
        input.style.borderColor = '#dc3545';
    } else if (val >= maxQty && maxQty > 0) {
        badgeContainer.innerHTML = `<span class="badge bg-success">Hoàn thành</span>`;
        input.classList.add('text-success');
        input.style.borderColor = '#198754';
    } else {
        badgeContainer.innerHTML = `<span class="badge bg-warning text-dark">Chưa xong</span>`;
        input.classList.add('text-info');
        input.style.borderColor = '#0dcaf0';
    }
}

function filterProgressDetailByDate() {
    const selectedDateStr = document.getElementById('filterProgressDate').value.trim();
    document.querySelectorAll('#progressTableBody tr').forEach(row => {
        if (!selectedDateStr) { row.style.display = ''; return; }
        const dateCell = row.cells[1].innerText || "";
        row.style.display = dateCell.includes(selectedDateStr) ? '' : 'none';
    });
}

async function saveProgress() {
    const btn = document.getElementById('btnSaveProgress');
    if (!btn || btn.disabled) return;
    const defaultHtml = '<i class="fa-solid fa-floppy-disk me-1"></i> Lưu Tiến Độ';
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin me-1"></i> Đang lưu...';
    btn.disabled = true;

    const updates = [];
    document.querySelectorAll('#progressTableBody tr').forEach(tr => {
        const progInput = tr.querySelector('.input-prog');
        const colOInput = tr.querySelector('.input-colo');
        const colPInput = tr.querySelector('.input-colp');
        if (!progInput) return;

        const uniqueKey = progInput.getAttribute('data-key');
        const pVal = parseFloat(progInput.value) || 0;
        const oVal = colOInput ? colOInput.value.trim() : "";
        const pLocVal = colPInput ? colPInput.value.trim() : "";
        const syncInput = document.getElementById(`sync-val-${uniqueKey}`);
        const mVal = syncInput ? (parseFloat(syncInput.value) || null) : null;

        const originalProg = parseFloat(progInput.defaultValue) || 0;
        const originalP = colPInput ? colPInput.defaultValue.trim() : "";
        const originalO = colOInput ? colOInput.defaultValue.trim() : "";
        const originalM = syncInput ? (parseFloat(syncInput.defaultValue) || null) : null;
        const forceSave = syncInput ? (syncInput.getAttribute('data-changed') === 'true') : false;

        if (!forceSave && pVal === originalProg && oVal === originalO && pLocVal === originalP && mVal === originalM) return;

        let historyLog = null;
        const diff = pVal - originalProg;
        if (diff !== 0) {
            const now = new Date();
            const timeStr = ("0" + now.getDate()).slice(-2) + "/" + ("0" + (now.getMonth() + 1)).slice(-2) + "/" + now.getFullYear() + " " + ("0" + now.getHours()).slice(-2) + ":" + ("0" + now.getMinutes()).slice(-2);
            historyLog = `${timeStr} ${diff > 0 ? `(+${diff})` : `(${diff})`}`;
        }

        updates.push({
            uniqueKey,
            colL: progInput.getAttribute('data-coll'),
            colM: progInput.getAttribute('data-colm'),
            code: progInput.getAttribute('data-code'),
            spec: progInput.getAttribute('data-spec'),
            name: progInput.getAttribute('data-name'),
            project: progInput.getAttribute('data-project'),
            progQty: pVal, colO: oVal, colP: pLocVal, manualQty: mVal, historyLog
        });
    });

    if (updates.length === 0) {
        btn.classList.replace('btn-success', 'btn-secondary');
        btn.innerHTML = '<i class="fa-solid fa-check-double me-1"></i> Không có thay đổi nào!';
        setTimeout(() => {
            btn.classList.replace('btn-secondary', 'btn-success');
            btn.innerHTML = defaultHtml;
            btn.disabled = false;
        }, 2000);
        return;
    }

    try {
        const res = await SteelAPI.postAction('saveProgress', { updates });
        // Cập nhật trạng thái cục bộ ngay lập tức
        const now = new Date();
        const ts = ("0" + now.getDate()).slice(-2) + "/" + ("0" + (now.getMonth() + 1)).slice(-2) + "/" + now.getFullYear() + " " + ("0" + now.getHours()).slice(-2) + ":" + ("0" + now.getMinutes()).slice(-2);
        updates.forEach(u => {
            const item = rawProgressData.find(r => r.uniqueKey === u.uniqueKey);
            if (item) {
                item.progQty = u.progQty;
                item.colO = u.colO;
                item.colP = u.colP;
                item.manualQty = u.manualQty;
                item.lastUpdated = ts;
                if (u.historyLog) item.historyLogs = [...(item.historyLogs || []), u.historyLog];
            }
            const pInp = document.getElementById(`prog-input-${u.uniqueKey}`);
            if (pInp) {
                const tr = pInp.closest('tr');
                const oInp = tr.querySelector('.input-colo');
                const locInp = tr.querySelector('.input-colp');
                const syncInp = document.getElementById(`sync-val-${u.uniqueKey}`);
                pInp.defaultValue = pInp.value;
                if (locInp) locInp.defaultValue = locInp.value;
                if (oInp) oInp.defaultValue = oInp.value;
                if (syncInp) { syncInp.defaultValue = syncInp.value; syncInp.removeAttribute('data-changed'); }
            }
        });
        await persistCurrentDataToCache();

        // Chỉ trừ Tồn Kho Thực Tế & đồng bộ Sheet SAU KHI đã lưu Tiến Độ thành công
        const deductionsToApply = [];
        updates.forEach(u => {
            if (pendingAllocDeductions[u.uniqueKey] && pendingAllocDeductions[u.uniqueKey].length > 0) {
                deductionsToApply.push(...pendingAllocDeductions[u.uniqueKey]);
                delete pendingAllocDeductions[u.uniqueKey];
            }
        });
        if (deductionsToApply.length > 0) {
            await applyActualInvDeductions(deductionsToApply);
        }

        btn.classList.replace('btn-success', 'btn-primary');
        btn.innerHTML = res.mode === 'LIVE'
            ? '<i class="fa-solid fa-check me-1"></i> Đã Lưu Google Sheet!'
            : '<i class="fa-solid fa-check me-1"></i> Đã Lưu Cục Bộ!';
        showAppToast(res.mode === 'LIVE' ? "Đã lưu tiến độ lên Google Sheet thành công!" : "Đã lưu cục bộ (chưa kết nối Google Sheet Live API).", "success");

        setTimeout(() => {
            btn.classList.replace('btn-primary', 'btn-success');
            btn.innerHTML = defaultHtml;
            btn.disabled = false;
            if (res.mode === 'LIVE') refreshData(true);
        }, 1600);
    } catch (err) {
        showAppToast("Lưu thất bại: " + err.message, "danger");
        btn.innerHTML = defaultHtml;
        btn.disabled = false;
    }
}

function applyManualSync(uniqueKey, unit) {
    const inputEl = document.getElementById(`sync-val-${uniqueKey}`);
    const pcs = parseFloat(inputEl.value);
    if (isNaN(pcs) || pcs <= 0) {
        showAppToast("Vui lòng nhập số lượng hợp lệ!", "warning");
        inputEl.focus();
        return;
    }
    inputEl.setAttribute('data-changed', 'true');
    inputEl.defaultValue = pcs;

    const reqLbl = document.getElementById(`lbl-req-pcs-${uniqueKey}`);
    if (reqLbl) {
        reqLbl.className = 'text-danger fw-bold';
        reqLbl.innerText = `(${pcs} ${unit})`;
    }
    const progInp = document.getElementById(`prog-input-${uniqueKey}`);
    if (progInp) {
        progInp.setAttribute('onchange', `updateRowStatus(this, ${pcs}, '${escapeJsStr(uniqueKey)}')`);
        updateRowStatus(progInp, pcs, uniqueKey);
    }
    openPasswordModal('progress');
}

// -------------------- MODAL PHÂN BỔ (ALLOCATION) --------------------
function normAllocLocKey(str) {
    const s = String(str || '').trim().toUpperCase().replace(/\s+/g, ' ');
    return s.replace(/^B-(\d+)$/, 'B1-$1');
}

function getGroupedActualStockForCode(code) {
    const targetCode = String(code || '').trim().toUpperCase();
    const map = new Map();
    (rawActualInvData || []).forEach(s => {
        if (String(s.code || '').trim().toUpperCase() !== targetCode) return;
        const loc = String(s.location || '').trim();
        const q = parseFloat(s.qty) || 0;
        if (!loc || q <= 0) return;
        const batch = String(s.batch || '').trim();
        const project = String(s.project || '').trim();
        const k = `${normAllocLocKey(loc)}|${batch.toUpperCase()}|${project.toUpperCase()}`;
        if (!map.has(k)) {
            map.set(k, { location: loc, batch, project, qty: 0, name: s.name || '' });
        }
        map.get(k).qty = roundQty(map.get(k).qty + q, 3);
    });
    return Array.from(map.values());
}

function onAllocDropdownChange(selEl) {
    const opt = selEl.options[selEl.selectedIndex];
    const customInp = document.querySelector('.new-loc-input');
    const batchTd = document.getElementById('allocNewRowBatch');
    const projTd = document.getElementById('allocNewRowProj');
    const stockTd = document.getElementById('allocNewRowStock');
    const val = selEl.value;

    if (val === '__CUSTOM__') {
        if (customInp) { customInp.style.display = 'block'; customInp.focus(); }
        if (batchTd) batchTd.innerHTML = '<small class="text-muted">Nhập tay</small>';
        if (projTd) projTd.innerHTML = '<small class="text-muted">-</small>';
        if (stockTd) { stockTd.className = 'text-center fw-bold text-secondary'; stockTd.textContent = '-'; }
        return;
    }
    if (customInp) { customInp.style.display = 'none'; customInp.value = ''; }
    if (!val || !opt) {
        if (batchTd) batchTd.innerHTML = '<small class="text-muted">-</small>';
        if (projTd) projTd.innerHTML = '<small class="text-muted">-</small>';
        if (stockTd) { stockTd.className = 'text-center fw-bold text-secondary'; stockTd.textContent = '0'; }
        return;
    }
    const b = opt.getAttribute('data-batch') || '-';
    const p = opt.getAttribute('data-project') || '-';
    const q = parseFloat(opt.getAttribute('data-qty')) || 0;
    if (batchTd) batchTd.innerHTML = `<small class="bg-light border p-1 rounded fw-bold">${escapeHtml(b)}</small>`;
    if (projTd) projTd.innerHTML = `<small class="text-muted">${escapeHtml(p)}</small>`;
    if (stockTd) {
        stockTd.className = `text-end fw-bold ${q > 0 ? 'text-success' : 'text-danger'}`;
        stockTd.textContent = fmt(q);
    }
}

function openAllocationModal(uniqueKey, code, requiredQty) {
    currentAllocatingKey = uniqueKey;
    currentAllocatingCode = String(code || '').trim();
    const currentLocInput = document.getElementById(`loc-input-${uniqueKey}`);
    const currentLocStr = currentLocInput ? currentLocInput.value : "";
    const currentProgInput = document.getElementById(`prog-input-${uniqueKey}`);
    const alreadyIssued = currentProgInput ? (parseFloat(currentProgInput.value) || 0) : 0;

    let transferredIn = 0, transferredOut = 0;
    if (currentLocStr) {
        let m, rIn = /\[Nhận bù\s+([\d.]+)/g, rOut = /\[Đã bù\s+([\d.]+)/g;
        while ((m = rIn.exec(currentLocStr)) !== null) transferredIn += parseFloat(m[1]);
        while ((m = rOut.exec(currentLocStr)) !== null) transferredOut += parseFloat(m[1]);
    }
    const netTransfer = transferredIn - transferredOut;
    currentAllocatingMaxQty = Math.max(0, (parseFloat(requiredQty) || 0) - netTransfer);
    currentAllocatingAlreadyIssued = alreadyIssued;
    currentAllocatingRemainingQty = roundQty(Math.max(0, currentAllocatingMaxQty - alreadyIssued), 3);

    const pendingCountForKey = (pendingAllocDeductions[uniqueKey] || []).reduce((s, d) => s + (parseFloat(d.delta) || 0), 0);
    const pendingNote = pendingCountForKey > 0
        ? ` <span class="badge bg-warning text-dark ms-1">Chưa lưu: +${fmt(pendingCountForKey)}</span>`
        : '';

    document.getElementById('allocModalMaterialCode').innerHTML = `${escapeHtml(code)}${pendingNote} <br><small class="text-secondary fw-bold mt-1 d-block" style="font-size: 0.8rem;">Tổng YC: <b class="text-dark">${fmt(requiredQty)}</b> · Đã cấp: <b class="text-primary">${fmt(alreadyIssued)}</b>${netTransfer !== 0 ? ` · Đã bù: <b>${fmt(netTransfer)}</b>` : ''}</small>`;
    const reqLblEl = document.getElementById('allocModalReqLabel');
    if (reqLblEl) reqLblEl.innerText = 'Còn Thiếu Đợt Này';
    document.getElementById('allocModalReqQty').innerText = fmt(currentAllocatingRemainingQty);
    const qtyHdrEl = document.getElementById('allocModalQtyHeader');
    if (qtyHdrEl) qtyHdrEl.innerText = 'SL CẤP THÊM';
    document.getElementById('allocWarning').style.display = 'none';

    // Tính tồn tạm còn lại của từng ô (trừ phần đã chọn nhưng chưa bấm Lưu Tiến Độ)
    const pendingByLocKey = {};
    Object.values(pendingAllocDeductions).forEach(list => {
        (list || []).forEach(d => {
            if (String(d.code || '').trim().toUpperCase() !== currentAllocatingCode.toUpperCase()) return;
            const k = `${normAllocLocKey(d.loc)}|${String(d.batch || '').trim().toUpperCase()}|${String(d.project || '').trim().toUpperCase()}`;
            pendingByLocKey[k] = roundQty((pendingByLocKey[k] || 0) + (parseFloat(d.delta) || 0), 3);
        });
    });

    let html = '';

    // 1. Hiển thị các vị trí tồn kho thực tế khớp mã VT từ sheet "tồn kho thực tế" (gom theo Vị trí + Lô + Dự án)
    const matchingStock = getGroupedActualStockForCode(code);
    matchingStock.forEach((s, idx) => {
        const loc = s.location;
        const k = `${normAllocLocKey(loc)}|${String(s.batch || '').trim().toUpperCase()}|${String(s.project || '').trim().toUpperCase()}`;
        const availQty = roundQty(Math.max(0, (s.qty || 0) - (pendingByLocKey[k] || 0)), 3);
        const stockClass = availQty > 0 ? 'text-success' : 'text-danger';
        html += `<tr class="align-middle">
            <td class="fw-bold text-primary"><i class="fa-solid fa-location-dot me-2 text-danger"></i>${escapeHtml(loc)}</td>
            <td class="text-center"><small class="bg-light border p-1 rounded fw-bold">${escapeHtml(s.batch || '-')}</small></td>
            <td class="text-center"><small class="text-muted">${escapeHtml(s.project || '-')}</small></td>
            <td class="text-end fw-bold ${stockClass}">${fmt(availQty)}</td>
            <td class="text-center">
                <div class="input-group input-group-sm">
                    <input type="number" min="0" step="any" class="form-control text-center fw-bold border-secondary alloc-input" id="alloc-inp-${idx}" data-loc="${escapeHtml(loc)}" data-batch="${escapeHtml(s.batch || '')}" data-project="${escapeHtml(s.project || '')}" data-stock="${availQty}" value="" placeholder="0" onkeyup="calcAllocTotal()" onchange="calcAllocTotal()">
                    <button type="button" class="btn btn-outline-warning text-dark fw-bold px-2" title="Điền đủ số còn thiếu" onclick="fillAllocRemain('alloc-inp-${idx}', ${availQty})">Đủ</button>
                </div>
            </td>
        </tr>`;
    });

    // 2. Hàng chọn nhanh bằng Dropdown chỉ hiển thị những vị trí mà mã thép này đang có tồn thực tế (hoặc nhập tay vị trí khác)
    const dropdownOpts = matchingStock.length > 0
        ? `<option value="">-- Chọn vị trí có mã thép này (${matchingStock.length} vị trí) --</option>` +
          matchingStock.map(s => `<option value="${escapeHtml(s.location)}" data-batch="${escapeHtml(s.batch || '')}" data-project="${escapeHtml(s.project || '')}" data-qty="${s.qty || 0}">${escapeHtml(s.location)}${s.batch ? ` · Lô ${escapeHtml(s.batch)}` : ''} (Tồn: ${fmt(s.qty || 0)})</option>`).join('') +
          `<option value="__CUSTOM__">✏️ Nhập vị trí khác (thủ công)...</option>`
        : `<option value="__CUSTOM__">Không có vị trí tồn — Nhập tên vị trí...</option>`;

    html += `<tr class="align-middle" style="background-color: rgba(16, 185, 129, 0.08);">
        <td class="px-2">
            <div class="input-group input-group-sm shadow-sm">
                <span class="input-group-text bg-primary text-white"><i class="fa-solid fa-location-crosshairs"></i></span>
                <select class="form-select border-primary new-loc-select fw-bold text-primary" onchange="onAllocDropdownChange(this)">
                    ${dropdownOpts}
                </select>
            </div>
            <input type="text" class="form-control form-control-sm border-primary new-loc-input fw-bold text-primary mt-1" style="display:${matchingStock.length === 0 ? 'block' : 'none'};" placeholder="Nhập tên vị trí xuất...">
        </td>
        <td class="text-center text-muted" id="allocNewRowBatch"><small>${matchingStock.length > 0 ? 'Chọn ô' : 'Nhập tay'}</small></td>
        <td class="text-center text-muted" id="allocNewRowProj">-</td>
        <td class="text-center fw-bold text-secondary" id="allocNewRowStock">0</td>
        <td class="text-center">
            <div class="input-group input-group-sm">
                <input type="number" min="0" step="any" class="form-control text-center fw-bold border-primary alloc-input-new" id="alloc-inp-new" placeholder="0" onkeyup="calcAllocTotal()" onchange="calcAllocTotal()">
                <button type="button" class="btn btn-outline-warning text-dark fw-bold px-2" title="Điền đủ số còn thiếu" onclick="fillAllocRemain('alloc-inp-new', 0)">Đủ</button>
            </div>
        </td>
    </tr>`;

    document.getElementById('allocationTableBody').innerHTML = html;
    document.getElementById('allocTotalSelected').innerText = '0';
    calcAllocTotal();

    const modalBody = document.querySelector('#allocationModal .modal-body');
    let historyContainer = document.getElementById('allocHistoryContainer');
    if (!historyContainer) {
        historyContainer = document.createElement('div');
        historyContainer.id = 'allocHistoryContainer';
        historyContainer.className = 'mt-3 pt-3 border-top';
        modalBody.appendChild(historyContainer);
    }

    const itemData = rawProgressData.find(r => r.uniqueKey === uniqueKey);
    const logs = (itemData && itemData.historyLogs) ? itemData.historyLogs : [];
    if (logs.length > 0) {
        let logHtml = `<h6 class="fw-bold text-secondary mb-2" style="font-size: 0.9rem;"><i class="fa-solid fa-clock-rotate-left me-1"></i> Lịch Sử Xuất Kho:</h6><ul class="list-group list-group-flush border rounded shadow-sm bg-white" style="max-height: 140px; overflow-y: auto; font-size: 0.85rem;">`;
        [...logs].reverse().forEach(log => {
            const parts = log.split(' (');
            const timeStr = parts[0];
            const qtyStr = parts[1] ? '(' + parts[1] : '';
            const badgeClass = qtyStr.includes('+') ? 'text-success border-success' : 'text-danger border-danger';
            logHtml += `<li class="list-group-item px-3 py-2 d-flex justify-content-between align-items-center"><span class="text-muted fw-bold"><i class="fa-regular fa-calendar-check me-2 text-primary"></i>${escapeHtml(timeStr)}</span><span class="fw-bold ${badgeClass} px-2 py-1 rounded border shadow-sm">${escapeHtml(qtyStr)}</span></li>`;
        });
        logHtml += `</ul>`;
        historyContainer.innerHTML = logHtml;
    } else {
        historyContainer.innerHTML = `<h6 class="fw-bold text-secondary mb-2" style="font-size: 0.9rem;"><i class="fa-solid fa-clock-rotate-left me-1"></i> Lịch Sử Xuất Kho:</h6><div class="text-muted small p-2 bg-white border rounded shadow-sm text-center">Chưa có lịch sử xuất cho mã này.</div>`;
    }

    bootstrap.Modal.getOrCreateInstance(document.getElementById('allocationModal')).show();
}

function fillAllocRemain(inputId, bayStock) {
    const inp = document.getElementById(inputId);
    if (!inp) return;
    let otherSelected = 0;
    document.querySelectorAll('.alloc-input, .alloc-input-new').forEach(el => {
        if (el !== inp) otherSelected += parseFloat(el.value) || 0;
    });
    const stillNeeded = roundQty(Math.max(0, currentAllocatingRemainingQty - otherSelected), 3);
    const fillVal = (bayStock > 0) ? Math.min(stillNeeded, bayStock) : stillNeeded;
    inp.value = fillVal > 0 ? fillVal : '';
    calcAllocTotal();
}

function calcAllocTotal() {
    let addTotal = 0;
    document.querySelectorAll('.alloc-input').forEach(input => { addTotal += parseFloat(input.value) || 0; });
    const newQtyInput = document.querySelector('.alloc-input-new');
    if (newQtyInput) addTotal += parseFloat(newQtyInput.value) || 0;
    addTotal = roundQty(addTotal, 3);

    const nextTotal = roundQty(currentAllocatingAlreadyIssued + addTotal, 3);
    const totalEl = document.getElementById('allocTotalSelected');
    const previewEl = document.getElementById('allocAfterPreview');
    const warningEl = document.getElementById('allocWarning');
    if (totalEl) totalEl.innerText = fmt(addTotal);
    if (previewEl) {
        previewEl.innerText = `(Sau xác nhận: ${fmt(currentAllocatingAlreadyIssued)} + ${fmt(addTotal)} = ${fmt(nextTotal)} / ${fmt(currentAllocatingMaxQty)})`;
    }

    if (nextTotal > currentAllocatingMaxQty && currentAllocatingMaxQty > 0) {
        if (warningEl) { warningEl.innerHTML = '<i class="fa-solid fa-triangle-exclamation me-1"></i>Đang xuất lố (Cấp dư)!'; warningEl.style.display = 'inline-block'; }
        if (totalEl) { totalEl.classList.remove('text-success'); totalEl.classList.add('text-danger'); }
    } else {
        if (warningEl) warningEl.style.display = 'none';
        if (totalEl) { totalEl.classList.remove('text-danger'); totalEl.classList.add('text-success'); }
    }
}

async function applyActualInvDeductions(deductions) {
    if (!Array.isArray(deductions) || deductions.length === 0) return;
    const touchedLocNames = new Map(); // normLoc -> original loc label
    let totalDeducted = 0;

    deductions.forEach(d => {
        const delta = parseFloat(d.delta) || 0;
        if (delta === 0 || !d.loc || !d.code) return;
        const targetLoc = normAllocLocKey(d.loc);
        const targetCode = String(d.code || '').trim().toUpperCase();
        const targetBatch = String(d.batch || '').trim().toUpperCase();
        const targetProj = String(d.project || '').trim().toUpperCase();

        if (delta > 0) {
            // Trừ từ ĐỈNH chồng xuống (dòng khớp cuối cùng trước, giống cẩu nhấc tờ trên cùng)
            let remainToDeduct = delta;
            const matchRow = (r, strictBatch) => {
                if (normAllocLocKey(r.location) !== targetLoc) return false;
                if (String(r.code || '').trim().toUpperCase() !== targetCode) return false;
                if (!strictBatch) return true;
                if (targetBatch && String(r.batch || '').trim().toUpperCase() !== targetBatch) return false;
                if (targetProj && String(r.project || '').trim().toUpperCase() !== targetProj) return false;
                return true;
            };

            for (const strict of [true, false]) {
                if (remainToDeduct <= 0.0001) break;
                for (let i = rawActualInvData.length - 1; i >= 0 && remainToDeduct > 0.0001; i--) {
                    const row = rawActualInvData[i];
                    if (!matchRow(row, strict)) continue;
                    const curQ = parseFloat(row.qty) || 0;
                    if (curQ <= 0) continue;
                    const take = Math.min(curQ, remainToDeduct);
                    const nextQ = roundQty(curQ - take, 3);
                    if (nextQ <= 0.0001) {
                        rawActualInvData.splice(i, 1);
                    } else {
                        row.qty = nextQ;
                    }
                    remainToDeduct = roundQty(remainToDeduct - take, 3);
                    totalDeducted = roundQty(totalDeducted + take, 3);
                    touchedLocNames.set(targetLoc, row.location || d.loc);
                }
            }
        } else if (delta < 0) {
            // Giảm SL đã cấp -> hoàn lại vào tồn kho thực tế tại ô đó
            const addBack = Math.abs(delta);
            const idx = rawActualInvData.findIndex(r =>
                normAllocLocKey(r.location) === targetLoc &&
                String(r.code || '').trim().toUpperCase() === targetCode &&
                (!targetBatch || String(r.batch || '').trim().toUpperCase() === targetBatch)
            );
            if (idx !== -1) {
                rawActualInvData[idx].qty = roundQty((parseFloat(rawActualInvData[idx].qty) || 0) + addBack, 3);
                touchedLocNames.set(targetLoc, rawActualInvData[idx].location || d.loc);
            } else {
                const progItem = (rawProgressData || []).find(p => p.uniqueKey === currentAllocatingKey);
                rawActualInvData.push({
                    location: d.loc,
                    code: d.code,
                    name: progItem ? (progItem.name || '') : '',
                    project: d.project || (progItem ? (progItem.project || '') : ''),
                    batch: d.batch || '',
                    qty: roundQty(addBack, 3)
                });
                touchedLocNames.set(targetLoc, d.loc);
            }
        }
    });

    if (touchedLocNames.size === 0) return;

    if (typeof Warehouse3D !== 'undefined' && typeof Warehouse3D.refresh === 'function') {
        Warehouse3D.refresh();
    }
    await persistCurrentDataToCache();

    const syncLocs = Array.from(touchedLocNames.entries()).map(([normLoc, locLabel]) => ({
        loc: locLabel,
        items: rawActualInvData.filter(r => normAllocLocKey(r.location) === normLoc)
    }));

    try {
        const res = await SteelAPI.postAction('saveActualInvAction', {
            payload: { op: 'syncBay', syncLocs }
        });
        const locListStr = Array.from(touchedLocNames.values()).join(', ');
        if (totalDeducted > 0) {
            showAppToast(
                res && res.mode === 'LIVE'
                    ? `Đã trừ ${fmt(totalDeducted)} khỏi Tồn Thực Tế (${locListStr}) trên Google Sheet!`
                    : `Đã trừ ${fmt(totalDeducted)} khỏi Tồn Thực Tế (${locListStr}) cục bộ!`,
                'success'
            );
        } else {
            showAppToast(`Đã cập nhật lại Tồn Thực Tế (${locListStr})!`, 'info');
        }
    } catch (err) {
        showAppToast('Đã trừ Tồn Thực Tế trên web nhưng lỗi đồng bộ Sheet: ' + err.message, 'warning');
    }
}

async function confirmAllocation() {
    let additionalAllocated = 0;
    const deductions = [];
    const addedByLoc = {};

    document.querySelectorAll('.alloc-input').forEach(input => {
        const val = parseFloat(input.value) || 0;
        if (val <= 0) return;
        const locName = input.getAttribute('data-loc').trim();
        const batch = input.getAttribute('data-batch') || '';
        const project = input.getAttribute('data-project') || '';
        additionalAllocated = roundQty(additionalAllocated + val, 3);
        addedByLoc[locName] = roundQty((addedByLoc[locName] || 0) + val, 3);
        deductions.push({ loc: locName, code: currentAllocatingCode, batch, project, delta: val });
    });

    const newLocSelect = document.querySelector('.new-loc-select');
    const newLocInput = document.querySelector('.new-loc-input');
    const newQtyInput = document.querySelector('.alloc-input-new');
    if (newQtyInput) {
        const val = parseFloat(newQtyInput.value) || 0;
        if (val > 0) {
            let locName = '';
            let selBatch = '';
            let selProj = '';
            if (newLocSelect && newLocSelect.value && newLocSelect.value !== '__CUSTOM__') {
                locName = newLocSelect.value.trim();
                const opt = newLocSelect.options[newLocSelect.selectedIndex];
                if (opt) {
                    selBatch = opt.getAttribute('data-batch') || '';
                    selProj = opt.getAttribute('data-project') || '';
                }
            } else if (newLocInput) {
                locName = newLocInput.value.trim().toUpperCase();
            }
            additionalAllocated = roundQty(additionalAllocated + val, 3);
            const finalLocName = locName || "Chưa rõ";
            addedByLoc[finalLocName] = roundQty((addedByLoc[finalLocName] || 0) + val, 3);
            if (locName) {
                deductions.push({ loc: finalLocName, code: currentAllocatingCode, batch: selBatch, project: selProj, delta: val });
            }
        }
    }

    if (additionalAllocated <= 0) {
        bootstrap.Modal.getInstance(document.getElementById('allocationModal')).hide();
        return;
    }

    // Cộng dồn vị trí mới vào danh sách vị trí đã cấp trước đó
    const mainLocInput = document.getElementById(`loc-input-${currentAllocatingKey}`);
    const existingLocMap = {};
    const oldNotes = [];
    if (mainLocInput && mainLocInput.value) {
        mainLocInput.value.split('|').forEach(p => {
            const trimmed = p.trim();
            if (!trimmed) return;
            if (trimmed.includes('[Nhận bù') || trimmed.includes('[Đã bù')) {
                oldNotes.push(trimmed);
                return;
            }
            const match = trimmed.match(/(.+?)\s*\(\s*(\d+(?:\.\d+)?)\s*\)/);
            if (match) {
                const lName = match[1].trim();
                existingLocMap[lName] = roundQty((existingLocMap[lName] || 0) + parseFloat(match[2]), 3);
            } else {
                oldNotes.push(trimmed);
            }
        });
    }
    Object.keys(addedByLoc).forEach(loc => {
        const matchKey = Object.keys(existingLocMap).find(k => normAllocLocKey(k) === normAllocLocKey(loc)) || loc;
        existingLocMap[matchKey] = roundQty((existingLocMap[matchKey] || 0) + addedByLoc[loc], 3);
    });
    const locationStrings = Object.keys(existingLocMap).map(loc => `${loc} (${existingLocMap[loc]})`);
    if (mainLocInput) mainLocInput.value = [...locationStrings, ...oldNotes].join(' | ');

    const mainProgInput = document.getElementById(`prog-input-${currentAllocatingKey}`);
    if (mainProgInput) {
        mainProgInput.value = roundQty((parseFloat(mainProgInput.value) || 0) + additionalAllocated, 3);
        mainProgInput.dispatchEvent(new Event('change'));
    }

    // Lưu tạm phần trừ Tồn Thực Tế — CHỈ trừ thật khi người dùng bấm "Lưu Tiến Độ"
    if (deductions.length > 0) {
        if (!pendingAllocDeductions[currentAllocatingKey]) pendingAllocDeductions[currentAllocatingKey] = [];
        pendingAllocDeductions[currentAllocatingKey].push(...deductions);
    }

    bootstrap.Modal.getInstance(document.getElementById('allocationModal')).hide();
    showAppToast(`Đã cộng thêm ${fmt(additionalAllocated)} (chưa lưu). Nhấn "Lưu Tiến Độ" để lưu & trừ Tồn Thực Tế!`, 'info');
}

// -------------------- LỆNH CẤP DƯ (TAB NỘI BỘ) --------------------
function getAvailablePhieuBu(itemCode, currentPhieu, currentProject, sourceDateStr) {
    const phieuMap = new Map();
    const sourceDateObj = parseDateObj(sourceDateStr);
    rawProgressData.forEach(r => {
        if (!isMatchSteelType(r)) return;
        const rCodeStr = String(r.code || "").trim();
        const rPhieuStr = String(r.colL || "").trim();
        if (rCodeStr === String(itemCode || "").trim() && rPhieuStr !== String(currentPhieu || "").trim()) {
            if ((parseFloat(r.qty) || 0) > (parseFloat(r.progQty) || 0)) {
                const targetDateObj = parseDateObj(r.date);
                if (!sourceDateObj || !targetDateObj || targetDateObj >= sourceDateObj) {
                    if (!phieuMap.has(rPhieuStr)) phieuMap.set(rPhieuStr, { phieu: r.colL, project: r.project || "" });
                }
            }
        }
    });
    return Array.from(phieuMap.values());
}

function renderOverAllocatedTable() {
    const tbody = document.getElementById('overAllocatedTableBody');
    if (!tbody) return;
    const pSelected = document.getElementById('projectFilter').value;

    const ticketStatus = {};
    rawProgressData.forEach(r => {
        if (!isMatchSteelType(r)) return;
        const key = (r.colL || "") + "|" + (r.colM || "");
        if (!ticketStatus[key]) ticketStatus[key] = { hasOver: false, hasMissing: false };
        const m = getProgressItemMetrics(r);
        if (m.isOver) ticketStatus[key].hasOver = true;
        if (m.isMissing) ticketStatus[key].hasMissing = true;
    });

    const overTickets = new Set();
    rawProgressData.forEach(r => {
        if (!isMatchSteelType(r)) return;
        const key = (r.colL || "") + "|" + (r.colM || "");
        if ((pSelected === 'ALL' || r.project === pSelected) && ticketStatus[key].hasOver && !ticketStatus[key].hasMissing) {
            overTickets.add(key);
        }
    });

    const overItems = rawProgressData.filter(r => isMatchSteelType(r) && overTickets.has((r.colL || "") + "|" + (r.colM || "")));
    if (overItems.length === 0) {
        tbody.innerHTML = '<tr><td colspan="10" class="text-center py-5 text-muted"><i class="fa-solid fa-check-circle me-2 text-success fs-4"></i><br>Tuyệt vời! Không có Lệnh nào bị cấp dư.</td></tr>';
        return;
    }

    overItems.sort((a, b) => {
        const diff = (a.colL || "").localeCompare(b.colL || "");
        return diff !== 0 ? diff : (a.colM || "").localeCompare(b.colM || "");
    });

    let lastPhieu = "";
    const htmlParts = overItems.map(item => {
        const currentPhieu = item.colL;
        const borderStyle = (currentPhieu !== lastPhieu && lastPhieu !== "") ? 'border-top: 3px solid #1a365d;' : '';
        lastPhieu = currentPhieu;

        const m = getProgressItemMetrics(item);
        const pQty = m.progQty;
        const rQty = m.maxInputQty;
        const isOverAllocated = m.isOver;
        const overQty = m.overQty;

        let extraTd = `<td class="text-center align-middle border-start border-secondary p-2" style="min-width: 220px;"><span class="badge bg-light text-secondary border shadow-sm px-3 py-2"><i class="fa-solid fa-check me-1"></i>Bình thường</span></td>`;
        if (isOverAllocated) {
            const availablePhieus = getAvailablePhieuBu(item.code, item.colL, item.project, item.date);
            if (availablePhieus.length > 0) {
                const options = availablePhieus.map(p => `<option value="${escapeHtml(p.phieu)}">${escapeHtml(p.phieu)} (${escapeHtml(p.project)})</option>`).join('');
                extraTd = `<td class="text-center bg-danger bg-opacity-10 border-start border-danger p-2" style="min-width: 220px;">
                    <div class="d-flex flex-column gap-1">
                        <span class="badge bg-danger shadow-sm mb-1">Dư tối đa: ${fmt(overQty)}</span>
                        <input type="number" id="input-bu-${item.uniqueKey}" class="form-control form-control-sm border-danger fw-bold text-center text-danger shadow-sm" value="${overQty}" max="${overQty}" min="0.01" step="0.01">
                        <select class="form-select form-select-sm border-danger text-danger fw-bold shadow-sm" id="select-bu-${item.uniqueKey}"><option value="">- Chọn Phiếu bù -</option>${options}</select>
                        <button class="btn btn-sm btn-danger fw-bold w-100 shadow-sm" onclick="applyDeduction('${escapeJsStr(item.uniqueKey)}', '${escapeJsStr(item.code)}', ${overQty})"><i class="fa-solid fa-right-left me-1"></i> Chuyển Bù</button>
                    </div>
                </td>`;
            } else {
                extraTd = `<td class="text-center bg-danger bg-opacity-10 border-start border-danger align-middle p-2" style="min-width: 220px;">
                    <span class="badge bg-danger shadow-sm mb-2 fs-6">Đang dư: ${fmt(overQty)}</span><br>
                    <span class="text-secondary small fw-bold"><i class="fa-solid fa-ban text-danger me-1"></i>Không có phiếu ở tương lai để bù.</span>
                </td>`;
            }
        }

        return `<tr class="align-middle" style="${borderStyle}">
            <td class="text-center fw-bold text-primary bg-light"><span class="text-dark">P: ${escapeHtml(item.colL)}</span><br><span class="text-secondary small">L: ${escapeHtml(item.colM)}</span></td>
            <td class="text-center fw-bold text-dark">${escapeHtml(item.date)}</td>
            <td class="text-center"><span class="badge bg-secondary">${escapeHtml(item.code)}</span></td>
            <td class="fw-bold text-primary text-wrap" style="min-width: 150px;">${escapeHtml(item.name)}</td>
            <td><small class="bg-white border p-1 rounded fw-bold">${escapeHtml(item.spec)}</small></td>
            <td class="text-end fw-bold text-danger">${fmt(rQty)}</td>
            <td class="text-center fw-bold text-success">${fmt(pQty)}</td>
            <td class="text-center"><small class="text-wrap" style="max-width: 150px; display: inline-block;">${escapeHtml(item.colP || '-')}</small></td>
            <td><small class="text-muted">${escapeHtml(item.project)}</small></td>
            ${extraTd}
        </tr>`;
    });

    tbody.innerHTML = htmlParts.join('');
}

async function applyDeduction(sourceKey, itemCode, maxOverQty) {
    const selectEl = document.getElementById(`select-bu-${sourceKey}`);
    const inputEl = document.getElementById(`input-bu-${sourceKey}`);
    const targetPhieu = selectEl.value;
    const transferQty = parseFloat(inputEl.value) || 0;

    if (!targetPhieu) { showAppToast("Vui lòng chọn Phiếu đích để bù khối lượng!", "warning"); selectEl.focus(); return; }
    if (transferQty <= 0) { showAppToast("Số lượng chuyển bù phải lớn hơn 0!", "warning"); inputEl.focus(); return; }
    if (transferQty > maxOverQty) { showAppToast(`Số lượng vượt quá số dư (${fmt(maxOverQty)})!`, "warning"); inputEl.focus(); return; }

    const sourceItem = rawProgressData.find(r => r.uniqueKey === sourceKey);
    const targetItem = rawProgressData.find(r => String(r.code || "").trim() === String(itemCode || "").trim() && String(r.colL || "").trim() === String(targetPhieu).trim());
    if (!targetItem) { showAppToast("Không tìm thấy mã vật tư này trong Phiếu đích!", "danger"); return; }

    sourceItem.progQty -= transferQty;
    targetItem.progQty += transferQty;
    sourceItem.colP = (sourceItem.colP ? sourceItem.colP + " | " : "") + `[Đã bù ${fmt(transferQty)} sang P:${targetPhieu}]`;
    targetItem.colP = (targetItem.colP ? targetItem.colP + " | " : "") + `[Nhận bù ${fmt(transferQty)} từ P:${sourceItem.colL}]`;

    const updates = [sourceItem, targetItem].map(it => ({
        uniqueKey: it.uniqueKey, colL: it.colL, colM: it.colM, code: it.code, spec: it.spec,
        name: it.name, project: it.project, progQty: it.progQty, colO: it.colO, colP: it.colP
    }));

    const btn = selectEl.nextElementSibling;
    const originalHtml = btn.innerHTML;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i>...';
    btn.disabled = true;

    try {
        const res = await SteelAPI.postAction('saveProgress', { updates });
        await persistCurrentDataToCache();
        showAppToast(res.mode === 'LIVE' ? "Đã chuyển bù và lưu Google Sheet thành công!" : "Đã chuyển bù cục bộ thành công!", "success");
        if (res.mode === 'LIVE') refreshData(true);
        else renderOverAllocatedTable();
    } catch (err) {
        showAppToast("Lỗi khi lưu: " + err.message, "danger");
        btn.innerHTML = originalHtml;
        btn.disabled = false;
    }
}

// -------------------- KHỐI LƯỢNG Z93 --------------------
function preprocessZ93Data() {
    const pairs = {};
    rawZ93Data.forEach(r => {
        const key = `${r.colL}_${r.colN}_${r.code}`;
        if (!pairs[key]) pairs[key] = { pos: null, neg: null };
        if (r.qty > 0) pairs[key].pos = r;
        else pairs[key].neg = r;
    });
    rawZ93Data.forEach(r => {
        const key = `${r.colL}_${r.colN}_${r.code}`;
        r.partnerProject = r.qty > 0
            ? (pairs[key].neg ? pairs[key].neg.project : "Không rõ (Thiếu đối ứng)")
            : (pairs[key].pos ? pairs[key].pos.project : "Không rõ (Thiếu đối ứng)");
    });
}

function backToZ93Grid() {
    const sb = document.getElementById('searchZ93'); if (sb) sb.value = "";
    const ft = document.getElementById('filterZ93Type'); if (ft) ft.value = "ALL";
    showZ93Grid();
}

function goToZ93Detail(projectName) {
    const sb = document.getElementById('searchZ93'); if (sb) sb.value = "";
    const ft = document.getElementById('filterZ93Type'); if (ft) ft.value = "ALL";
    showZ93Detail(projectName);
}

function showZ93Grid() {
    preprocessZ93Data();
    currentZ93Project = null;
    document.getElementById('z93GridView').style.display = 'flex';
    document.getElementById('z93DetailView').style.display = 'none';
    document.getElementById('btnBackToGridZ93').style.display = 'none';
    document.getElementById('filterZ93Date').style.display = 'none';
    document.getElementById('btnExportZ93PDF').style.display = 'none';
    document.getElementById('filterZ93Type').style.display = 'none';

    const searchBox = document.getElementById('searchZ93');
    if (searchBox) { searchBox.style.display = 'block'; searchBox.placeholder = "Tìm Dự án..."; }
    document.getElementById('z93Title').innerHTML = '<i class="fa-solid fa-building-circle-arrow-right me-2"></i>TỔNG HỢP ĐIỀU CHUYỂN Z93 THEO DỰ ÁN';

    const pSelected = document.getElementById('projectFilter').value;
    const searchInput = searchBox ? searchBox.value.toLowerCase().trim() : "";

    const projects = {};
    rawZ93Data.forEach(r => {
        if (!isMatchSteelType(r)) return;
        if (pSelected !== 'ALL' && r.project !== pSelected) return;
        const p = r.project || "Chưa xác định";
        if (!projects[p]) projects[p] = { name: p, exportQty: 0, importQty: 0 };
        if (r.qty > 0) projects[p].exportQty += Math.abs(r.qty);
        else projects[p].importQty += Math.abs(r.qty);
    });

    let groupKeys = Object.keys(projects).sort();
    if (searchInput) groupKeys = groupKeys.filter(k => k.toLowerCase().includes(searchInput));

    const gridView = document.getElementById('z93GridView');
    if (groupKeys.length === 0) {
        gridView.innerHTML = '<div class="col-12 text-center py-5"><h5 class="text-secondary"><i class="fa-solid fa-box-open me-2"></i>Không có dự án điều chuyển nào.</h5></div>';
        return;
    }

    gridView.innerHTML = groupKeys.map(k => {
        const p = projects[k];
        return `<div class="col-sm-6 col-lg-4 col-xxl-3">
            <div class="os-op-card" onclick="goToZ93Detail('${escapeJsStr(k)}')">
                <div class="os-op-top">
                    <div class="os-op-code" title="${escapeHtml(p.name)}"><i class="fa-solid fa-building text-violet me-2"></i>${escapeHtml(p.name)}</div>
                    <span class="os-op-status st-violet">Z93</span>
                </div>
                <div class="d-flex flex-column gap-2">
                    <div class="d-flex justify-content-between align-items-center p-2 rounded-3" style="background:rgba(244,63,94,0.08); border:1px solid rgba(244,63,94,0.22);">
                        <span class="small fw-bold os-muted"><i class="fa-solid fa-arrow-up-right-from-square text-rose me-1"></i>Chuyển sang DA khác</span>
                        <span class="fw-bold text-rose os-mono">${fmt(p.exportQty)} KG</span>
                    </div>
                    <div class="d-flex justify-content-between align-items-center p-2 rounded-3" style="background:rgba(16,185,129,0.08); border:1px solid rgba(16,185,129,0.22);">
                        <span class="small fw-bold os-muted"><i class="fa-solid fa-arrow-right-to-bracket text-emerald me-1"></i>Nhận từ DA khác</span>
                        <span class="fw-bold text-emerald os-mono">${fmt(p.importQty)} KG</span>
                    </div>
                </div>
                <div class="os-op-foot">
                    <span class="os-muted small">Đối soát hai chiều</span>
                    <span class="fw-bold text-violet small">Xem sổ cái <i class="fa-solid fa-arrow-right ms-1"></i></span>
                </div>
            </div>
        </div>`;
    }).join('');
}

function showZ93Detail(projectName) {
    currentZ93Project = projectName;
    document.getElementById('z93GridView').style.display = 'none';
    document.getElementById('z93DetailView').style.display = 'block';
    document.getElementById('btnBackToGridZ93').style.display = 'inline-block';

    const filterDateZ93 = document.getElementById('filterZ93Date');
    if (filterDateZ93) {
        filterDateZ93.style.display = 'block';
        filterDateZ93.value = '';
        ensureFlatpickr("#filterZ93Date", { dateFormat: "d/m/Y", allowInput: true, locale: "vn" });
    }
    document.getElementById('btnExportZ93PDF').style.display = 'inline-block';
    const filterTypeEl = document.getElementById('filterZ93Type');
    filterTypeEl.style.display = 'inline-block';

    const searchBox = document.getElementById('searchZ93');
    searchBox.style.display = 'block';
    searchBox.placeholder = "Tìm Phiếu, Vật tư...";

    let detailItems = rawZ93Data.filter(r => isMatchSteelType(r) && r.project === projectName);
    if (filterTypeEl.value === 'NHAN') detailItems = detailItems.filter(r => r.qty < 0);
    else if (filterTypeEl.value === 'XUAT') detailItems = detailItems.filter(r => r.qty > 0);

    const searchInput = searchBox.value.toLowerCase().trim();
    if (searchInput) {
        detailItems = detailItems.filter(r =>
            (r.colL && r.colL.toLowerCase().includes(searchInput)) ||
            (r.colN && r.colN.toLowerCase().includes(searchInput)) ||
            (r.code && r.code.toLowerCase().includes(searchInput)) ||
            (r.name && r.name.toLowerCase().includes(searchInput))
        );
    }

    detailItems.sort((a, b) => {
        const diff = (a.colL || "").localeCompare(b.colL || "");
        return diff !== 0 ? diff : (a.colN || "").localeCompare(b.colN || "");
    });

    document.getElementById('z93Title').innerHTML = `<i class="fa-solid fa-building me-2"></i>DỰ ÁN: <span class="text-primary">${escapeHtml(projectName)}</span>`;
    document.getElementById('z93TableBody').innerHTML = detailItems.map(item => {
        const isExport = item.qty > 0;
        const absQty = Math.abs(item.qty);
        const absAltQty = Math.abs(item.altQty || 0);
        const typeBadge = isExport
            ? `<span class="badge bg-danger shadow-sm"><i class="fa-solid fa-arrow-up-right-from-square me-1"></i>Xuất sang</span>`
            : `<span class="badge bg-success shadow-sm"><i class="fa-solid fa-arrow-right-to-bracket me-1"></i>Nhận từ</span>`;
        const cls = isExport ? 'text-danger' : 'text-success';

        return `<tr class="align-middle">
            <td class="text-center">${escapeHtml(item.date)}</td>
            <td class="text-center text-nowrap"><div class="fw-bold text-dark">P: ${escapeHtml(item.colL)}</div><div class="text-secondary small">L: ${escapeHtml(item.colN)}</div></td>
            <td class="text-center"><span class="badge bg-secondary">${escapeHtml(item.code)}</span></td>
            <td class="fw-bold text-primary text-wrap" style="min-width: 150px;">${escapeHtml(item.name)}<br><small class="text-secondary fw-normal bg-light px-2 py-1 rounded border">${escapeHtml(item.spec)}</small></td>
            <td class="text-center">${typeBadge}</td>
            <td class="fw-bold text-dark text-wrap" style="min-width: 150px;">${escapeHtml(item.partnerProject || 'Không rõ')}</td>
            <td class="text-end"><span class="${cls} fw-bold">${fmt(absQty)}</span></td>
            <td class="text-end"><span class="${cls} fw-bold">${fmt(absAltQty)} <small>${escapeHtml(item.altUnit || '')}</small></span></td>
        </tr>`;
    }).join('');
}

function filterZ93DetailByDate() {
    const selectedDateStr = document.getElementById('filterZ93Date').value.trim();
    document.querySelectorAll('#z93TableBody tr').forEach(row => {
        if (!selectedDateStr) { row.style.display = ''; return; }
        row.style.display = (row.cells[0].innerText || "").includes(selectedDateStr) ? '' : 'none';
    });
}

// -------------------- KẾ HOẠCH HÀNG VỀ --------------------
function showIncomingGrid() {
    document.getElementById('incomingGridView').style.display = 'flex';
    document.getElementById('incomingDetailView').style.display = 'none';
    document.getElementById('btnBackToGridInc').style.display = 'none';
    document.getElementById('incomingTitle').innerHTML = '<i class="fa-solid fa-truck-fast me-2"></i>KẾ HOẠCH HÀNG VỀ (DỰ KIẾN)';

    const pSelected = document.getElementById('projectFilter').value;
    const searchInput = document.getElementById('searchIncoming').value.toLowerCase().trim();
    const chkPending = document.getElementById('chkIncPending')?.checked ?? true;

    let filteredData = rawIncomingData.filter(r => isMatchSteelType(r) && (pSelected === 'ALL' || r.project === pSelected));
    if (searchInput) {
        filteredData = filteredData.filter(r =>
            (r.po && r.po.toLowerCase().includes(searchInput)) ||
            (r.ib && r.ib.toLowerCase().includes(searchInput)) ||
            (r.code && r.code.toLowerCase().includes(searchInput)) ||
            (r.name && r.name.toLowerCase().includes(searchInput))
        );
    }

    const groups = {};
    filteredData.forEach(r => {
        const poKey = r.po || "CHƯA CÓ PO";
        if (!groups[poKey]) groups[poKey] = { po: poKey, date: r.date || "-", count: 0, totalQty: 0, totalRcvQty: 0, project: r.project };
        groups[poKey].count++;
        groups[poKey].totalQty += (r.qty || 0);
        groups[poKey].totalRcvQty += (r.rcvQty || 0);
    });

    const htmlParts = [];
    Object.keys(groups).forEach(k => {
        const g = groups[k];
        const isCompleted = g.totalRcvQty >= g.totalQty && g.totalQty > 0;
        if (chkPending && isCompleted) return;

        const isOver = g.totalRcvQty > g.totalQty && g.totalQty > 0;
        const pct = g.totalQty > 0 ? Math.min(100, Math.round((g.totalRcvQty / g.totalQty) * 100)) : 0;

        let stateClass = '';
        let statusPill = `<span class="os-op-status st-pending">Chờ về · ${pct}%</span>`;
        let barColor = 'var(--os-sky)';
        if (isOver) {
            stateClass = 'state-over';
            statusPill = `<span class="os-op-status st-over"><i class="fa-solid fa-triangle-exclamation me-1"></i>Dư Hàng</span>`;
            barColor = 'var(--os-rose)';
        } else if (isCompleted) {
            stateClass = 'state-done';
            statusPill = `<span class="os-op-status st-done"><i class="fa-solid fa-check-double me-1"></i>Đủ Hàng</span>`;
            barColor = 'var(--os-emerald)';
        }

        htmlParts.push(`<div class="col-sm-6 col-lg-4 col-xxl-3">
            <div class="os-op-card ${stateClass}" onclick="showIncomingDetail('${escapeJsStr(k)}')">
                <div class="os-op-top">
                    <div>
                        <div class="os-op-code" title="PO: ${escapeHtml(g.po)}"><i class="fa-solid fa-truck-fast text-emerald me-1"></i>${escapeHtml(g.po)}</div>
                        <small class="os-muted"><i class="fa-regular fa-calendar me-1"></i>${escapeHtml(g.date)}</small>
                    </div>
                    ${statusPill}
                </div>
                <div class="os-op-meta">
                    <div class="text-truncate" title="${escapeHtml(g.project)}"><i class="fa-regular fa-building me-1"></i>Dự án: <strong class="os-op-proj">${escapeHtml(g.project || '-')}</strong></div>
                </div>
                <div class="os-op-progress-wrap">
                    <div class="os-op-progress-lbls">
                        <span>Đã về: <strong class="text-emerald">${fmt(g.totalRcvQty)}</strong></span>
                        <span>YC: ${fmt(g.totalQty)}</span>
                    </div>
                    <div class="os-op-progress-bar">
                        <div class="os-op-progress-fill" style="width:${pct}%; background:${barColor};"></div>
                    </div>
                </div>
                <div class="os-op-foot">
                    <span class="os-op-sku-pill">${g.count} Mã VT</span>
                    <span class="fw-bold text-emerald small">Cập nhật <i class="fa-solid fa-arrow-right ms-1"></i></span>
                </div>
            </div>
        </div>`);
    });

    document.getElementById('incomingGridView').innerHTML = htmlParts.join('') || '<div class="col-12 text-center py-5 os-muted"><i class="fa-solid fa-box-open fs-3 d-block mb-2"></i>Không có PO nào chưa đủ hàng trong bộ lọc này.<div class="mt-2"><button type="button" class="os-btn os-btn-ghost os-btn-sm" onclick="document.getElementById(\'chkIncPending\').checked=false; document.getElementById(\'chkIncAll\').checked=true; showIncomingGrid();">Xem tất cả PO</button></div></div>';
}

function showIncomingDetail(poKey) {
    document.getElementById('incomingGridView').style.display = 'none';
    document.getElementById('incomingDetailView').style.display = 'block';
    document.getElementById('btnBackToGridInc').style.display = 'inline-block';

    const pSelected = document.getElementById('projectFilter').value;
    const rawItems = rawIncomingData.filter(r => isMatchSteelType(r) && (pSelected === 'ALL' || r.project === pSelected) && (r.po || "CHƯA CÓ PO") === poKey);
    const groupedItems = {};
    rawItems.forEach(item => {
        if (!groupedItems[item.uniqueKey]) groupedItems[item.uniqueKey] = { ...item };
        else { groupedItems[item.uniqueKey].qty += (item.qty || 0); groupedItems[item.uniqueKey].rcvQty += (item.rcvQty || 0); }
    });

    const detailItems = Object.values(groupedItems);
    const firstItem = detailItems[0] || {};
    document.getElementById('incomingTitle').innerHTML = `<i class="fa-solid fa-list-check me-2"></i>PO: <span class="text-success">${escapeHtml(firstItem.po || '-')}</span> <span class="badge bg-white border text-dark ms-2 shadow-sm"><i class="fa-regular fa-calendar me-1"></i> ${escapeHtml(firstItem.date || '-')}</span>`;

    document.getElementById('incomingTableBody').innerHTML = detailItems.map(item => {
        const isDone = item.rcvQty >= item.qty && item.qty > 0;
        let inputColor = isDone ? '#198754' : '#0dcaf0';
        let textClass = isDone ? 'text-success' : 'text-info';
        let badgeStatus = isDone ? '<span class="badge bg-success"><i class="fa-solid fa-check me-1"></i>Đủ Hàng</span>' : '<span class="badge bg-warning text-dark">Chưa đủ</span>';
        if (item.rcvQty > item.qty && item.qty > 0) {
            badgeStatus = '<span class="badge bg-danger shadow-sm"><i class="fa-solid fa-triangle-exclamation me-1"></i>Dư Hàng</span>';
            inputColor = '#dc3545'; textClass = 'text-danger';
        }
        return `<tr class="align-middle">
            <td class="text-center fw-bold text-danger">${escapeHtml(item.date)}</td>
            <td class="text-center fw-bold text-dark">${escapeHtml(item.ib || '-')}</td>
            <td class="text-center"><span class="badge bg-secondary">${escapeHtml(item.code)}</span></td>
            <td class="fw-bold text-primary">${escapeHtml(item.name)}</td>
            <td class="text-center"><small class="bg-white border px-2 py-1 rounded fw-bold shadow-sm">${escapeHtml(item.batch || '-')}</small></td>
            <td class="text-end fw-bold text-dark fs-6">${fmt(item.qty)}</td>
            <td class="text-center"><input type="number" class="form-control text-center fw-bold ${textClass} input-inc shadow-sm" style="width: 100px; margin: 0 auto; border-color: ${inputColor};" value="${item.rcvQty}" data-key="${escapeHtml(item.uniqueKey)}" data-po="${escapeHtml(item.po)}" data-ib="${escapeHtml(item.ib)}" data-code="${escapeHtml(item.code)}" data-batch="${escapeHtml(item.batch)}" onkeyup="updateIncomingRowStatus(this, ${item.qty}, '${escapeJsStr(item.uniqueKey)}')" onchange="updateIncomingRowStatus(this, ${item.qty}, '${escapeJsStr(item.uniqueKey)}')"></td>
            <td class="text-center" id="status-inc-${item.uniqueKey}">${badgeStatus}</td>
            <td><small class="text-muted fw-bold">${escapeHtml(item.project)}</small></td>
        </tr>`;
    }).join('');
}

function updateIncomingRowStatus(input, maxQty, uniqueKey) {
    const val = parseFloat(input.value) || 0;
    const badgeContainer = document.getElementById(`status-inc-${uniqueKey}`);
    input.classList.remove('text-info', 'text-success', 'text-danger');
    if (val > maxQty && maxQty > 0) {
        badgeContainer.innerHTML = `<span class="badge bg-danger shadow-sm"><i class="fa-solid fa-triangle-exclamation me-1"></i>Dư Hàng</span>`;
        input.classList.add('text-danger'); input.style.borderColor = '#dc3545';
    } else if (val >= maxQty && maxQty > 0) {
        badgeContainer.innerHTML = `<span class="badge bg-success"><i class="fa-solid fa-check me-1"></i>Đủ Hàng</span>`;
        input.classList.add('text-success'); input.style.borderColor = '#198754';
    } else {
        badgeContainer.innerHTML = `<span class="badge bg-warning text-dark">Chưa đủ</span>`;
        input.classList.add('text-info'); input.style.borderColor = '#0dcaf0';
    }
}

async function saveIncoming() {
    const btn = document.getElementById('btnSaveIncoming');
    if (!btn || btn.disabled) return;
    const defaultHtml = '<i class="fa-solid fa-floppy-disk me-1"></i> Lưu Hàng Về';
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin me-1"></i> Đang lưu...';
    btn.disabled = true;

    const updates = [];
    document.querySelectorAll('#incomingTableBody .input-inc').forEach(incInput => {
        updates.push({
            uniqueKey: incInput.getAttribute('data-key'),
            po: incInput.getAttribute('data-po'),
            ib: incInput.getAttribute('data-ib'),
            code: incInput.getAttribute('data-code'),
            batch: incInput.getAttribute('data-batch'),
            rcvQty: parseFloat(incInput.value) || 0
        });
    });

    if (updates.length === 0) { btn.innerHTML = defaultHtml; btn.disabled = false; return; }

    try {
        const res = await SteelAPI.postAction('saveIncoming', { updates });
        updates.forEach(u => {
            const item = rawIncomingData.find(r => r.uniqueKey === u.uniqueKey);
            if (item) item.rcvQty = u.rcvQty;
        });
        await persistCurrentDataToCache();
        btn.classList.replace('btn-success', 'btn-primary');
        btn.innerHTML = '<i class="fa-solid fa-check me-1"></i> Đã Lưu Thành Công!';
        showAppToast(res.mode === 'LIVE' ? "Đã lưu Hàng Về lên Google Sheet!" : "Đã lưu Hàng Về cục bộ!", "success");
        setTimeout(() => {
            btn.classList.replace('btn-primary', 'btn-success');
            btn.innerHTML = defaultHtml; btn.disabled = false;
            if (res.mode === 'LIVE') refreshData(true);
        }, 1600);
    } catch (err) {
        showAppToast("Lỗi lưu Hàng Về: " + err.message, "danger");
        btn.innerHTML = defaultHtml; btn.disabled = false;
    }
}

// -------------------- HÀNG ĐIỀU CHUYỂN (BLOCKED STOCK) --------------------
function showTransferGrid() {
    document.getElementById('transferGridView').style.display = 'flex';
    document.getElementById('transferDetailView').style.display = 'none';
    document.getElementById('btnBackToGridTrans').style.display = 'none';
    document.getElementById('transferTitle').innerHTML = '<i class="fa-solid fa-right-left me-2"></i>DANH SÁCH HÀNG ĐIỀU CHUYỂN (BLOCKED STOCK)';

    const pSelected = document.getElementById('projectFilter').value;
    const searchInput = document.getElementById('searchTransfer').value.toLowerCase().trim();
    const showOnlyCompleted = document.getElementById('chkTransCompleted')?.checked || false;

    let filteredData = rawTransferData.filter(r => isMatchSteelType(r) && (pSelected === 'ALL' || r.project === pSelected));
    if (searchInput) {
        filteredData = filteredData.filter(r =>
            (r.project && r.project.toLowerCase().includes(searchInput)) ||
            (r.code && r.code.toLowerCase().includes(searchInput)) ||
            (r.name && r.name.toLowerCase().includes(searchInput))
        );
    }

    const groups = {};
    filteredData.forEach(r => {
        const pKey = r.project || "CHƯA RÕ DỰ ÁN";
        if (!groups[pKey]) groups[pKey] = { project: pKey, count: 0, totalQty: 0, totalRcvQty: 0 };
        groups[pKey].count++;
        groups[pKey].totalQty += (r.qty || 0);
        groups[pKey].totalRcvQty += (r.rcvQty || 0);
    });

    const htmlParts = [];
    Object.keys(groups).forEach(k => {
        const g = groups[k];
        const isCompleted = g.totalRcvQty >= g.totalQty && g.totalQty > 0;
        if (showOnlyCompleted && !isCompleted) return;

        const isOver = g.totalRcvQty > g.totalQty && g.totalQty > 0;
        const pct = g.totalQty > 0 ? Math.min(100, Math.round((g.totalRcvQty / g.totalQty) * 100)) : 0;

        let stateClass = '';
        let statusPill = `<span class="os-op-status st-pending">Đang chuyển · ${pct}%</span>`;
        let barColor = 'var(--os-amber)';
        if (isOver) {
            stateClass = 'state-over';
            statusPill = `<span class="os-op-status st-over"><i class="fa-solid fa-triangle-exclamation me-1"></i>Dư Hàng</span>`;
            barColor = 'var(--os-rose)';
        } else if (isCompleted) {
            stateClass = 'state-done';
            statusPill = `<span class="os-op-status st-done"><i class="fa-solid fa-check-double me-1"></i>Đủ Hàng</span>`;
            barColor = 'var(--os-emerald)';
        }

        htmlParts.push(`<div class="col-sm-6 col-lg-4 col-xxl-3">
            <div class="os-op-card ${stateClass}" onclick="showTransferDetail('${escapeJsStr(k)}')">
                <div class="os-op-top">
                    <div class="os-op-code" title="Dự án: ${escapeHtml(g.project)}"><i class="fa-solid fa-arrow-right-arrow-left text-amber me-1"></i>${escapeHtml(g.project)}</div>
                    ${statusPill}
                </div>
                <div class="os-op-progress-wrap">
                    <div class="os-op-progress-lbls">
                        <span>Đã về: <strong class="text-emerald">${fmt(g.totalRcvQty)}</strong></span>
                        <span>Block: <strong class="text-amber">${fmt(g.totalQty)}</strong></span>
                    </div>
                    <div class="os-op-progress-bar">
                        <div class="os-op-progress-fill" style="width:${pct}%; background:${barColor};"></div>
                    </div>
                </div>
                <div class="os-op-foot">
                    <span class="os-op-sku-pill">${g.count} Mã VT</span>
                    <span class="fw-bold text-amber small">Cập nhật <i class="fa-solid fa-arrow-right ms-1"></i></span>
                </div>
            </div>
        </div>`);
    });

    document.getElementById('transferGridView').innerHTML = htmlParts.join('') || '<div class="col-12 text-center py-5 text-muted"><i class="fa-solid fa-box-open fs-3 d-block mb-2"></i>Không có hàng điều chuyển nào.</div>';
}

function showTransferDetail(projectKey) {
    document.getElementById('transferGridView').style.display = 'none';
    document.getElementById('transferDetailView').style.display = 'block';
    document.getElementById('btnBackToGridTrans').style.display = 'inline-block';

    const pSelected = document.getElementById('projectFilter').value;
    const detailItems = rawTransferData.filter(r => isMatchSteelType(r) && (pSelected === 'ALL' || r.project === pSelected) && (r.project || "CHƯA RÕ DỰ ÁN") === projectKey);
    document.getElementById('transferTitle').innerHTML = `<i class="fa-solid fa-building me-2"></i>DỰ ÁN: <span class="text-dark">${escapeHtml(projectKey)}</span>`;

    document.getElementById('transferTableBody').innerHTML = detailItems.map(item => {
        const isDone = item.rcvQty >= item.qty && item.qty > 0;
        let inputColor = isDone ? '#198754' : '#0dcaf0';
        let textClass = isDone ? 'text-success' : 'text-info';
        let badgeStatus = isDone ? '<span class="badge bg-success"><i class="fa-solid fa-check me-1"></i>Đủ Hàng</span>' : '<span class="badge bg-warning text-dark">Chưa đủ</span>';
        if (item.rcvQty > item.qty && item.qty > 0) {
            badgeStatus = '<span class="badge bg-danger shadow-sm"><i class="fa-solid fa-triangle-exclamation me-1"></i>Dư Hàng</span>';
            inputColor = '#dc3545'; textClass = 'text-danger';
        }
        return `<tr class="align-middle">
            <td class="text-center"><span class="badge bg-secondary">${escapeHtml(item.code)}</span></td>
            <td class="fw-bold text-primary">${escapeHtml(item.name)}</td>
            <td class="text-center"><small class="bg-white border px-2 py-1 rounded fw-bold shadow-sm">${escapeHtml(item.batch || '-')}</small></td>
            <td class="text-end fw-bold text-danger fs-6">${fmt(item.qty)}</td>
            <td class="text-center"><input type="number" class="form-control form-control-sm text-center fw-bold ${textClass} input-trans shadow-sm" style="width: 100px; margin: 0 auto; border-color: ${inputColor};" value="${item.rcvQty}" data-key="${escapeHtml(item.uniqueKey)}" data-code="${escapeHtml(item.code)}" data-batch="${escapeHtml(item.batch)}" onkeyup="updateTransferRowStatus(this, ${item.qty}, '${escapeJsStr(item.uniqueKey)}')" onchange="updateTransferRowStatus(this, ${item.qty}, '${escapeJsStr(item.uniqueKey)}')"></td>
            <td class="text-center fw-bold">${escapeHtml(item.unit)}</td>
            <td class="text-center" id="status-trans-${item.uniqueKey}">${badgeStatus}</td>
            <td><small class="text-muted fw-bold">${escapeHtml(item.project)}</small></td>
        </tr>`;
    }).join('');
}

function updateTransferRowStatus(input, maxQty, uniqueKey) {
    const val = parseFloat(input.value) || 0;
    const badgeContainer = document.getElementById(`status-trans-${uniqueKey}`);
    input.classList.remove('text-info', 'text-success', 'text-danger');
    if (val > maxQty && maxQty > 0) {
        badgeContainer.innerHTML = `<span class="badge bg-danger shadow-sm"><i class="fa-solid fa-triangle-exclamation me-1"></i>Dư Hàng</span>`;
        input.classList.add('text-danger'); input.style.borderColor = '#dc3545';
    } else if (val >= maxQty && maxQty > 0) {
        badgeContainer.innerHTML = `<span class="badge bg-success"><i class="fa-solid fa-check me-1"></i>Đủ Hàng</span>`;
        input.classList.add('text-success'); input.style.borderColor = '#198754';
    } else {
        badgeContainer.innerHTML = `<span class="badge bg-warning text-dark">Chưa đủ</span>`;
        input.classList.add('text-info'); input.style.borderColor = '#0dcaf0';
    }
}

async function saveTransfer() {
    const btn = document.getElementById('btnSaveTransfer');
    if (!btn || btn.disabled) return;
    const defaultHtml = '<i class="fa-solid fa-floppy-disk me-1"></i> Lưu Điều Chuyển';
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin me-1"></i> Đang lưu...';
    btn.disabled = true;

    const updates = [];
    document.querySelectorAll('#transferTableBody .input-trans').forEach(transInput => {
        updates.push({
            uniqueKey: transInput.getAttribute('data-key'),
            code: transInput.getAttribute('data-code'),
            batch: transInput.getAttribute('data-batch'),
            rcvQty: parseFloat(transInput.value) || 0
        });
    });

    if (updates.length === 0) { btn.innerHTML = defaultHtml; btn.disabled = false; return; }

    try {
        const res = await SteelAPI.postAction('saveTransfer', { updates });
        updates.forEach(u => {
            const item = rawTransferData.find(r => r.uniqueKey === u.uniqueKey);
            if (item) item.rcvQty = u.rcvQty;
        });
        await persistCurrentDataToCache();
        btn.classList.add('bg-primary');
        btn.innerHTML = '<i class="fa-solid fa-check me-1"></i> Đã Lưu Thành Công!';
        showAppToast(res.mode === 'LIVE' ? "Đã lưu Điều Chuyển lên Google Sheet!" : "Đã lưu Điều Chuyển cục bộ!", "success");
        setTimeout(() => {
            btn.classList.remove('bg-primary');
            btn.innerHTML = defaultHtml; btn.disabled = false;
            if (res.mode === 'LIVE') refreshData(true);
        }, 1600);
    } catch (err) {
        showAppToast("Lỗi lưu Điều Chuyển: " + err.message, "danger");
        btn.innerHTML = defaultHtml; btn.disabled = false;
    }
}
