// ============================================================
// BẢNG NHẬT KÝ, MODAL TỒN KHO & MODAL GIAO DỊCH (PHÂN TRANG MƯỢT)
// ============================================================

let diaryRenderedCount = 0;
let invRenderedCount = 0;
let transRenderedCount = 0;

// -------------------- BẢNG NHẬT KÝ (SHEET 1) --------------------
function renderDiaryRowHtml(r) {
    const t = (r.type || "").toUpperCase();
    const badgeClass = (t.includes("NHẬP") || t.includes("ĐIỀU CHUYỂN"))
        ? 'badge-nhap'
        : (t.includes("XUẤT") ? 'badge-xuat' : 'badge bg-secondary');
    const qClass = parseFloat(r.qty) > 0 ? 'qty-pos' : (parseFloat(r.qty) < 0 ? 'qty-neg' : '');
    const displayAltQty = getCleanAltQty(r.name, r.spec, r.altQty, r.qty);

    return `<tr>
        <td><span class="badge bg-dark">${escapeHtml(r.code)}</span></td>
        <td><span class="${badgeClass}">${escapeHtml(r.type)}</span></td>
        <td class="fw-bold text-dark">${escapeHtml(r.name)}</td>
        <td><small class="text-secondary bg-light border p-1 rounded">${escapeHtml(r.spec)}</small></td>
        <td class="text-nowrap">${escapeHtml(r.date)}</td>
        <td class="text-end ${qClass}">${fmt(parseFloat(r.qty) || 0)}</td>
        <td class="text-center">${escapeHtml(r.unit)}</td>
        <td class="text-end fw-bold text-success">${fmt(displayAltQty)}</td>
        <td class="text-center">${escapeHtml(r.altUnit)}</td>
        <td class="fw-bold text-primary">${escapeHtml(r.project)}</td>
    </tr>`;
}

function updateTableView() {
    const codeFilter = document.getElementById('filterTableCode').value.toLowerCase().trim();
    const typeFilter = document.getElementById('filterTableType').value;
    const nameFilter = document.getElementById('filterTableName').value.toLowerCase().trim();
    const specFilter = document.getElementById('filterTableSpec').value.toLowerCase().trim();

    currentTableData = currentData.filter(r => {
        const matchCode = !codeFilter || (r.code && r.code.toLowerCase().includes(codeFilter));
        const matchName = !nameFilter || (r.name && r.name.toLowerCase().includes(nameFilter));
        const matchSpec = !specFilter || (r.spec && r.spec.toLowerCase().includes(specFilter));
        let matchType = true;
        if (typeFilter !== 'ALL') {
            const t = (r.type || "").toUpperCase();
            const isNhap = t.includes("NHẬP") || t.includes("NHA") || t.includes("ĐIỀU CHUYỂN");
            const isXuat = t.includes("XUẤT") || t.includes("XUA");
            if (typeFilter === 'NHAP') matchType = isNhap;
            if (typeFilter === 'XUAT') matchType = isXuat;
        }
        return matchCode && matchName && matchSpec && matchType;
    });

    document.getElementById('recordCount').innerText = currentTableData.length.toLocaleString('en-US') + ' Dòng';
    const tbody = document.getElementById('tableBody');
    const loadMoreBar = document.getElementById('diaryLoadMore');

    if (currentTableData.length === 0) {
        tbody.innerHTML = '<tr><td colspan="10" class="text-center py-5 text-muted"><i class="fa-solid fa-folder-open mb-2 fs-3 d-block"></i>Không có dữ liệu phù hợp với bộ lọc bảng.</td></tr>';
        if (loadMoreBar) loadMoreBar.style.display = 'none';
        diaryRenderedCount = 0;
        return;
    }

    const pageSize = window.APP_CONFIG.PAGE_SIZE;
    const slice = currentTableData.slice(0, pageSize);
    diaryRenderedCount = slice.length;
    tbody.innerHTML = slice.map(renderDiaryRowHtml).join('');
    updateDiaryLoadMoreBar();
}

function loadMoreDiaryRows() {
    const pageSize = window.APP_CONFIG.PAGE_SIZE;
    const next = currentTableData.slice(diaryRenderedCount, diaryRenderedCount + pageSize);
    if (next.length === 0) return;
    document.getElementById('tableBody').insertAdjacentHTML('beforeend', next.map(renderDiaryRowHtml).join(''));
    diaryRenderedCount += next.length;
    updateDiaryLoadMoreBar();
}

