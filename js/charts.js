// ==========================================================================
// DDC STEEL·OS — EXECUTIVE DATA VISUALIZATIONS & INTERACTIVE LEADERBOARD
// ==========================================================================

window._projectChartLimit = 12;
window._lastChartPayload = null;

function getChartThemeTokens() {
    const isLight = document.documentElement.getAttribute('data-theme') !== 'dark';
    return {
        isLight,
        textPrimary: isLight ? '#0f172a' : '#f1f5f9',
        textSecondary: isLight ? '#475569' : '#94a3b8',
        gridColor: isLight ? 'rgba(234, 88, 12, 0.07)' : 'rgba(249, 115, 22, 0.10)',
        tooltipBg: isLight ? 'rgba(15, 23, 42, 0.95)' : 'rgba(14, 17, 26, 0.96)',
        tooltipBorder: isLight ? 'rgba(249, 115, 22, 0.4)' : 'rgba(249, 115, 22, 0.45)',
        donutBorder: isLight ? '#ffffff' : '#121621',
        trendLine: isLight ? '#9a3412' : '#fdba74'
    };
}

function createHorizGradient(ctx, cStart, cEnd) {
    const g = ctx.createLinearGradient(0, 0, 520, 0);
    g.addColorStop(0, cStart);
    g.addColorStop(1, cEnd);
    return g;
}

function createAreaGradient(ctx, rgbaTop, rgbaBottom, height = 290) {
    const g = ctx.createLinearGradient(0, 0, 0, height);
    g.addColorStop(0, rgbaTop);
    g.addColorStop(1, rgbaBottom);
    return g;
}

function setProjectChartLimit(limit, btnEl) {
    window._projectChartLimit = limit;
    document.querySelectorAll('#projectChartLimitTabs .os-mini-tab').forEach(b => {
        b.classList.toggle('active', b === btnEl || Number(b.getAttribute('data-limit')) === limit);
    });
    if (window._lastChartPayload) {
        const { projStats, monthStats, totalIn, totalOut, totalTon } = window._lastChartPayload;
        renderCharts(projStats, monthStats, totalIn, totalOut, totalTon);
    }
}

function rerenderChartsForTheme() {
    if (window._lastChartPayload) {
        const { projStats, monthStats, totalIn, totalOut, totalTon } = window._lastChartPayload;
        renderCharts(projStats, monthStats, totalIn, totalOut, totalTon);
    }
}

function toggleQuickProjectFilter(projName) {
    const sel = document.getElementById('projectFilter');
    if (!sel || !projName) return;
    const nextVal = (sel.value === projName) ? 'ALL' : projName;

    // Ensure option exists in projectFilter
    let hasOpt = Array.from(sel.options).some(o => o.value === nextVal);
    if (!hasOpt && nextVal !== 'ALL') {
        const opt = document.createElement('option');
        opt.value = nextVal;
        opt.textContent = nextVal;
        sel.appendChild(opt);
    }

    sel.value = nextVal;
    if (window.jQuery && $.fn.select2) {
        $('#projectFilter').trigger('change.select2');
    }
    filterData();
}

function filterLeaderboardRows(query) {
    const q = (query || '').toLowerCase().trim();
    document.querySelectorAll('#projectLeaderboard .os-lb-row').forEach(row => {
        const name = (row.getAttribute('data-proj') || '').toLowerCase();
        row.style.display = (!q || name.includes(q)) ? '' : 'none';
    });
}

