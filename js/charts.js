// ============================================================
// BIỂU ĐỒ CHART.JS (TỐI ƯU CẬP NHẬT MƯỢT MÀ)
// ============================================================

function getGradient(ctx, colorStart, colorEnd) {
    const gradient = ctx.createLinearGradient(0, 0, 0, 400);
    gradient.addColorStop(0, colorStart);
    gradient.addColorStop(1, colorEnd);
    return gradient;
}

function renderCharts(projStats, monthStats, totalIn, totalOut, totalTon) {
    Object.keys(charts).forEach(k => {
        if (charts[k]) {
            charts[k].destroy();
            charts[k] = null;
        }
    });

    const pLabels = Object.keys(projStats);
    const pSelected = document.getElementById('projectFilter').value;
    pLabels.sort((a, b) => {
        const volA = projStats[a].in + projStats[a].out + projStats[a].ton;
        const volB = projStats[b].in + projStats[b].out + projStats[b].ton;
        return volA - volB;
    });

    const filteredLabels = [];
    const pInData = [];
    const pOutData = [];
    const pTonData = [];

    pLabels.forEach(l => {
        if (pSelected !== 'ALL' && l !== pSelected) return;
        if (projStats[l].in > 0 || projStats[l].out > 0 || projStats[l].ton > 0) {
            filteredLabels.push(l);
            pInData.push(projStats[l].in / 1000);
            pOutData.push(projStats[l].out / 1000);
            pTonData.push(projStats[l].ton / 1000);
        }
    });

    const isMobile = window.innerWidth < 768;
    const showBarLabels = !isMobile || filteredLabels.length <= 8;

    const ctxMain = document.getElementById('mainBarChart').getContext('2d');
    charts['mainBarChart'] = new Chart(ctxMain, {
        type: 'bar',
        data: {
            labels: filteredLabels,
            datasets: [
                { label: 'Tổng Nhập (Tấn)', data: pInData, backgroundColor: getGradient(ctxMain, '#FFA500', '#D98C00'), borderRadius: 6, maxBarThickness: isMobile ? 22 : 35 },
                { label: 'Tổng Xuất (Tấn)', data: pOutData, backgroundColor: getGradient(ctxMain, '#FF0000', '#CC0000'), borderRadius: 6, maxBarThickness: isMobile ? 22 : 35 },
                { label: 'Tồn Kho (Tấn)', data: pTonData, backgroundColor: getGradient(ctxMain, '#FF8A8A', '#E07979'), borderRadius: 6, maxBarThickness: isMobile ? 22 : 35 }
            ]
        },
        options: {
            animation: { duration: 300, easing: 'easeOutQuad' },
            responsive: true,
            maintainAspectRatio: false,
            interaction: { mode: 'index', intersect: false },
            plugins: {
                legend: { labels: { boxWidth: isMobile ? 12 : 20, font: { size: isMobile ? 10 : 12 } } },
                datalabels: {
                    display: showBarLabels,
                    anchor: 'end',
                    align: 'top',
                    color: '#4a5568',
                    font: { weight: 'bold', size: isMobile ? 8 : 9 },
                    formatter: (val) => val > 0 ? val.toFixed(1) : ''
                }
            },
            scales: {
                y: { grace: '15%', title: { display: true, text: 'Tấn' }, grid: { color: '#f1f5f9' } },
                x: { grid: { display: false }, ticks: { display: false } }
            }
        }
    });

    document.getElementById('pieChartTitle').innerText = (pSelected === 'ALL')
        ? "TỶ LỆ NHẬP / XUẤT / TỒN (TỔNG DỰ ÁN)"
        : `TỶ LỆ NHẬP / XUẤT / TỒN (${pSelected})`;

    const pieIn = totalIn / 1000;
    const pieOut = totalOut / 1000;
    const pieTon = totalTon / 1000;

    charts['projectPieChart'] = new Chart(document.getElementById('projectPieChart').getContext('2d'), {
        type: 'doughnut',
        data: {
            labels: ['Nhập', 'Xuất', 'Tồn Kho'],
            datasets: [{
                data: [pieIn, pieOut, pieTon],
                backgroundColor: ['#FFA500', '#FF0000', '#FF8A8A'],
                hoverOffset: 8,
                borderWidth: 4,
                borderColor: '#fff'
            }]
        },
        options: {
            cutout: '60%',
            animation: { duration: 350 },
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { position: 'bottom' },
                datalabels: {
                    color: '#000000',
                    font: { weight: 'bold', size: 11, family: 'Segoe UI' },
                    formatter: (value, ctx) => {
                        if (value === 0) return '';
                        const sum = ctx.chart._metasets[ctx.datasetIndex].total;
                        return sum > 0 ? value.toFixed(1) + "\n(" + (value * 100 / sum).toFixed(1) + "%)" : '';
                    }
                }
            }
        }
    });

    const mLabels = Object.keys(monthStats).sort();
    const mInData = mLabels.map(l => monthStats[l].in / 1000);
    const mOutData = mLabels.map(l => monthStats[l].out / 1000);
    const mTrendLineData = mInData.map((val, index) => (val + mOutData[index]) / 2);

    const ctxTrend = document.getElementById('monthlyTrendChart').getContext('2d');
    charts['monthlyTrendChart'] = new Chart(ctxTrend, {
        type: 'bar',
        data: {
            labels: mLabels,
            datasets: [
                { type: 'line', label: 'Xu Hướng (Điểm giữa)', data: mTrendLineData, borderColor: '#1a365d', backgroundColor: '#1a365d', borderWidth: 3, tension: 0.4, pointRadius: 4, order: 0, datalabels: { display: false } },
                { type: 'bar', label: 'Nhập Thực Tế (Tấn)', data: mInData, backgroundColor: getGradient(ctxTrend, '#FFA500', '#D98C00'), borderRadius: 4, maxBarThickness: 40, order: 1 },
                { type: 'bar', label: 'Tổng Xuất (Tấn)', data: mOutData, backgroundColor: getGradient(ctxTrend, '#FF0000', '#CC0000'), borderRadius: 4, maxBarThickness: 40, order: 1 }
            ]
        },
        options: {
            animation: { duration: 350 },
            responsive: true,
            maintainAspectRatio: false,
            interaction: { mode: 'index', intersect: false },
            plugins: {
                legend: { labels: { boxWidth: isMobile ? 12 : 20, font: { size: isMobile ? 10 : 12 } } },
                datalabels: {
                    display: !isMobile || mLabels.length <= 6,
                    anchor: 'end',
                    align: 'top',
                    font: { size: isMobile ? 8 : 9, weight: 'bold' },
                    color: '#64748b',
                    formatter: (val) => val > 0 ? val.toFixed(1) : ''
                }
            },
            scales: {
                y: { grace: '15%', title: { display: true, text: 'Tấn' }, grid: { color: '#f1f5f9' }, border: { display: false } },
                x: { grid: { display: false }, border: { display: false } }
            }
        }
    });
}
