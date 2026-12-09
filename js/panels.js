// ============================================================
// CÁC PANEL CHỨC NĂNG: TIẾN ĐỘ, CẤP DƯ, Z93, HÀNG VỀ, ĐIỀU CHUYỂN
// ============================================================

let currentAllocatingKey = null;
let currentAllocatingMaxQty = 0;

// -------------------- TIẾN ĐỘ CẤP THÉP --------------------
function showProgressGrid() {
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

        let badgeHtml = '';
        let qtyColor = 'text-danger';
        let cardBorder = 'border: 1px solid #fcd34d; border-bottom: 5px solid #d97706; box-shadow: var(--shadow-raised);';
        let headerClass = 'bg-warning text-dark';
        let dateBadgeColor = 'text-dark';

        if (isOverAllocated) {
            badgeHtml = `<span class="badge bg-danger shadow position-absolute" style="top: -12px; right: -4px; font-size: 0.75rem; border: 2px solid white; z-index: 10;"><i class="fa-solid fa-triangle-exclamation me-1"></i>Cấp Dư</span>`;
            cardBorder = 'border: 1px solid #ef4444; border-bottom: 5px solid #b91c1c; box-shadow: 0 10px 20px rgba(220,53,69,0.2);';
            headerClass = 'bg-danger text-white';
            dateBadgeColor = 'text-danger';
        } else if (isExactlyCompleted) {
            badgeHtml = `<span class="badge bg-success shadow position-absolute" style="top: -12px; right: -4px; font-size: 0.75rem; border: 2px solid white; z-index: 10;"><i class="fa-solid fa-check-double me-1"></i>Hoàn thành</span>`;
            qtyColor = 'text-success';
            cardBorder = 'border: 1px dashed #10b981; border-bottom: 3px solid #059669; box-shadow: none; opacity: 0.9;';
        }

        return `
        <div class="col-sm-6 col-md-6 col-lg-6 col-xl-4 col-xxl-3 position-relative pt-2">
            ${badgeHtml}
            <div class="card h-100 rounded-4 grid-card-25d" style="${cardBorder}" onclick="showProgressDetail('${safeKey}')">
                <div class="card-header ${headerClass} fw-bold py-2 px-3 d-flex justify-content-between align-items-center gap-2 border-bottom-0 rounded-top-4">
                    <span class="text-truncate" style="font-size: 0.92rem;" title="Phiếu: ${escapeHtml(g.colL)}"><i class="fa-solid fa-file-invoice me-1"></i>P: ${escapeHtml(g.colL)}</span>
                    <span class="badge bg-white ${dateBadgeColor} shadow-sm flex-shrink-0" style="font-size: 0.68rem;"><i class="fa-regular fa-calendar me-1"></i>${escapeHtml(g.date)}</span>
                </div>
                <div class="card-body p-3 bg-white d-flex flex-column justify-content-between pt-0">
                    <div class="mt-3">
                        <div class="mb-2 text-secondary text-truncate" style="font-size: 0.9rem;"><i class="fa-solid fa-hashtag me-1"></i> Lệnh: <strong class="text-dark">${escapeHtml(g.colM)}</strong></div>
                        <div class="mb-2 text-secondary text-truncate" style="font-size: 0.9rem;" title="${escapeHtml(g.project)}"><i class="fa-solid fa-building me-1"></i> Dự án: <strong class="text-primary">${escapeHtml(g.project)}</strong></div>
                        <div class="text-secondary text-truncate mt-3 p-2 rounded border shadow-sm" style="font-size: 0.8rem; background: #f8fafc;">
                            <i class="fa-solid fa-clock-rotate-left me-1"></i> Cấp gần nhất:
                            <strong class="${g.lastUpdated ? 'text-success' : 'text-danger'}">${escapeHtml(g.lastUpdated || 'Chưa cấp phát')}</strong>
                        </div>
                    </div>
                    <div class="d-flex justify-content-between align-items-center mt-3 pt-3 border-top">
                        <span class="badge bg-secondary">${g.count} Mã VT</span>
                        <span class="${qtyColor} fw-bold fs-6">Tổng SL: ${fmt(g.totalQty)}</span>
                    </div>
                </div>
            </div>
        </div>`;
    });

    gridView.innerHTML = htmlParts.join('');
}