function updateDiaryLoadMoreBar() {
    const bar = document.getElementById('diaryLoadMore');
    const info = document.getElementById('diaryLoadMoreInfo');
    if (!bar) return;
    if (diaryRenderedCount < currentTableData.length) {
        bar.style.display = 'flex';
        if (info) info.textContent = `Đang hiển thị ${diaryRenderedCount.toLocaleString('en-US')} / ${currentTableData.length.toLocaleString('en-US')} dòng`;
    } else {
        bar.style.display = 'none';
    }
}

function resetTableFilters() {
    document.getElementById('filterTableCode').value = '';
    document.getElementById('filterTableType').value = 'ALL';
    document.getElementById('filterTableName').value = '';
    document.getElementById('filterTableSpec').value = '';
    updateTableView();
}

// -------------------- MODAL TỒN KHO --------------------
function getInvKey(r) {
    return `${r.category}|${r.code}|${r.name}|${r.batch}|${r.project}`;
}

function openInventoryModal() {
    const searchEl = document.getElementById('searchInv');
    if (searchEl) searchEl.value = '';
    ['filterInvCategory', 'filterInvBatch', 'filterInvProject'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = 'ALL';
    });
    selectedInvThick.clear();
    updateInvThickLabel();
    clearInvSelection(true);
    try {
        filterInventoryData();
    } catch (err) {
        console.error('filterInventoryData error:', err);
        showAppToast('Lỗi tải dữ liệu tồn kho: ' + err.message, 'danger');
    }
    const modalEl = document.getElementById('inventoryModal');
    if (modalEl && window.bootstrap) {
        bootstrap.Modal.getOrCreateInstance(modalEl).show();
    }
}

function updateInvCountUI() {
    const btn = document.getElementById('btnSelectedCount');
    const badge = document.getElementById('countSelectedBadge');
    if (selectedInvKeys.size > 0) {
        btn.style.display = 'inline-block';
        badge.innerText = selectedInvKeys.size;
    } else {
        btn.style.display = 'none';
    }
}

function toggleInvSel(checkbox, key) {
    if (checkbox.checked) selectedInvKeys.add(key);
    else selectedInvKeys.delete(key);
    updateInvCountUI();
    const allChecked = currentInvData.length > 0 && currentInvData.every(r => selectedInvKeys.has(getInvKey(r)));
    const selAll = document.getElementById('selectAllInv');
    if (selAll) selAll.checked = allChecked;
}

function toggleSelectAllInv(source) {
    const isChecked = source.checked;
    currentInvData.forEach(r => {
        const key = getInvKey(r);
        if (isChecked) selectedInvKeys.add(key);
        else selectedInvKeys.delete(key);
    });
    document.querySelectorAll('.inv-checkbox').forEach(cb => { cb.checked = isChecked; });
    updateInvCountUI();
}

function clearInvSelection(skipRender = false) {
    selectedInvKeys.clear();
    const selAll = document.getElementById('selectAllInv');
    if (selAll) selAll.checked = false;
    updateInvCountUI();
    if (!skipRender) filterInventoryData();
}

function toggleInvThick(cb) {
    if (cb.checked) selectedInvThick.add(cb.value);
    else selectedInvThick.delete(cb.value);
    updateInvThickLabel();
    filterInventoryData('THICK');
}

function toggleAllInvThick(source) {
    const isChecked = source.checked;
    document.querySelectorAll('.chk-thick-inv').forEach(cb => {
        cb.checked = isChecked;
        if (isChecked) selectedInvThick.add(cb.value);
        else selectedInvThick.delete(cb.value);
    });
    updateInvThickLabel();
    filterInventoryData('THICK');
}

function updateInvThickLabel() {
    const btn = document.getElementById('btnInvThick');
    if (!btn) return;
    btn.innerHTML = selectedInvThick.size === 0 ? '-- Tất cả --' : `Đã chọn (${selectedInvThick.size})`;
}

