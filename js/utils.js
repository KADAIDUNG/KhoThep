// ============================================================
// TIỆN ÍCH CHUNG, CHUẨN HÓA DỮ LIỆU & TỐI ƯU HIỆU NĂNG
// ============================================================

function debounce(fn, wait = window.APP_CONFIG.DEBOUNCE_MS) {
    let timer = null;
    return function (...args) {
        clearTimeout(timer);
        timer = setTimeout(() => fn.apply(this, args), wait);
    };
}

function fmt(n) {
    const num = parseFloat(n) || 0;
    return Number(num.toFixed(2)).toLocaleString('en-US');
}

function escapeHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function escapeJsStr(str) {
    return String(str ?? '').replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/"/g, '&quot;');
}

function showAppToast(msg, variant = "warning") {
    const container = document.getElementById('appToastContainer');
    if (!container) return;
    const palette = {
        success: { border: '#10b981', icon: 'fa-circle-check text-emerald' },
        danger:  { border: '#f43f5e', icon: 'fa-triangle-exclamation text-rose' },
        warning: { border: '#f59e0b', icon: 'fa-circle-exclamation text-amber' },
        info:    { border: '#38bdf8', icon: 'fa-circle-info text-sky' }
    }[variant] || { border: '#38bdf8', icon: 'fa-circle-info text-sky' };

    const el = document.createElement('div');
    el.style.cssText = `background:var(--os-modal-bg); color:var(--os-text); border:1px solid var(--os-border-strong); border-left:4px solid ${palette.border}; border-radius:12px; padding:10px 14px; margin-bottom:8px; font-size:0.82rem; font-weight:700; box-shadow:var(--os-shadow-float); display:flex; align-items:center; gap:9px; max-width:380px;`;
    el.innerHTML = `<i class="fa-solid ${palette.icon}"></i><span>${msg}</span>`;
    container.appendChild(el);
    setTimeout(() => { el.remove(); }, 3400);
}

function setTopLoading(active) {
    const bar = document.getElementById('topLoadingBar');
    if (!bar) return;
    if (active) {
        bar.classList.remove('done');
        bar.classList.add('active');
    } else {
        bar.classList.remove('active');
        bar.classList.add('done');
        setTimeout(() => bar.classList.remove('done'), 400);
    }
}

function updateConnectionBadge(mode, text, sub) {
    const dot = document.getElementById('connStatusDot');
    const txt = document.getElementById('connStatusText');
    const subEl = document.getElementById('connStatusSub');
    if (dot) dot.className = `status-dot ${mode}`;
    if (txt) txt.textContent = text;
    if (subEl) subEl.textContent = sub;
}

// Quản lý Flatpickr singleton tránh rò rỉ bộ nhớ
const _flatpickrInstances = {};
function ensureFlatpickr(selector, options) {
    if (typeof flatpickr === 'undefined') return null;
    if (_flatpickrInstances[selector]) {
        return _flatpickrInstances[selector];
    }
    const el = document.querySelector(selector);
    if (!el) return null;
    _flatpickrInstances[selector] = flatpickr(el, options);
    return _flatpickrInstances[selector];
}

// Cập nhật options cho Select2 mà KHÔNG destroy/init lại mỗi lần gõ phím
function updateSelect2Options(selectId, optionsArr, currentVal, dropdownParentSelector) {
    const el = document.getElementById(selectId);
    if (!el) return;

    const sorted = Array.from(optionsArr).sort();
    const sig = sorted.join('\x01');
    const prevSig = el.dataset.optSig || '';

    if (sig !== prevSig) {
        el.dataset.optSig = sig;
        let html = '<option value="ALL">-- Tất cả --</option>';
        for (let i = 0; i < sorted.length; i++) {
            const v = escapeHtml(sorted[i]);
            html += `<option value="${v}">${v}</option>`;
        }
        el.innerHTML = html;
    }

    const nextVal = optionsArr.has(currentVal) ? currentVal : 'ALL';
    if (el.value !== nextVal) {
        el.value = nextVal;
    }

    if (window.jQuery && $.fn.select2) {
        const $el = $(el);
        window._updatingSelect2 = true;
        try {
            if (!$el.hasClass('select2-hidden-accessible')) {
                const cfg = dropdownParentSelector ? { dropdownParent: $(dropdownParentSelector), width: '100%' } : { width: '100%' };
                $el.select2(cfg).on('select2:select', function () {
                    this.dispatchEvent(new Event('change'));
                });
            } else {
                $el.trigger('change.select2');
            }
        } finally {
            window._updatingSelect2 = false;
        }
    }
}