function showProgressDetail(groupKey) {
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
                <div class="input-group input-group-sm shadow-sm" style="min-width: 140px;">
                    <input type="text" id="loc-input-${item.uniqueKey}" class="form-control text-center border-secondary input-colp" placeholder="Vị trí..." value="${escapeHtml(item.colP || '')}">
                    <button class="btn btn-outline-primary fw-bold px-2" type="button" onclick="openAllocationModal('${escapeJsStr(item.uniqueKey)}', '${escapeJsStr(item.code)}', ${maxInputQty}, ${item.progQty})" title="Chọn nhiều vị trí xuất">
                        <i class="fa-solid fa-boxes-stacked"></i>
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
function openAllocationModal(uniqueKey, code, requiredQty) {
    currentAllocatingKey = uniqueKey;
    const currentLocInput = document.getElementById(`loc-input-${uniqueKey}`);
    const currentLocStr = currentLocInput ? currentLocInput.value : "";

    let transferredIn = 0, transferredOut = 0;
    if (currentLocStr) {
        let m, rIn = /\[Nhận bù\s+([\d.]+)/g, rOut = /\[Đã bù\s+([\d.]+)/g;
        while ((m = rIn.exec(currentLocStr)) !== null) transferredIn += parseFloat(m[1]);
        while ((m = rOut.exec(currentLocStr)) !== null) transferredOut += parseFloat(m[1]);
    }
    const netTransfer = transferredIn - transferredOut;
    currentAllocatingMaxQty = Math.max(0, (parseFloat(requiredQty) || 0) - netTransfer);

    const allocatedMap = {};
    if (currentLocStr) {
        currentLocStr.split('|').forEach(p => {
            const match = p.match(/(.+?)\s*\(\s*(\d+(?:\.\d+)?)\s*\)/);
            if (match && !p.includes('[Nhận bù') && !p.includes('[Đã bù')) {
                const locName = match[1].trim();
                allocatedMap[locName] = (allocatedMap[locName] || 0) + parseFloat(match[2]);
            }
        });
    }

    document.getElementById('allocModalMaterialCode').innerHTML = `${escapeHtml(code)} <br><small class="text-success fw-bold mt-1 d-block" style="font-size: 0.8rem;">(Yêu cầu: ${requiredQty} | Đã bù: ${netTransfer})</small>`;
    document.getElementById('allocModalReqQty').innerText = currentAllocatingMaxQty;
    document.getElementById('allocWarning').style.display = 'none';

    let html = '';
    let initialTotal = 0;
    const shownLocs = new Set();

    // 1. Hiển thị các vị trí tồn kho thực tế khớp mã VT từ sheet "tồn kho thực tế"
    const matchingStock = (rawActualInvData || []).filter(s => String(s.code || '').trim() === String(code || '').trim());
    matchingStock.forEach(s => {
        const loc = String(s.location || '').trim();
        if (!loc) return;
        const prefillQty = allocatedMap[loc] || 0;
        if (!shownLocs.has(loc)) {
            initialTotal += prefillQty;
            shownLocs.add(loc);
        }
        const stockClass = (s.qty || 0) > 0 ? 'text-success' : 'text-danger';
        html += `<tr class="align-middle">
            <td class="fw-bold text-primary"><i class="fa-solid fa-location-dot me-2 text-danger"></i>${escapeHtml(loc)}</td>
            <td class="text-center"><small class="bg-light border p-1 rounded fw-bold">${escapeHtml(s.batch || '-')}</small></td>
            <td class="text-center"><small class="text-muted">${escapeHtml(s.project || '-')}</small></td>
            <td class="text-end fw-bold ${stockClass}">${fmt(s.qty || 0)}</td>
            <td class="text-center"><input type="number" class="form-control form-control-sm text-center fw-bold border-secondary alloc-input" data-loc="${escapeHtml(loc)}" value="${prefillQty}" placeholder="0" onkeyup="calcAllocTotal()" onchange="calcAllocTotal()"></td>
        </tr>`;
    });

    // 2. Hiển thị thêm các vị trí đã nhập tay trước đó nhưng không nằm trong danh sách tồn kho thực tế
    Object.keys(allocatedMap).forEach(loc => {
        if (shownLocs.has(loc)) return;
        const prefillQty = allocatedMap[loc] || 0;
        initialTotal += prefillQty;
        html += `<tr class="align-middle">
            <td class="fw-bold text-primary"><i class="fa-solid fa-location-dot me-2 text-danger"></i>${escapeHtml(loc)}</td>
            <td class="text-center"><small class="bg-light border p-1 rounded fw-bold">-</small></td>
            <td class="text-center"><small class="text-muted">-</small></td>
            <td class="text-center fw-bold text-secondary">Ngoài danh mục</td>
            <td class="text-center"><input type="number" class="form-control form-control-sm text-center fw-bold border-secondary alloc-input" data-loc="${escapeHtml(loc)}" value="${prefillQty}" placeholder="0" onkeyup="calcAllocTotal()" onchange="calcAllocTotal()"></td>
        </tr>`;
    });

    html += `<tr class="align-middle" style="background-color: #f0fdf4;">
        <td class="px-2">
            <div class="input-group input-group-sm shadow-sm">
                <span class="input-group-text bg-primary text-white"><i class="fa-solid fa-plus"></i></span>
                <input type="text" class="form-control border-primary new-loc-input fw-bold text-primary" placeholder="Nhập tên vị trí xuất...">
            </div>
        </td>
        <td class="text-center text-muted"><small>Nhập tay</small></td>
        <td class="text-center text-muted">-</td>
        <td class="text-center fw-bold text-secondary">0</td>
        <td class="text-center"><input type="number" class="form-control form-control-sm text-center fw-bold border-primary alloc-input-new" placeholder="0" onkeyup="calcAllocTotal()" onchange="calcAllocTotal()"></td>
    </tr>`;

    document.getElementById('allocationTableBody').innerHTML = html;
    document.getElementById('allocTotalSelected').innerText = initialTotal;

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

function calcAllocTotal() {
    let total = 0;
    document.querySelectorAll('.alloc-input').forEach(input => { total += parseFloat(input.value) || 0; });
    const newQtyInput = document.querySelector('.alloc-input-new');
    if (newQtyInput) total += parseFloat(newQtyInput.value) || 0;

    const totalEl = document.getElementById('allocTotalSelected');
    const warningEl = document.getElementById('allocWarning');
    if (totalEl) totalEl.innerText = fmt(total);

    if (total > currentAllocatingMaxQty) {
        if (warningEl) { warningEl.innerHTML = '<i class="fa-solid fa-triangle-exclamation me-1"></i>Đang xuất lố (Cấp dư)!'; warningEl.style.display = 'inline-block'; }
        if (totalEl) { totalEl.classList.remove('text-success'); totalEl.classList.add('text-danger'); }
    } else {
        if (warningEl) warningEl.style.display = 'none';
        if (totalEl) { totalEl.classList.remove('text-danger'); totalEl.classList.add('text-success'); }
    }
}

function confirmAllocation() {
    let additionalAllocated = 0;
    const locMap = {};
    let hasNewData = false;

    document.querySelectorAll('.alloc-input').forEach(input => {
        const val = parseFloat(input.value) || 0;
        const oldVal = parseFloat(input.defaultValue) || 0;
        if (val - oldVal !== 0) { additionalAllocated += (val - oldVal); hasNewData = true; }
        if (val > 0) {
            const locName = input.getAttribute('data-loc').trim();
            locMap[locName] = (locMap[locName] || 0) + val;
        }
    });

    const newLocInput = document.querySelector('.new-loc-input');
    const newQtyInput = document.querySelector('.alloc-input-new');
    if (newLocInput && newQtyInput) {
        const val = parseFloat(newQtyInput.value) || 0;
        const locName = newLocInput.value.trim().toUpperCase();
        if (val > 0) {
            additionalAllocated += val;
            hasNewData = true;
            const finalLocName = locName || "Chưa rõ";
            locMap[finalLocName] = (locMap[finalLocName] || 0) + val;
        }
    }

    const locationStrings = Object.keys(locMap).map(loc => `${loc} (${locMap[loc]})`);
    const mainLocInput = document.getElementById(`loc-input-${currentAllocatingKey}`);
    const oldNotes = [];
    if (mainLocInput && mainLocInput.value) {
        mainLocInput.value.split('|').forEach(p => {
            if (p.includes('[Nhận bù') || p.includes('[Đã bù')) oldNotes.push(p.trim());
        });
    }
    if (hasNewData && mainLocInput) mainLocInput.value = [...locationStrings, ...oldNotes].join(' | ');

    const mainProgInput = document.getElementById(`prog-input-${currentAllocatingKey}`);
    if (mainProgInput && hasNewData) {
        mainProgInput.value = (parseFloat(mainProgInput.value) || 0) + additionalAllocated;
        mainProgInput.dispatchEvent(new Event('change'));
    }
    bootstrap.Modal.getInstance(document.getElementById('allocationModal')).hide();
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
        return `<div class="col-sm-6 col-md-4 col-lg-3 position-relative pt-2">
            <div class="card h-100 rounded-4 shadow-sm grid-card-25d" style="border: 1px solid #cbd5e1; border-bottom: 5px solid #6b46c1; box-shadow: var(--shadow-raised);" onclick="goToZ93Detail('${escapeJsStr(k)}')">
                <div class="card-header bg-white text-dark fw-bold py-3 px-3 border-bottom-0 d-flex align-items-center rounded-top-4">
                    <i class="fa-solid fa-building text-primary fs-4 me-2"></i>
                    <span class="text-truncate text-wrap" style="line-height: 1.2; font-size: 0.95rem;" title="${escapeHtml(p.name)}">${escapeHtml(p.name)}</span>
                </div>
                <div class="card-body p-3 bg-white d-flex flex-column gap-2 pt-0">
                    <div class="d-flex justify-content-between align-items-center bg-white p-3 rounded-3 border shadow-sm mt-3">
                        <span class="text-secondary small fw-bold"><i class="fa-solid fa-arrow-up-right-from-square text-danger me-1"></i>Chuyển tồn</span>
                        <span class="fw-bold text-danger fs-6">${fmt(p.exportQty)} kg</span>
                    </div>
                    <div class="d-flex justify-content-between align-items-center bg-white p-3 rounded-3 border shadow-sm">
                        <span class="text-secondary small fw-bold"><i class="fa-solid fa-arrow-right-to-bracket text-success me-1"></i>Nhận về</span>
                        <span class="fw-bold text-success fs-6">${fmt(p.importQty)} kg</span>
                    </div>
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

        let badgeHtml = '';
        let cardBorder = 'border: 1px solid #cbd5e1; border-bottom: 5px solid #10b981; box-shadow: var(--shadow-raised);';
        if (g.totalRcvQty > g.totalQty && g.totalQty > 0) {
            badgeHtml = `<span class="badge bg-danger shadow position-absolute" style="top: -12px; right: -4px; font-size: 0.75rem; border: 2px solid white; z-index: 10;"><i class="fa-solid fa-triangle-exclamation me-1"></i>Dư Hàng</span>`;
            cardBorder = 'border: 1px solid #ef4444; border-bottom: 5px solid #b91c1c;';
        } else if (isCompleted) {
            badgeHtml = `<span class="badge bg-success shadow position-absolute" style="top: -12px; right: -4px; font-size: 0.75rem; border: 2px solid white; z-index: 10;"><i class="fa-solid fa-check-double me-1"></i>Đã Đủ Hàng</span>`;
            cardBorder = 'border: 1px dashed #94a3b8; border-bottom: 3px solid #cbd5e1; opacity: 0.85;';
        }

        htmlParts.push(`<div class="col-sm-6 col-md-6 col-lg-6 col-xl-4 col-xxl-3 position-relative pt-2">
            ${badgeHtml}
            <div class="card h-100 rounded-4 shadow-sm bg-white grid-card-25d" style="${cardBorder}" onclick="showIncomingDetail('${escapeJsStr(k)}')">
                <div class="card-header fw-bold py-2 px-3 d-flex justify-content-between align-items-center gap-2 border-bottom-0 rounded-top-4 bg-white">
                    <span class="text-truncate" style="font-size: 0.92rem;" title="PO: ${escapeHtml(g.po)}"><i class="fa-solid fa-file-invoice me-1 text-success"></i>${escapeHtml(g.po)}</span>
                    <span class="badge bg-white text-dark border shadow-sm flex-shrink-0" style="font-size: 0.68rem;"><i class="fa-regular fa-calendar me-1"></i>${escapeHtml(g.date)}</span>
                </div>
                <div class="card-body p-3 d-flex flex-column justify-content-between pt-0">
                    <div class="mb-3 text-secondary text-truncate mt-2" style="font-size: 0.9rem;" title="${escapeHtml(g.project)}"><i class="fa-solid fa-building me-1"></i> Dự án: <strong class="text-primary">${escapeHtml(g.project)}</strong></div>
                    <div>
                        <div class="bg-white p-3 rounded-3 border shadow-sm">
                            <div class="d-flex justify-content-between align-items-center"><span class="text-secondary small fw-bold">Yêu cầu:</span><span class="text-dark fw-bold fs-6">${fmt(g.totalQty)}</span></div>
                            <div class="d-flex justify-content-between align-items-center mt-2 pt-2 border-top"><span class="text-secondary small fw-bold">Đã về:</span><span class="text-success fw-bold fs-6">${fmt(g.totalRcvQty)}</span></div>
                        </div>
                        <div class="mt-3 text-end"><span class="badge bg-secondary">${g.count} Mã VT</span></div>
                    </div>
                </div>
            </div>
        </div>`);
    });

    document.getElementById('incomingGridView').innerHTML = htmlParts.join('') || '<div class="col-12 text-center py-5 text-muted"><i class="fa-solid fa-box-open fs-3 d-block mb-2"></i>Không có kế hoạch hàng về nào phù hợp bộ lọc.</div>';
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

        let badgeHtml = '';
        let cardBorder = 'border: 1px solid #cbd5e1; border-bottom: 5px solid #d97706; box-shadow: var(--shadow-raised);';
        if (g.totalRcvQty > g.totalQty && g.totalQty > 0) {
            badgeHtml = `<span class="badge bg-danger shadow position-absolute" style="top: -12px; right: -4px; font-size: 0.75rem; border: 2px solid white; z-index: 10;"><i class="fa-solid fa-triangle-exclamation me-1"></i>Dư Hàng</span>`;
            cardBorder = 'border: 1px solid #ef4444; border-bottom: 5px solid #b91c1c;';
        } else if (isCompleted) {
            badgeHtml = `<span class="badge bg-success shadow position-absolute" style="top: -12px; right: -4px; font-size: 0.75rem; border: 2px solid white; z-index: 10;"><i class="fa-solid fa-check-double me-1"></i>Đã Đủ Hàng</span>`;
            cardBorder = 'border: 1px dashed #94a3b8; border-bottom: 3px solid #cbd5e1; opacity: 0.85;';
        }

        htmlParts.push(`<div class="col-sm-6 col-md-4 col-lg-3 position-relative pt-2">
            ${badgeHtml}
            <div class="card h-100 rounded-4 shadow-sm grid-card-25d" style="${cardBorder}" onclick="showTransferDetail('${escapeJsStr(k)}')">
                <div class="card-header bg-white fw-bold py-3 px-3 d-flex justify-content-between align-items-center border-bottom-0 rounded-top-4">
                    <span class="text-truncate text-wrap" style="line-height: 1.2; font-size: 0.95rem;" title="Dự án: ${escapeHtml(g.project)}"><i class="fa-solid fa-building me-2 text-warning"></i> ${escapeHtml(g.project)}</span>
                </div>
                <div class="card-body p-3 bg-white d-flex flex-column justify-content-between pt-0">
                    <div class="bg-white p-3 rounded-3 border shadow-sm mt-3">
                        <div class="d-flex justify-content-between align-items-center"><span class="text-secondary small fw-bold">Yêu cầu (Tồn Block):</span><span class="text-danger fw-bold fs-6">${fmt(g.totalQty)}</span></div>
                        <div class="d-flex justify-content-between align-items-center mt-2 pt-2 border-top"><span class="text-secondary small fw-bold">Đã về:</span><span class="text-success fw-bold fs-6">${fmt(g.totalRcvQty)}</span></div>
                    </div>
                    <div class="mt-3 text-end"><span class="badge bg-secondary">${g.count} Mã VT</span></div>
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