function renderInvRowHtml(r) {
    const key = getInvKey(r);
    const isChecked = selectedInvKeys.has(key) ? 'checked' : '';
    const displayAltQty = getCleanAltQty(r.name, r.batch, r.altQty, r.qty);
    const plantCode = r.plant ? String(r.plant).substring(0, 4) : "";
    const note = plantCode.startsWith("10") ? "Chuyển tồn Plant" : "";

    return `<tr>
        <td class="text-center align-middle"><input class="form-check-input border-secondary shadow-sm inv-checkbox" type="checkbox" style="width:1.2rem; height:1.2rem; cursor:pointer;" onchange="toggleInvSel(this, '${escapeJsStr(key)}')" value="${escapeHtml(key)}" ${isChecked}></td>
        <td class="text-center align-middle"><span class="badge bg-success">${escapeHtml(r.category || 'N/A')}</span></td>
        <td class="text-center align-middle"><span class="badge bg-secondary fs-6">${escapeHtml(r.code)}</span></td>
        <td class="fw-bold text-primary align-middle">${escapeHtml(r.name)}</td>
        <td class="text-center align-middle"><small class="fw-bold text-dark border p-1 rounded bg-light">${escapeHtml(r.batch || 'N/A')}</small></td>
        <td class="text-center fw-bold text-danger fs-6 align-middle">${fmt(r.qty)}</td>
        <td class="text-center align-middle">${escapeHtml(r.unit || 'KG')}</td>
        <td class="text-center fw-bold text-success fs-6 align-middle">${fmt(displayAltQty)}</td>
        <td class="text-center align-middle">${escapeHtml(r.altUnit || 'Tấm')}</td>
        <td class="text-center fw-bold text-secondary align-middle">${escapeHtml(plantCode)}</td>
        <td class="text-center align-middle"><span class="text-danger small fw-bold">${note}</span></td>
        <td class="text-center fw-bold text-dark align-middle">${escapeHtml(r.project)}</td>
    </tr>`;
}