function parseDateObj(dStr) {
    if (!dStr) return null;
    const parts = String(dStr).split(/[-/.]/);
    if (parts.length === 3) {
        let m = parseInt(parts[0], 10) - 1;
        let d = parseInt(parts[1], 10);
        let y = parseInt(parts[2], 10);
        if (y < 1000) {
            y = parseInt(parts[0], 10);
            m = parseInt(parts[1], 10) - 1;
            d = parseInt(parts[2], 10);
        } else if (m > 11) {
            const temp = m;
            m = d - 1;
            d = temp + 1;
        }
        return new Date(y, m, d);
    }
    return null;
}

function getTransactionLogic(qty, typeStr) {
    const q = parseFloat(qty) || 0;
    const t = (typeStr || "").toUpperCase();
    let inQty = 0;
    let outQty = 0;
    if (q > 0 && (t.includes("NHẬP") || t.includes("NHA") || t.includes("ĐIỀU CHUYỂN"))) inQty = q;
    else if (q < 0 && (t.includes("XUẤT") || t.includes("XUA"))) outQty = Math.abs(q);
    return { in: inQty, out: outQty };
}

function extractThickness(nameStr) {
    if (!nameStr) return null;
    const str = nameStr.toLowerCase();
    if (str.includes('tấm') || str.includes('plate') || str.includes('tam')) {
        const match = str.match(/(\d+(?:\.\d+)?)\s*mm/i);
        return match ? parseFloat(match[1]) + 'mm' : null;
    }
    return null;
}

function calculatePlatesFallback(nameStr, specStr, weightKg) {
    const w = parseFloat(weightKg) || 0;
    if (w <= 0 || !nameStr || !specStr) return 0;

    const str = nameStr.toLowerCase();
    let t = 0;
    if (str.includes('tấm') || str.includes('tam') || str.includes('plate')) {
        const match = str.match(/(\d+(?:\.\d+)?)\s*(mm|ly)/i);
        if (match) t = parseFloat(match[1]);
    }
    if (t <= 0) return 0;

    const matchSpec = specStr.toUpperCase().match(/([\d.]+)\s*X\s*([\d.]+)/);
    if (!matchSpec) return 0;

    let w_m = parseFloat(matchSpec[1]);
    let l_m = parseFloat(matchSpec[2]);
    if (w_m > 100) w_m = w_m / 1000;
    if (l_m > 100) l_m = l_m / 1000;

    if (w_m > 0 && l_m > 0) {
        const weightPerPlate = t * w_m * l_m * 7.85;
        return Math.round(w / weightPerPlate);
    }
    return 0;
}

function getCleanAltQty(nameStr, specStr, originalAltQty, weightKg) {
    const altQ = parseFloat(originalAltQty) || 0;
    const spec = (specStr || "").toUpperCase();
    const name = (nameStr || "").toLowerCase();

    if (spec === "CHUNG" || spec === "") return 0;

    if (name.includes("k.gửi") || name.includes("k.gui")) {
        if (altQ === 0 || Math.abs(altQ) === Math.abs(parseFloat(weightKg))) {
            return calculatePlatesFallback(nameStr, specStr, Math.abs(weightKg));
        }
    }
    return altQ;
}