function renderProjectLeaderboard(rankedProjects, pSelected) {
    const container = document.getElementById('projectLeaderboard');
    if (!container) return;

    if (rankedProjects.length === 0) {
        container.innerHTML = '<div class="text-center py-4 small os-muted">Chưa có dữ liệu dự án cho bộ lọc này.</div>';
        return;
    }

    const searchVal = (document.getElementById('searchLeaderboard')?.value || '').toLowerCase().trim();

    container.innerHTML = rankedProjects.map((item, idx) => {
        const totalBase = Math.max(item.inTon, item.outTon + item.tonTon, 0.001);
        const outPct = Math.min(100, Math.max(0, (item.outTon / totalBase) * 100));
        const tonPct = Math.min(100 - outPct, Math.max(0, (item.tonTon / totalBase) * 100));
        const isSelected = pSelected !== 'ALL' && pSelected === item.name;
        const hiddenStyle = (searchVal && !item.name.toLowerCase().includes(searchVal)) ? 'display:none;' : '';

        return `<div class="os-lb-row ${isSelected ? 'is-selected' : ''}" data-proj="${escapeHtml(item.name)}" style="${hiddenStyle}" onclick="toggleQuickProjectFilter('${escapeJsStr(item.name)}')" title="Bấm để lọc dự án: ${escapeHtml(item.name)}">
            <span class="os-lb-rank">#${idx + 1}</span>
            <div class="os-lb-mid">
                <div class="os-lb-name">${escapeHtml(item.name)}</div>
                <div class="os-lb-track">
                    <div class="os-lb-seg-out" style="width:${outPct.toFixed(1)}%"></div>
                    <div class="os-lb-seg-ton" style="width:${tonPct.toFixed(1)}%"></div>
                </div>
            </div>
            <div class="os-lb-metrics">
                <strong class="os-lb-ton">${fmt(roundQty(item.inTon, 1))} T</strong>
                <span class="os-lb-pct">Xuất ${outPct.toFixed(0)}%</span>
            </div>
        </div>`;
    }).join('');
}

function renderDonutCustomLegend(pieIn, pieOut, pieTon) {
    const legEl = document.getElementById('donutCustomLegend');
    const rateEl = document.getElementById('donutCenterRate');
    const tonEl = document.getElementById('donutCenterTon');

    const outRate = pieIn > 0 ? ((pieOut / pieIn) * 100) : 0;
    const balRate = pieIn > 0 ? ((pieTon / pieIn) * 100) : 0;

    if (rateEl) rateEl.textContent = `${outRate.toFixed(1)}%`;
    if (tonEl) tonEl.textContent = `${fmt(roundQty(pieIn, 1))} Tấn nhập`;

    if (!legEl) return;
    legEl.innerHTML = `
        <div class="os-dleg-item" style="cursor:pointer;" onclick="openTransactionModal('NHAP')" title="Xem chi tiết Thép Nhập">
            <div class="os-dleg-left"><i class="os-dleg-swatch" style="background:#ea580c;"></i><span>Tổng Nhập</span></div>
            <div class="os-dleg-right"><strong>${fmt(roundQty(pieIn, 1))} T</strong><small>100% Nguồn</small></div>
        </div>
        <div class="os-dleg-item" style="cursor:pointer;" onclick="openTransactionModal('XUAT')" title="Xem chi tiết Thép Xuất">
            <div class="os-dleg-left"><i class="os-dleg-swatch" style="background:#dc2626;"></i><span>Đã Xuất</span></div>
            <div class="os-dleg-right"><strong>${fmt(roundQty(pieOut, 1))} T</strong><small>${outRate.toFixed(1)}% Tổng nhập</small></div>
        </div>
        <div class="os-dleg-item" style="cursor:pointer;" onclick="openInventoryModal()" title="Tra cứu Tồn Kho">
            <div class="os-dleg-left"><i class="os-dleg-swatch" style="background:#fb923c;"></i><span>Tồn Kho</span></div>
            <div class="os-dleg-right"><strong>${fmt(roundQty(pieTon, 1))} T</strong><small>${balRate.toFixed(1)}% Còn lưu</small></div>
        </div>
    `;
}