function filterInventoryData(source = 'OTHER') {
    if (window._updatingSelect2) return;
    const searchText = document.getElementById('searchInv').value.toLowerCase().trim();
    const catFilter = document.getElementById('filterInvCategory').value;
    const batchFilter = document.getElementById('filterInvBatch').value;
    const projFilter = document.getElementById('filterInvProject').value;
    const pSelected = document.getElementById('projectFilter').value;

    const baseData = rawInvData.filter(item => {
        if (!isMatchSteelType(item)) return false;
        const matchProj = (pSelected === 'ALL' || item.project === pSelected);
        const matchText = !searchText ||
            (item.code && item.code.toLowerCase().includes(searchText)) ||
            (item.name && item.name.toLowerCase().includes(searchText));
        return matchProj && matchText;
    });

    const checkCat = (item) => catFilter === 'ALL' || item.category === catFilter;
    const checkBatch = (item) => batchFilter === 'ALL' || item.batch === batchFilter;
    const checkProj = (item) => projFilter === 'ALL' || item.project === projFilter;
    const checkThick = (item) => selectedInvThick.size === 0 || selectedInvThick.has(extractThickness(item.name));

    const catOptions = new Set();
    baseData.forEach(item => { if (checkBatch(item) && checkProj(item) && checkThick(item) && item.category) catOptions.add(item.category); });
    updateSelect2Options('filterInvCategory', catOptions, catFilter, '#inventoryModal');

    const batchOptions = new Set();
    baseData.forEach(item => { if (checkCat(item) && checkProj(item) && checkThick(item) && item.batch) batchOptions.add(item.batch); });
    updateSelect2Options('filterInvBatch', batchOptions, batchFilter, '#inventoryModal');

    const projOptions = new Set();
    baseData.forEach(item => { if (checkCat(item) && checkBatch(item) && checkThick(item) && item.project) projOptions.add(item.project); });
    updateSelect2Options('filterInvProject', projOptions, projFilter, '#inventoryModal');

    if (source !== 'THICK') {
        const thickOptions = new Set();
        baseData.forEach(item => {
            if (checkCat(item) && checkBatch(item) && checkProj(item)) {
                const t = extractThickness(item.name);
                if (t) thickOptions.add(t);
            }
        });
        const thickArr = Array.from(thickOptions).sort((a, b) => parseFloat(a) - parseFloat(b));
        const menuInvThick = document.getElementById('menuInvThick');
        let thickHtml = `<li><div class="form-check custom-check px-3 py-2 border-bottom bg-light"><input class="form-check-input border-secondary shadow-sm" type="checkbox" id="chk-thick-inv-all" onchange="toggleAllInvThick(this)"><label class="form-check-label w-100 fw-bold text-danger" style="cursor:pointer;" for="chk-thick-inv-all"><i class="fa-solid fa-check-double me-1"></i>Chọn / Bỏ chọn Tất cả</label></div></li>`;
        thickArr.forEach(t => {
            const isChecked = selectedInvThick.has(t) ? 'checked' : '';
            thickHtml += `<li><div class="form-check custom-check px-4 py-2 border-bottom"><input class="form-check-input shadow-sm chk-thick-inv border-warning" type="checkbox" value="${t}" id="chk-thick-inv-${t}" onchange="toggleInvThick(this)" ${isChecked}><label class="form-check-label w-100 text-dark fw-bold" style="cursor:pointer;" for="chk-thick-inv-${t}">${t}</label></div></li>`;
        });
        menuInvThick.innerHTML = thickHtml;
        updateInvThickLabel();
    }

    currentInvData = baseData.filter(item => checkCat(item) && checkBatch(item) && checkProj(item) && checkThick(item));
    const tQty = currentInvData.reduce((acc, r) => acc + (r.qty || 0), 0);

    const tbody = document.getElementById('invTableBody');
    if (currentInvData.length === 0) {
        tbody.innerHTML = `<tr><td colspan="12" class="text-center py-5"><h5 class="text-muted"><i class="fa-solid fa-box-open me-2"></i>Không có dữ liệu.</h5></td></tr>`;
        invRenderedCount = 0;
    } else {
        const slice = currentInvData.slice(0, window.APP_CONFIG.PAGE_SIZE);
        invRenderedCount = slice.length;
        tbody.innerHTML = slice.map(renderInvRowHtml).join('');
    }
    updateInvLoadMoreBar();

    document.getElementById('invRecordCount').innerHTML = `Đang hiện: <strong class="text-primary">${currentInvData.length.toLocaleString('en-US')}</strong> dòng | Tổng tồn: <strong class="text-danger">${fmt(tQty)}</strong> KG`;
    const allChecked = currentInvData.length > 0 && currentInvData.every(r => selectedInvKeys.has(getInvKey(r)));
    const selAll = document.getElementById('selectAllInv');
    if (selAll) selAll.checked = allChecked;
}

function loadMoreInvRows() {
    const next = currentInvData.slice(invRenderedCount, invRenderedCount + window.APP_CONFIG.PAGE_SIZE);
    if (next.length === 0) return;
    document.getElementById('invTableBody').insertAdjacentHTML('beforeend', next.map(renderInvRowHtml).join(''));
    invRenderedCount += next.length;
    updateInvLoadMoreBar();
}

function updateInvLoadMoreBar() {
    const bar = document.getElementById('invLoadMore');
    const info = document.getElementById('invLoadMoreInfo');
    if (!bar) return;
    if (invRenderedCount < currentInvData.length) {
        bar.style.display = 'flex';
        if (info) info.textContent = `Đang hiển thị ${invRenderedCount} / ${currentInvData.length} dòng`;
    } else {
        bar.style.display = 'none';
    }
}

// -------------------- MODAL GIAO DỊCH --------------------
function getTransKey(r) {
    return `${r.date || ''}|${r.code}|${r.name}|${r.spec || ''}|${r.type || ''}|${r.qty}|${r.project}`;
}

function updateTransCountUI() {
    const btn = document.getElementById('btnTransSelectedCount');
    const badge = document.getElementById('countTransSelectedBadge');
    if (selectedTransKeys.size > 0) {
        btn.style.display = 'inline-block';
        badge.innerText = selectedTransKeys.size;
    } else {
        btn.style.display = 'none';
    }
}

function toggleTransSel(checkbox, key) {
    if (checkbox.checked) selectedTransKeys.add(key);
    else selectedTransKeys.delete(key);
    updateTransCountUI();
    const allChecked = currentTransDetailData.length > 0 && currentTransDetailData.every(r => selectedTransKeys.has(getTransKey(r)));
    const selAll = document.getElementById('selectAllTrans');
    if (selAll) selAll.checked = allChecked;
}