function isMatchSteelType(item) {
    if (globalSteelType === 'ALL') return true;
    const cat = (item.category || item.zmm07 || "").toLowerCase();
    const name = (item.name || "").toLowerCase();

    if (globalSteelType === 'TAM') {
        return cat.includes('10000') || cat.includes('tấm') || name.includes('tấm') || name.includes('plate');
    }
    if (globalSteelType === 'HINH') {
        return cat.includes('1001') ||
            cat.includes('hình') || cat.includes('tổ hợp') ||
            name.includes('hình') || name.includes('hộp') ||
            name.includes('đặc') || name.includes('ống') ||
            name.includes('ray') || name.includes('tổ hợp') ||
            name.includes('i/h') || name.includes('l/v') || name.includes('u/c') || name.includes('rail');
    }
    return true;
}

function normalizeProjectName(name) {
    if (!name) return "";
    let n = name.toString().normalize("NFC").replace(/\s+/g, " ").trim().toUpperCase();
    if (/\b(DG|VT|NS)\s+/.test(n)) {
        n = n.replace(/^.*?\b(DG|VT|NS)\s+/, "DA ");
    } else if (/^(TN|XK)\s+/.test(n)) {
        n = "DA " + n;
    }
    return n;
}

function roundQty(val, decimals = 3) {
    const f = Math.pow(10, decimals);
    return Math.round((parseFloat(val) || 0) * f) / f;
}

// Tính toán chuẩn thống nhất cho 1 dòng Tiến Độ (dùng chung cho Badge, Grid, Detail và Tab Cấp Dư)
function getProgressItemMetrics(item) {
    const manualPcs = (item.manualQty !== null && item.manualQty !== undefined && item.manualQty > 0) ? parseFloat(item.manualQty) : null;
    const isAltUnitKG = (item.altUnit || '').toUpperCase().trim() === 'KG';
    const hasConversion = (item.hsqd > 0) && !isAltUnitKG;
    const baseKg = hasConversion ? (item.qty * item.hsqd) : (item.qtyKG > 0 ? item.qtyKG : item.qty);
    const basePcs = hasConversion ? item.qty : 0;
    const reqPcs = manualPcs !== null ? manualPcs : basePcs;
    const maxInputQty = reqPcs > 0 ? reqPcs : baseKg;
    const inputUnit = reqPcs > 0 ? (isAltUnitKG ? 'Tấm' : (item.altUnit || 'Tấm')) : 'KG';
    const progQty = parseFloat(item.progQty) || 0;
    const overQty = (progQty > maxInputQty && maxInputQty > 0) ? roundQty(progQty - maxInputQty, 3) : 0;
    const isOver = overQty > 0;
    const isMissing = (progQty < maxInputQty && maxInputQty > 0);
    return { manualPcs, isAltUnitKG, hasConversion, baseKg, basePcs, reqPcs, maxInputQty, inputUnit, progQty, overQty, isOver, isMissing };
}

function normalizeAllProjects() {
    rawTransData.forEach(r => { r.project = normalizeProjectName(r.project); });
    rawInvData.forEach(r => { r.project = normalizeProjectName(r.project); });
    rawProgressData.forEach(r => { r.project = normalizeProjectName(r.project); });
    rawImportPlanData.forEach(r => { r.project = normalizeProjectName(r.project); });
    rawIncomingData.forEach(r => { r.project = normalizeProjectName(r.project); });
    rawTransferData.forEach(r => { r.project = normalizeProjectName(r.project); });
    rawActualInvData.forEach(r => { r.project = normalizeProjectName(r.project); });
    masterItemsData.forEach(r => { r.project = normalizeProjectName(r.project); });
    rawZ93Data.forEach(r => {
        r.project = normalizeProjectName(r.project);
        if (r.partnerProject) r.partnerProject = normalizeProjectName(r.partnerProject);
    });
}