function renderCharts(projStats, monthStats, totalIn, totalOut, totalTon) {
    window._lastChartPayload = { projStats, monthStats, totalIn, totalOut, totalTon };

    Object.keys(charts).forEach(k => {
        if (charts[k]) {
            charts[k].destroy();
            charts[k] = null;
        }
    });

    const tk = getChartThemeTokens();
    const pSelected = document.getElementById('projectFilter')?.value || 'ALL';
    const isMobile = window.innerWidth < 768;

    // Build full ranked project list (sorted largest first!)
    const allActiveProjects = [];
    Object.keys(projStats).forEach(name => {
        if (!name) return;
        const st = projStats[name];
        if (st.in > 0 || st.out > 0 || st.ton > 0) {
            allActiveProjects.push({
                name,
                inTon: st.in / 1000,
                outTon: st.out / 1000,
                tonTon: st.ton / 1000,
                score: Math.max(st.in, st.out + st.ton)
            });
        }
    });

    allActiveProjects.sort((a, b) => b.score - a.score);

    // Populate interactive leaderboard with all ranked projects (even when 1 project is selected, user can see & switch easily)
    renderProjectLeaderboard(allActiveProjects, pSelected);

    // Filter for Main Horizontal Ranked Bar Chart
    const chartProjectsFull = pSelected === 'ALL'
        ? allActiveProjects
        : allActiveProjects.filter(p => p.name === pSelected);

    const limit = window._projectChartLimit || 12;
    const chartProjects = chartProjectsFull.slice(0, limit);

    const countInfoEl = document.getElementById('projectChartCountInfo');
    if (countInfoEl) {
        countInfoEl.textContent = chartProjects.length < chartProjectsFull.length
            ? `Hiển thị Top ${chartProjects.length} / ${chartProjectsFull.length} dự án`
            : `${chartProjectsFull.length} dự án`;
    }

    const barWrap = document.getElementById('mainBarCanvasWrap');
    const rowHeight = isMobile ? 36 : 34;
    const dynamicHeight = Math.max(360, chartProjects.length * rowHeight + 64);
    if (barWrap) barWrap.style.height = `${dynamicHeight}px`;

    const labels = chartProjects.map(p => p.name);
    const shortLabels = labels.map(n => n.length > (isMobile ? 16 : 26) ? n.slice(0, isMobile ? 15 : 25) + '…' : n);
    const pInData = chartProjects.map(p => roundQty(p.inTon, 2));
    const pOutData = chartProjects.map(p => roundQty(p.outTon, 2));
    const pTonData = chartProjects.map(p => roundQty(p.tonTon, 2));

    const mainCanvas = document.getElementById('mainBarChart');
    if (mainCanvas) {
        const ctxMain = mainCanvas.getContext('2d');
        charts['mainBarChart'] = new Chart(ctxMain, {
            type: 'bar',
            data: {
                labels: shortLabels,
                datasets: [
                    {
                        label: 'Tổng Nhập (Tấn)',
                        data: pInData,
                        backgroundColor: createHorizGradient(ctxMain, '#ea580c', '#fb923c'),
                        borderRadius: 5,
                        barPercentage: 0.78,
                        categoryPercentage: 0.76
                    },
                    {
                        label: 'Đã Xuất (Tấn)',
                        data: pOutData,
                        backgroundColor: createHorizGradient(ctxMain, '#b91c1c', '#ef4444'),
                        borderRadius: 5,
                        barPercentage: 0.78,
                        categoryPercentage: 0.76
                    },
                    {
                        label: 'Tồn Kho (Tấn)',
                        data: pTonData,
                        backgroundColor: createHorizGradient(ctxMain, '#fb7185', '#fda4af'),
                        borderRadius: 5,
                        barPercentage: 0.78,
                        categoryPercentage: 0.76
                    }
                ]
            },
            options: {
                indexAxis: 'y',
                animation: { duration: 320, easing: 'easeOutCubic' },
                responsive: true,
                maintainAspectRatio: false,
                onClick: (_evt, elements) => {
                    if (elements && elements.length > 0) {
                        const idx = elements[0].index;
                        const fullProjName = labels[idx];
                        if (fullProjName) toggleQuickProjectFilter(fullProjName);
                    }
                },
                interaction: { mode: 'index', axis: 'y', intersect: false },
                plugins: {
                    legend: {
                        position: 'top',
                        align: 'end',
                        labels: {
                            color: tk.textSecondary,
                            usePointStyle: true,
                            pointStyle: 'rectRounded',
                            boxWidth: 10,
                            boxHeight: 10,
                            font: { family: "'Plus Jakarta Sans', sans-serif", size: 11, weight: '700' }
                        }
                    },
                    tooltip: {
                        backgroundColor: tk.tooltipBg,
                        borderColor: tk.tooltipBorder,
                        borderWidth: 1,
                        padding: 11,
                        titleFont: { family: "'Plus Jakarta Sans', sans-serif", size: 12, weight: '800' },
                        bodyFont: { family: "'JetBrains Mono', monospace", size: 11.5 },
                        callbacks: {
                            title: (items) => labels[items[0].dataIndex] || items[0].label,
                            label: (ctx) => ` ${ctx.dataset.label}: ${fmt(ctx.parsed.x)} Tấn`
                        }
                    },
                    datalabels: {
                        display: (ctx) => !isMobile && chartProjects.length <= 15 && ctx.datasetIndex === 0,
                        anchor: 'end',
                        align: 'right',
                        offset: 4,
                        color: tk.textSecondary,
                        font: { family: "'JetBrains Mono', monospace", weight: '700', size: 10 },
                        formatter: (val) => val > 0 ? `${fmt(roundQty(val, 1))}T` : ''
                    }
                },
                scales: {
                    x: {
                        grace: '14%',
                        grid: { color: tk.gridColor },
                        border: { display: false },
                        ticks: {
                            color: tk.textSecondary,
                            font: { family: "'JetBrains Mono', monospace", size: 10.5 }
                        }
                    },
                    y: {
                        grid: { display: false },
                        border: { display: false },
                        ticks: {
                            color: tk.textPrimary,
                            font: { family: "'Plus Jakarta Sans', sans-serif", size: isMobile ? 10.5 : 11.5, weight: '700' }
                        }
                    }
                }
            }
        });
    }

    // -------------------- CHART 2: MODERN RING DONUT --------------------
    const pieTitleEl = document.getElementById('pieChartTitle');
    if (pieTitleEl) {
        pieTitleEl.textContent = (pSelected === 'ALL')
            ? "Tỷ Trọng Xuất & Tồn Kho (Toàn Hệ Thống)"
            : `Cơ Cấu Vật Tư · ${pSelected}`;
    }

    const pieIn = totalIn / 1000;
    const pieOut = totalOut / 1000;
    const pieTon = totalTon / 1000;

    renderDonutCustomLegend(pieIn, pieOut, pieTon);

    const pieCanvas = document.getElementById('projectPieChart');
    if (pieCanvas) {
        charts['projectPieChart'] = new Chart(pieCanvas.getContext('2d'), {
            type: 'doughnut',
            data: {
                labels: ['Đã Xuất (Tấn)', 'Tồn Kho (Tấn)'],
                datasets: [{
                    data: (pieOut === 0 && pieTon === 0) ? [1, 0] : [roundQty(pieOut, 2), roundQty(pieTon, 2)],
                    backgroundColor: (pieOut === 0 && pieTon === 0)
                        ? ['rgba(148,163,184,0.2)', 'rgba(148,163,184,0.1)']
                        : ['#dc2626', '#f97316'],
                    borderColor: tk.donutBorder,
                    borderWidth: 3,
                    borderRadius: 6,
                    hoverOffset: 6
                }]
            },
            options: {
                cutout: '76%',
                animation: { duration: 360 },
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                    datalabels: { display: false },
                    tooltip: {
                        backgroundColor: tk.tooltipBg,
                        borderColor: tk.tooltipBorder,
                        borderWidth: 1,
                        bodyFont: { family: "'JetBrains Mono', monospace", size: 11.5 },
                        callbacks: {
                            label: (ctx) => ` ${ctx.label}: ${fmt(ctx.parsed)} Tấn`
                        }
                    }
                }
            }
        });
    }

    // -------------------- CHART 3: SMOOTH SPLINE AREA MONTHLY TREND --------------------
    const mLabels = Object.keys(monthStats).sort();
    const mInData = mLabels.map(l => roundQty(monthStats[l].in / 1000, 2));
    const mOutData = mLabels.map(l => roundQty(monthStats[l].out / 1000, 2));
    const mTrendLineData = mInData.map((val, i) => roundQty((val + mOutData[i]) / 2, 2));

    const trendCanvas = document.getElementById('monthlyTrendChart');
    if (trendCanvas) {
        const ctxTrend = trendCanvas.getContext('2d');
        charts['monthlyTrendChart'] = new Chart(ctxTrend, {
            type: 'line',
            data: {
                labels: mLabels,
                datasets: [
                    {
                        label: 'Nhập Thực Tế (Tấn)',
                        data: mInData,
                        borderColor: '#f97316',
                        backgroundColor: createAreaGradient(ctxTrend, 'rgba(249, 115, 22, 0.26)', 'rgba(249, 115, 22, 0.0)'),
                        borderWidth: 2.8,
                        fill: true,
                        tension: 0.36,
                        pointRadius: 4,
                        pointHoverRadius: 6,
                        pointBackgroundColor: '#f97316',
                        pointBorderColor: tk.donutBorder,
                        pointBorderWidth: 2,
                        order: 2
                    },
                    {
                        label: 'Tổng Xuất (Tấn)',
                        data: mOutData,
                        borderColor: '#dc2626',
                        backgroundColor: createAreaGradient(ctxTrend, 'rgba(220, 38, 38, 0.20)', 'rgba(220, 38, 38, 0.0)'),
                        borderWidth: 2.8,
                        fill: true,
                        tension: 0.36,
                        pointRadius: 4,
                        pointHoverRadius: 6,
                        pointBackgroundColor: '#dc2626',
                        pointBorderColor: tk.donutBorder,
                        pointBorderWidth: 2,
                        order: 1
                    },
                    {
                        label: 'Đường Xu Hướng',
                        data: mTrendLineData,
                        borderColor: tk.trendLine,
                        borderDash: [6, 5],
                        borderWidth: 2,
                        fill: false,
                        tension: 0.36,
                        pointRadius: 0,
                        pointHoverRadius: 4,
                        order: 0,
                        datalabels: { display: false }
                    }
                ]
            },
            options: {
                animation: { duration: 360 },
                responsive: true,
                maintainAspectRatio: false,
                interaction: { mode: 'index', intersect: false },
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        backgroundColor: tk.tooltipBg,
                        borderColor: tk.tooltipBorder,
                        borderWidth: 1,
                        padding: 11,
                        titleFont: { family: "'Plus Jakarta Sans', sans-serif", size: 12, weight: '800' },
                        bodyFont: { family: "'JetBrains Mono', monospace", size: 11.5 },
                        callbacks: {
                            label: (ctx) => ` ${ctx.dataset.label}: ${fmt(ctx.parsed.y)} Tấn`
                        }
                    },
                    datalabels: {
                        display: (ctx) => (!isMobile || mLabels.length <= 6) && ctx.datasetIndex < 2,
                        anchor: 'end',
                        align: 'top',
                        offset: 3,
                        color: tk.textSecondary,
                        font: { family: "'JetBrains Mono', monospace", size: isMobile ? 8.5 : 9.5, weight: '700' },
                        formatter: (val) => val > 0 ? fmt(roundQty(val, 1)) : ''
                    }
                },
                scales: {
                    y: {
                        grace: '16%',
                        grid: { color: tk.gridColor },
                        border: { display: false },
                        ticks: {
                            color: tk.textSecondary,
                            font: { family: "'JetBrains Mono', monospace", size: 10.5 }
                        }
                    },
                    x: {
                        grid: { display: false },
                        border: { display: false },
                        ticks: {
                            color: tk.textPrimary,
                            font: { family: "'JetBrains Mono', monospace", size: 11, weight: '700' }
                        }
                    }
                }
            }
        });
    }
}