function toggleSelectAllTrans(source) {
    const isChecked = source.checked;
    currentTransDetailData.forEach(r => {
        const key = getTransKey(r);
        if (isChecked) selectedTransKeys.add(key);
        else selectedTransKeys.delete(key);
    });
    document.querySelectorAll('.trans-checkbox').forEach(cb => { cb.checked = isChecked; });
    updateTransCountUI();
}

function clearTransSelection(skipRender = false) {
    selectedTransKeys.clear();
    const selAll = document.getElementById('selectAllTrans');
    if (selAll) selAll.checked = false;
    updateTransCountUI();
    if (!skipRender) filterTransactionData();
}

function toggleTransThick(cb) {
    if (cb.checked) selectedTransThick.add(cb.value);
    else selectedTransThick.delete(cb.value);
    updateTransThickLabel();
    filterTransactionData('THICK');
}

function toggleAllTransThick(source) {
    const isChecked = source.checked;
    document.querySelectorAll('.chk-thick-trans').forEach(cb => {
        cb.checked = isChecked;
        if (isChecked) selectedTransThick.add(cb.value);
        else selectedTransThick.delete(cb.value);
    });
    updateTransThickLabel();
    filterTransactionData('THICK');
}

function updateTransThickLabel() {
    const btn = document.getElementById('btnTransThick');
    if (!btn) return;
    btn.innerHTML = selectedTransThick.size === 0 ? '-- Tất cả --' : `Đã chọn (${selectedTransThick.size})`;
}

function generateDerivedNhapData() {
    const map = {};
    const pSelected = document.getElementById('projectFilter').value;
    rawInvData.forEach(r => {
        if (!isMatchSteelType(r)) return;
        if (pSelected !== 'ALL' && r.project !== pSelected) return;
        const key = `${r.code}|${r.name}|${r.batch}|${r.project}`;
        if (!map[key]) map[key] = { code: r.code, name: r.name, spec: r.batch, unit: r.unit || 'KG', altUnit: r.altUnit || 'Tấm', project: r.project, ton: 0, xuat: 0, altTon: 0, altXuat: 0 };
        map[key].ton += r.qty;
        map[key].altTon += (r.altQty || 0);
    });
    currentData.forEach(r => {
        const logic = getTransactionLogic(r.qty, r.type);
        if (logic.out > 0) {
            const key = `${r.code}|${r.name}|${r.spec}|${r.project}`;
            if (!map[key]) map[key] = { code: r.code, name: r.name, spec: r.spec, unit: r.unit || 'KG', altUnit: r.altUnit || 'Tấm', project: r.project, ton: 0, xuat: 0, altTon: 0, altXuat: 0 };
            map[key].xuat += logic.out;
            map[key].altXuat += (Math.abs(r.altQty) || 0);
        }
    });
    const res = [];
    for (const k in map) {
        const item = map[k];
        const nhap = item.ton + item.xuat;
        const altNhap = item.altTon + item.altXuat;
        if (nhap > 0) res.push({ code: item.code, name: item.name, spec: item.spec, qty: nhap, unit: item.unit, altQty: altNhap, altUnit: item.altUnit, project: item.project });
    }
    return res;
}

function openTransactionModal(type) {
    currentTransType = type;
    const searchEl = document.getElementById('searchTrans');
    if (searchEl) searchEl.value = '';
    ['filterTransSpec', 'filterTransProject'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = 'ALL';
    });
    selectedTransThick.clear();
    updateTransThickLabel();
    clearTransSelection(true);
    const header = document.getElementById('transModalHeader');
    const title = document.getElementById('transModalLabel');
    const dateMode = document.getElementById('dateMode').value;

    if (type === 'NHAP') {
        header.style.background = "linear-gradient(135deg, #10b981, #059669)";
        if (dateMode === 'all' || !hasActiveDateSelection()) {
            title.innerHTML = '<i class="fa-solid fa-arrow-right-to-bracket me-2"></i> TỔNG HỢP NHẬP (TỒN + XUẤT)';
            rawTransDetailData = generateDerivedNhapData();
        } else {
            title.innerHTML = '<i class="fa-solid fa-arrow-right-to-bracket me-2"></i> NHẬT KÝ THÉP NHẬP (TRONG KỲ)';
            rawTransDetailData = currentData.filter(r => getTransactionLogic(r.qty, r.type).in > 0).map(r => ({
                date: r.date, code: r.code, name: r.name, spec: r.spec, qty: Math.abs(r.qty),
                unit: r.unit, altQty: Math.abs(r.altQty || 0), altUnit: r.altUnit, project: r.project, type: r.type
            }));
        }
    } else {
        header.style.background = "linear-gradient(135deg, #e53e3e, #c53030)";
        title.innerHTML = '<i class="fa-solid fa-arrow-right-from-bracket me-2"></i> BẢNG NHẬT KÝ THÉP XUẤT';
        rawTransDetailData = currentData.filter(r => getTransactionLogic(r.qty, r.type).out > 0).map(r => ({
            date: r.date, code: r.code, name: r.name, spec: r.spec, qty: Math.abs(r.qty),
            unit: r.unit, altQty: Math.abs(r.altQty || 0), altUnit: r.altUnit, project: r.project, type: r.type
        }));
    }
    try {
        filterTransactionData();
    } catch (err) {
        console.error('filterTransactionData error:', err);
        showAppToast('Lỗi tải dữ liệu giao dịch: ' + err.message, 'danger');
    }
    const modalEl = document.getElementById('transactionModal');
    if (modalEl && window.bootstrap) {
        bootstrap.Modal.getOrCreateInstance(modalEl).show();
    }
}

function renderTransRowHtml(r, dateMode) {
    const key = getTransKey(r);
    const isChecked = selectedTransKeys.has(key) ? 'checked' : '';
    const displayAltQty = getCleanAltQty(r.name, r.spec, r.altQty, r.qty);

    if (currentTransType === 'NHAP') {
        if (dateMode === 'all') {
            return `<tr>
                <td class="text-center align-middle"><input class="form-check-input border-secondary shadow-sm trans-checkbox" type="checkbox" style="width:1.2rem; height:1.2rem; cursor:pointer;" onchange="toggleTransSel(this, '${escapeJsStr(key)}')" value="${escapeHtml(key)}" ${isChecked}></td>
                <td class="text-center align-middle"><span class="badge bg-secondary">${escapeHtml(r.code)}</span></td>
                <td class="fw-bold text-primary align-middle text-center">${escapeHtml(r.name)}</td>
                <td class="text-center align-middle"><small class="fw-bold bg-light border p-1 rounded">${escapeHtml(r.spec || 'N/A')}</small></td>
                <td class="text-center fw-bold text-success fs-6 align-middle">${fmt(r.qty)}</td>
                <td class="text-center align-middle">${escapeHtml(r.unit || 'KG')}</td>
                <td class="text-center fw-bold text-warning fs-6 align-middle">${fmt(displayAltQty)}</td>
                <td class="text-center align-middle">${escapeHtml(r.altUnit || 'Tấm')}</td>
                <td class="fw-bold text-dark text-center align-middle">${escapeHtml(r.project)}</td>
            </tr>`;
        }
        return `<tr>
            <td class="text-center align-middle"><input class="form-check-input border-secondary shadow-sm trans-checkbox" type="checkbox" style="width:1.2rem; height:1.2rem; cursor:pointer;" onchange="toggleTransSel(this, '${escapeJsStr(key)}')" value="${escapeHtml(key)}" ${isChecked}></td>
            <td class="text-center align-middle text-nowrap">${escapeHtml(r.date)}</td>
            <td class="text-center align-middle"><span class="badge bg-secondary">${escapeHtml(r.code)}</span></td>
            <td class="fw-bold text-primary align-middle text-center">${escapeHtml(r.name)}</td>
            <td class="text-center align-middle"><small class="fw-bold bg-light border p-1 rounded">${escapeHtml(r.spec || 'N/A')}</small></td>
            <td class="text-center fw-bold text-success fs-6 align-middle">${fmt(r.qty)}</td>
            <td class="text-center align-middle">${escapeHtml(r.unit || 'KG')}</td>
            <td class="text-center fw-bold text-warning fs-6 align-middle">${fmt(displayAltQty)}</td>
            <td class="text-center align-middle">${escapeHtml(r.altUnit || 'Tấm')}</td>
            <td class="fw-bold text-dark text-center align-middle">${escapeHtml(r.project)}</td>
        </tr>`;
    }
    return `<tr>
        <td class="text-center align-middle"><input class="form-check-input border-secondary shadow-sm trans-checkbox" type="checkbox" style="width:1.2rem; height:1.2rem; cursor:pointer;" onchange="toggleTransSel(this, '${escapeJsStr(key)}')" value="${escapeHtml(key)}" ${isChecked}></td>
        <td class="text-center align-middle text-nowrap">${escapeHtml(r.date)}</td>
        <td class="text-center align-middle"><span class="badge bg-secondary">${escapeHtml(r.code)}</span></td>
        <td class="fw-bold text-primary align-middle text-center">${escapeHtml(r.name)}</td>
        <td class="text-center align-middle"><small class="fw-bold bg-light border p-1 rounded">${escapeHtml(r.spec || 'N/A')}</small></td>
        <td class="text-center align-middle fw-bold text-danger" style="font-size: 0.8rem;">${escapeHtml(r.type || '')}</td>
        <td class="text-center fw-bold text-danger fs-6 align-middle">${fmt(r.qty)}</td>
        <td class="text-center align-middle">${escapeHtml(r.unit || 'KG')}</td>
        <td class="text-center fw-bold text-warning fs-6 align-middle">${fmt(displayAltQty)}</td>
        <td class="text-center align-middle">${escapeHtml(r.altUnit || 'Tấm')}</td>
        <td class="fw-bold text-dark text-center align-middle">${escapeHtml(r.project)}</td>
    </tr>`;
}

function filterTransactionData(source = 'OTHER') {
    if (window._updatingSelect2) return;
    const searchText = document.getElementById('searchTrans').value.toLowerCase().trim();
    const projFilter = document.getElementById('filterTransProject').value;
    const specFilter = document.getElementById('filterTransSpec').value;

    const baseData = rawTransDetailData.filter(item =>
        !searchText ||
        (item.code && item.code.toLowerCase().includes(searchText)) ||
        (item.name && item.name.toLowerCase().includes(searchText))
    );

    const checkProj = (item) => projFilter === 'ALL' || item.project === projFilter;
    const checkSpec = (item) => specFilter === 'ALL' || item.spec === specFilter;
    const checkThick = (item) => selectedTransThick.size === 0 || selectedTransThick.has(extractThickness(item.name));

    const projOptions = new Set();
    baseData.forEach(item => { if (checkSpec(item) && checkThick(item) && item.project) projOptions.add(item.project); });
    updateSelect2Options('filterTransProject', projOptions, projFilter, '#transactionModal');

    const specOptions = new Set();
    baseData.forEach(item => { if (checkProj(item) && checkThick(item) && item.spec) specOptions.add(item.spec); });
    updateSelect2Options('filterTransSpec', specOptions, specFilter, '#transactionModal');

    if (source !== 'THICK') {
        const thickOptions = new Set();
        baseData.forEach(item => {
            if (checkProj(item) && checkSpec(item)) {
                const t = extractThickness(item.name);
                if (t) thickOptions.add(t);
            }
        });
        const thickArr = Array.from(thickOptions).sort((a, b) => parseFloat(a) - parseFloat(b));
        const menuTransThick = document.getElementById('menuTransThick');
        let thickHtml = `<li><div class="form-check custom-check px-3 py-2 border-bottom bg-light"><input class="form-check-input border-secondary shadow-sm" type="checkbox" id="chk-thick-trans-all" onchange="toggleAllTransThick(this)"><label class="form-check-label w-100 fw-bold text-danger" style="cursor:pointer;" for="chk-thick-trans-all"><i class="fa-solid fa-check-double me-1"></i>Chọn / Bỏ chọn Tất cả</label></div></li>`;
        thickArr.forEach(t => {
            const isChecked = selectedTransThick.has(t) ? 'checked' : '';
            thickHtml += `<li><div class="form-check custom-check px-4 py-2 border-bottom"><input class="form-check-input shadow-sm chk-thick-trans border-warning" type="checkbox" value="${t}" id="chk-thick-trans-${t}" onchange="toggleTransThick(this)" ${isChecked}><label class="form-check-label w-100 text-dark fw-bold" style="cursor:pointer;" for="chk-thick-trans-${t}">${t}</label></div></li>`;
        });
        menuTransThick.innerHTML = thickHtml;
        updateTransThickLabel();
    }

    currentTransDetailData = baseData.filter(item => checkProj(item) && checkSpec(item) && checkThick(item));
    const totalQty = currentTransDetailData.reduce((acc, r) => acc + (r.qty || 0), 0);

    const tbody = document.getElementById('transTableBody');
    const thead = document.getElementById('transTableHead');
    const dateMode = document.getElementById('dateMode').value;
    const chkHead = `<th class="text-center" style="width: 40px;"><input class="form-check-input border-secondary shadow-sm" type="checkbox" id="selectAllTrans" onchange="toggleSelectAllTrans(this)" title="Chọn/Bỏ chọn tất cả"></th>`;

    if (currentTransType === 'NHAP') {
        thead.innerHTML = (dateMode === 'all')
            ? `<tr>${chkHead}<th class="text-center">Mã VT</th><th>Tên Vật Tư</th><th class="text-center">Quy Cách</th><th class="text-center">K.Lượng Nhập</th><th class="text-center">ĐVT</th><th class="text-center">S.Lượng</th><th class="text-center">ĐVT2</th><th class="text-center">Dự Án</th></tr>`
            : `<tr>${chkHead}<th class="text-center">Ngày</th><th class="text-center">Mã VT</th><th class="text-center">Tên Vật Tư</th><th class="text-center">Quy Cách</th><th class="text-center">K.Lượng Nhập</th><th class="text-center">ĐVT</th><th class="text-center">S.Lượng</th><th class="text-center">ĐVT2</th><th class="text-center">Dự Án</th></tr>`;
    } else {
        thead.innerHTML = `<tr>${chkHead}<th class="text-center">Ngày</th><th class="text-center">Mã VT</th><th class="text-center">Tên Vật Tư</th><th class="text-center">Quy Cách</th><th class="text-center text-warning">Bộ Phận Nhận (C)</th><th class="text-center">K.Lượng Xuất</th><th class="text-center">ĐVT</th><th class="text-center">S.Lượng</th><th class="text-center">ĐVT2</th><th class="text-center">Dự Án</th></tr>`;
    }

    if (currentTransDetailData.length === 0) {
        tbody.innerHTML = `<tr><td colspan="11" class="text-center py-4 text-muted">Không có dữ liệu.</td></tr>`;
        transRenderedCount = 0;
    } else {
        const slice = currentTransDetailData.slice(0, window.APP_CONFIG.PAGE_SIZE);
        transRenderedCount = slice.length;
        tbody.innerHTML = slice.map(r => renderTransRowHtml(r, dateMode)).join('');
    }
    updateTransLoadMoreBar();

    document.getElementById('transRecordCount').innerHTML = `Đang hiện: <strong>${currentTransDetailData.length.toLocaleString('en-US')}</strong> dòng | Tổng: <strong class="${currentTransType === 'XUAT' ? 'text-danger' : 'text-success'}">${fmt(totalQty)}</strong> KG`;
    const allChecked = currentTransDetailData.length > 0 && currentTransDetailData.every(r => selectedTransKeys.has(getTransKey(r)));
    const selAll = document.getElementById('selectAllTrans');
    if (selAll) selAll.checked = allChecked;
}

function loadMoreTransRows() {
    const dateMode = document.getElementById('dateMode').value;
    const next = currentTransDetailData.slice(transRenderedCount, transRenderedCount + window.APP_CONFIG.PAGE_SIZE);
    if (next.length === 0) return;
    document.getElementById('transTableBody').insertAdjacentHTML('beforeend', next.map(r => renderTransRowHtml(r, dateMode)).join(''));
    transRenderedCount += next.length;
    updateTransLoadMoreBar();
}

function updateTransLoadMoreBar() {
    const bar = document.getElementById('transLoadMore');
    const info = document.getElementById('transLoadMoreInfo');
    if (!bar) return;
    if (transRenderedCount < currentTransDetailData.length) {
        bar.style.display = 'flex';
        if (info) info.textContent = `Đang hiển thị ${transRenderedCount} / ${currentTransDetailData.length} dòng`;
    } else {
        bar.style.display = 'none';
    }
}
