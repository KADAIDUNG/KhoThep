// ============================================================
// XUẤT BÁO CÁO PDF & EXCEL (XUẤT FULL DỮ LIỆU ĐÃ LỌC)
// ============================================================

function openPrintIframe(html, waitImageSelector = null) {
    let printFrame = document.getElementById('pdfPrintFrame');
    if (!printFrame) {
        printFrame = document.createElement('iframe');
        printFrame.id = 'pdfPrintFrame';
        printFrame.style.position = 'absolute';
        printFrame.style.top = '-10000px';
        printFrame.style.left = '-10000px';
        document.body.appendChild(printFrame);
    }

    const doc = printFrame.contentWindow.document;
    doc.open();
    doc.write(html);
    doc.close();

    const triggerPrint = () => {
        setTimeout(() => {
            printFrame.contentWindow.focus();
            printFrame.contentWindow.print();
        }, 300);
    };

    if (waitImageSelector) {
        const img = doc.querySelector(waitImageSelector);
        if (img && !img.complete) {
            img.onload = triggerPrint;
            img.onerror = triggerPrint;
            return;
        }
    }
    triggerPrint();
}

function exportReportPDF(reportType) {
    let title = "";
    let dataToPrint = [];
    let columns = [];
    const dateMode = document.getElementById('dateMode').value;
    const isDerivedAllTime = (dateMode === 'all' || (typeof hasActiveDateSelection === 'function' && !hasActiveDateSelection()));

    if (reportType === 'TON') {
        title = "BÁO CÁO TỒN KHO THÉP CHI TIẾT";
        if (selectedInvKeys.size > 0) {
            dataToPrint = rawInvData.filter(r => selectedInvKeys.has(getInvKey(r)));
            title += " (CÁC MÃ ĐÃ CHỌN LỌC)";
        } else {
            dataToPrint = currentInvData;
        }
        columns = ['Phân Nhóm', 'Mã Vật Tư', 'Tên Vật Tư', 'Quy Cách (Batch)', 'Khối Lượng Tồn', 'ĐVT', 'S.Lượng', 'ĐVT2', 'Plant', 'Ghi Chú', 'Dự Án'];
    } else if (reportType === 'NHAP') {
        title = isDerivedAllTime ? "BÁO CÁO TỔNG HỢP SẢN LƯỢNG THÉP NHẬP" : "BÁO CÁO NHẬT KÝ THÉP NHẬP (TRONG KỲ)";
        if (selectedTransKeys.size > 0) {
            dataToPrint = currentTransDetailData.filter(r => selectedTransKeys.has(getTransKey(r)));
            title += " (CÁC MÃ ĐÃ CHỌN LỌC)";
        } else {
            dataToPrint = currentTransDetailData;
        }
        columns = isDerivedAllTime
            ? ['Mã Vật Tư', 'Tên Vật Tư', 'Quy Cách', 'Khối Lượng Nhập', 'ĐVT', 'S.Lượng', 'ĐVT2', 'Dự Án']
            : ['Ngày', 'Mã Vật Tư', 'Tên Vật Tư', 'Quy Cách', 'K.Lượng Nhập', 'ĐVT', 'S.Lượng', 'ĐVT2', 'Dự Án'];
    } else if (reportType === 'XUAT') {
        title = "BÁO CÁO NHẬT KÝ THÉP XUẤT";
        if (selectedTransKeys.size > 0) {
            dataToPrint = currentTransDetailData.filter(r => selectedTransKeys.has(getTransKey(r)));
            title += " (CÁC MÃ ĐÃ CHỌN LỌC)";
        } else {
            dataToPrint = currentTransDetailData;
        }
        columns = ['Ngày', 'Mã Vật Tư', 'Tên Vật Tư', 'Quy Cách', 'Bộ Phận Nhận', 'K.Lượng Xuất', 'ĐVT', 'S.Lượng', 'ĐVT2', 'Dự Án'];
    } else if (reportType === 'NHAT_KY') {
        title = "BÁO CÁO NHẬT KÝ NHẬP XUẤT TỔNG HỢP";
        dataToPrint = currentTableData;
        columns = ['Ngày', 'Mã Vật Tư', 'Trạng Thái', 'Tên Vật Tư', 'Quy Cách', 'Khối Lượng', 'ĐVT', 'S.Lượng', 'ĐVT2', 'Dự Án'];
    }

    const dateStr = new Date().toLocaleDateString('vi-VN');
    const summaryHtml = `
        <div style="display: flex; justify-content: space-between; margin-bottom: 15px; font-family: 'Segoe UI', sans-serif; gap: 10px; width: 100%;">
            <div style="flex: 1; background: #FFA500; color: white; padding: 12px 5px; border-radius: 8px; text-align: center;">
                <div style="font-size: 10px; font-weight: bold; margin-bottom: 5px;">TỔNG THÉP NHẬP (KG)</div>
                <div style="font-size: 16px; font-weight: bold;">${fmt(currentTotals.in)}</div>
            </div>
            <div style="flex: 1; background: #FF0000; color: white; padding: 12px 5px; border-radius: 8px; text-align: center;">
                <div style="font-size: 10px; font-weight: bold; margin-bottom: 5px;">TỔNG THÉP XUẤT (KG)</div>
                <div style="font-size: 16px; font-weight: bold;">${fmt(currentTotals.out)}</div>
            </div>
            <div style="flex: 1; background: #FF8A8A; color: white; padding: 12px 5px; border-radius: 8px; text-align: center;">
                <div style="font-size: 10px; font-weight: bold; margin-bottom: 5px;">TỔNG TỒN (KG)</div>
                <div style="font-size: 16px; font-weight: bold;">${fmt(currentTotals.ton)}</div>
            </div>
            <div style="flex: 1; background: #4299e1; color: white; padding: 12px 5px; border-radius: 8px; text-align: center;">
                <div style="font-size: 10px; font-weight: bold; margin-bottom: 5px;">KẾ HOẠCH XUẤT</div>
                <div style="font-size: 16px; font-weight: bold;">${(currentTotals.in > 0 ? (currentTotals.out / currentTotals.in * 100).toFixed(1) : 0)}%</div>
            </div>
        </div>`;

    const isMobile = window.innerWidth < 768;
    let chartHtml = '';
    if (!isMobile && charts['mainBarChart'] && charts['projectPieChart'] && charts['mainBarChart'].width > 50 && charts['projectPieChart'].width > 50) {
        try {
            chartHtml = `
                <div style="display: flex; justify-content: space-between; margin-bottom: 15px; width: 100%; gap: 10px;">
                    <div style="flex: 2; border: 1px solid #ccc; border-radius: 8px; padding: 10px; text-align: center;">
                        <h5 style="font-size: 11px; color: #1a365d; margin: 0 0 5px 0;">KHỐI LƯỢNG (TẤN)</h5>
                        <img src="${charts['mainBarChart'].toBase64Image()}" style="width: 100%; height: auto; max-height: 180px; object-fit: contain;" />
                    </div>
                    <div style="flex: 1; border: 1px solid #ccc; border-radius: 8px; padding: 10px; text-align: center;">
                        <h5 style="font-size: 11px; color: #1a365d; margin: 0 0 5px 0;">TỶ LỆ (TẤN)</h5>
                        <img src="${charts['projectPieChart'].toBase64Image()}" style="width: 100%; height: auto; max-height: 180px; object-fit: contain;" />
                    </div>
                </div>`;
        } catch (e) {}
    }

    let rowsHtml = '';
    let totalQty = 0;
    let totalAltQty = 0;

    dataToPrint.forEach((r, idx) => {
        const bgRow = idx % 2 === 0 ? '#ffffff' : '#f8f9fa';
        const q = r.qty || 0;
        const altQ = getCleanAltQty(r.name, r.spec || r.batch, r.altQty, r.qty);
        rowsHtml += `<tr style="background-color: ${bgRow};">`;

        if (reportType === 'TON' || (reportType === 'NHAP' && isDerivedAllTime)) {
            if (reportType === 'TON') rowsHtml += `<td style="text-align: center;">${escapeHtml(r.category || '')}</td>`;
            rowsHtml += `<td style="text-align: center;">${escapeHtml(r.code)}</td>`;
            rowsHtml += `<td style="text-align: left; font-weight: 500;">${escapeHtml(r.name)}</td>`;
            rowsHtml += `<td style="text-align: center;">${escapeHtml(r.spec || r.batch || '')}</td>`;
            rowsHtml += `<td style="text-align: right; font-weight: bold; color: #1a365d;">${fmt(q)}</td>`;
            rowsHtml += `<td style="text-align: center;">${escapeHtml(r.unit || 'KG')}</td>`;
            rowsHtml += `<td style="text-align: right; font-weight: bold; color: #38a169;">${fmt(altQ)}</td>`;
            rowsHtml += `<td style="text-align: center;">${escapeHtml(r.altUnit || 'Tấm')}</td>`;
            if (reportType === 'TON') {
                const plantCode = r.plant ? String(r.plant).substring(0, 4) : "";
                const note = plantCode.startsWith("10") ? "Mua bán nội bộ" : "";
                rowsHtml += `<td style="text-align: center; font-weight: bold; color: #475569;">${escapeHtml(plantCode)}</td>`;
                rowsHtml += `<td style="text-align: center; font-size: 9px; color: #dc3545;">${note}</td>`;
            }
            rowsHtml += `<td style="text-align: left;">${escapeHtml(r.project)}</td>`;
            totalQty += q;
            totalAltQty += altQ;
        } else if (reportType === 'XUAT' || (reportType === 'NHAP' && !isDerivedAllTime)) {
            rowsHtml += `<td style="text-align: center;">${escapeHtml(r.date)}</td>`;
            rowsHtml += `<td style="text-align: center;">${escapeHtml(r.code)}</td>`;
            rowsHtml += `<td style="text-align: left; font-weight: 500;">${escapeHtml(r.name)}</td>`;
            rowsHtml += `<td style="text-align: center;">${escapeHtml(r.spec)}</td>`;
            if (reportType === 'XUAT') rowsHtml += `<td style="text-align: center; color: #e53e3e; font-weight: bold; font-size: 9px;">${escapeHtml(r.type || '')}</td>`;
            rowsHtml += `<td style="text-align: right; font-weight: bold; color: ${reportType === 'XUAT' ? '#FF0000' : '#1a365d'};">${fmt(q)}</td>`;
            rowsHtml += `<td style="text-align: center;">${escapeHtml(r.unit || 'KG')}</td>`;
            rowsHtml += `<td style="text-align: right; font-weight: bold; color: #38a169;">${fmt(Math.abs(altQ))}</td>`;
            rowsHtml += `<td style="text-align: center;">${escapeHtml(r.altUnit || 'Tấm')}</td>`;
            rowsHtml += `<td style="text-align: left;">${escapeHtml(r.project)}</td>`;
            totalQty += q;
            totalAltQty += Math.abs(altQ);
        } else {
            const t = (r.type || "").toUpperCase();
            const typeColor = (t.includes("NHẬP") || t.includes("ĐIỀU CHUYỂN")) ? '#38a169' : '#e53e3e';
            const qColor = q > 0 ? '#319795' : '#e53e3e';
            rowsHtml += `<td style="text-align: center;">${escapeHtml(r.date)}</td>`;
            rowsHtml += `<td style="text-align: center;">${escapeHtml(r.code)}</td>`;
            rowsHtml += `<td style="text-align: center; color: ${typeColor}; font-weight: bold; font-size: 9px;">${escapeHtml(r.type)}</td>`;
            rowsHtml += `<td style="text-align: left; font-weight: 500;">${escapeHtml(r.name)}</td>`;
            rowsHtml += `<td style="text-align: center;">${escapeHtml(r.spec)}</td>`;
            rowsHtml += `<td style="text-align: right; font-weight: bold; color: ${qColor};">${fmt(q)}</td>`;
            rowsHtml += `<td style="text-align: center;">${escapeHtml(r.unit || 'KG')}</td>`;
            rowsHtml += `<td style="text-align: right; font-weight: bold; color: #38a169;">${fmt(altQ)}</td>`;
            rowsHtml += `<td style="text-align: center;">${escapeHtml(r.altUnit || 'Tấm')}</td>`;
            rowsHtml += `<td style="text-align: left;">${escapeHtml(r.project)}</td>`;
            totalQty += q;
            totalAltQty += altQ;
        }
        rowsHtml += `</tr>`;
    });

    const colspanLeft = (reportType === 'TON') ? 4 : ((reportType === 'XUAT' || reportType === 'NHAT_KY') ? 5 : ((reportType === 'NHAP' && !isDerivedAllTime) ? 4 : 3));
    const html = `<!DOCTYPE html><html><head><title>${title}</title>
        <style>
            * { box-sizing: border-box; }
            body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; padding: 10px; margin: 0; }
            @media print {
                @page { size: A4 portrait; margin: 0; }
                body { padding: 10mm; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
                table { page-break-inside: auto; width: 100%; }
                tr { page-break-inside: avoid !important; }
                thead { display: table-header-group; }
                tfoot { display: table-row-group; }
                .no-break-box { page-break-inside: avoid; }
            }
            table { width: 100%; border-collapse: collapse; font-size: 10px; }
            th { border: 1px solid #1a365d; padding: 6px 3px; text-align: center; font-weight: bold; background-color: #1a365d; color: white; }
            td { border: 1px solid #cbd5e1; padding: 6px 3px; vertical-align: middle; }
        </style></head><body>
        <div class="no-break-box">
            <div style="text-align: center; margin-bottom: 15px;">
                <h2 style="margin: 0; font-weight: bold; font-size: 18px; color: #1a365d; text-transform: uppercase;">${title}</h2>
                <p style="margin: 5px 0; font-style: italic; color: #555; font-size: 12px;">Ngày trích xuất hệ thống: ${dateStr}</p>
            </div>
            ${summaryHtml}${chartHtml}
        </div>
        <table>
            <thead><tr>${columns.map(c => `<th>${c}</th>`).join('')}</tr></thead>
            <tbody>${rowsHtml}</tbody>
            <tfoot>
                <tr style="background-color: #e2e8f0;">
                    <td colspan="${colspanLeft}" style="border: 1px solid #a0aec0; padding: 8px; text-align: right; font-weight: bold; font-size: 11px;">TỔNG CỘNG:</td>
                    <td style="border: 1px solid #a0aec0; padding: 8px; text-align: right; font-weight: bold; color: ${(reportType === 'XUAT' || reportType === 'NHAT_KY') ? '#FF0000' : '#1a365d'}; font-size: 12px;">${fmt(totalQty)}</td>
                    <td style="border: 1px solid #a0aec0; padding: 8px;"></td>
                    <td style="border: 1px solid #a0aec0; padding: 8px; text-align: right; font-weight: bold; color: #38a169; font-size: 12px;">${fmt(totalAltQty)}</td>
                    <td colspan="${reportType === 'TON' ? 4 : 2}" style="border: 1px solid #a0aec0; padding: 8px;"></td>
                </tr>
            </tfoot>
        </table></body></html>`;

    openPrintIframe(html);
}

function exportZ93DetailPDF() {
    const selectedDate = document.getElementById('filterZ93Date').value;
    let title = "BÁO CÁO CHI TIẾT ĐIỀU CHUYỂN Z93";
    if (selectedDate) title += " - NGÀY: " + selectedDate;
    const headerText = document.getElementById('z93Title').innerText;
    const dateStr = new Date().toLocaleDateString('vi-VN');

    const rows = document.querySelectorAll('#z93TableBody tr');
    let stt = 1;
    let totalKL = 0;
    let bodyHtml = '';

    rows.forEach(row => {
        if (row.style.display === 'none') return;
        const date = row.cells[0].innerText;
        const phieuLenh = row.cells[1].innerText.replace(/\n/g, ' | ');
        const code = row.cells[2].innerText;
        const nameSpec = row.cells[3].innerText.replace(/\n/g, ' - ');
        const type = row.cells[4].innerText;
        const partner = row.cells[5].innerText;
        const kl = parseFloat(row.cells[6].innerText.replace(/,/g, '')) || 0;
        const slText = row.cells[7].innerText;
        totalKL += kl;
        const typeColor = type.includes("Xuất") ? "#dc3545" : "#198754";

        bodyHtml += `<tr>
            <td>${stt++}</td><td>${date}</td><td style="font-weight: bold;">${phieuLenh}</td>
            <td><strong>${code}</strong></td><td class="text-left" style="color: #1a365d; font-weight: bold;">${nameSpec}</td>
            <td style="font-weight: bold; color: ${typeColor};">${type}</td><td class="text-left">${partner}</td>
            <td class="text-right" style="font-weight: bold; color: #d97706;">${kl.toLocaleString('en-US')}</td>
            <td class="text-right">${slText}</td>
        </tr>`;
    });

    const html = `<!DOCTYPE html><html><head><title>${title}</title>
        <style>
            @page { margin: 0; }
            body { font-family: 'Segoe UI', sans-serif; padding: 15mm; margin: 0; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
            table { width: 100%; border-collapse: collapse; font-size: 11px; margin-top: 15px; }
            th, td { border: 1px solid #1a365d; padding: 8px; text-align: center; }
            th { background-color: #6b46c1; color: #fff; font-weight: bold; text-transform: uppercase; }
            .text-left { text-align: left; } .text-right { text-align: right; }
        </style></head><body>
        <div style="text-align: center; margin-bottom: 20px;">
            <h2 style="margin: 0; font-weight: bold; font-size: 18px; color: #6b46c1;">${title}</h2>
            <h4 style="margin: 5px 0; color: #1a365d;">${headerText}</h4>
            <p style="margin: 0; font-style: italic; color: #555; font-size: 11px;">Ngày xuất báo cáo: ${dateStr}</p>
        </div>
        <table>
            <thead><tr><th style="width:30px;">STT</th><th>Ngày</th><th>Phiếu/Lệnh</th><th>Mã VT</th><th>Tên Vật Tư & Quy Cách</th><th>Chiều</th><th>Dự Án Đối Ứng</th><th>Khối Lượng</th><th>SL Tờ/Cây</th></tr></thead>
            <tbody>${bodyHtml}</tbody>
            <tfoot><tr style="background-color: #f8f9fa;"><td colspan="7" class="text-right" style="font-weight: bold; color: #1a365d;">TỔNG KHỐI LƯỢNG:</td><td class="text-right" style="font-weight: bold; font-size: 13px; color: #d97706;">${totalKL.toLocaleString('en-US')}</td><td></td></tr></tfoot>
        </table></body></html>`;

    openPrintIframe(html);
}

function exportProgressDetailPDF() {
    const selectedDate = document.getElementById('filterProgressDate').value;
    const typeName = globalSteelType === 'TAM' ? "THÉP TẤM" : (globalSteelType === 'HINH' ? "THÉP HÌNH" : "TỔNG QUAN");
    let title = `BÁO CÁO CHI TIẾT CẤP THÉP TRONG LỆNH (${typeName})`;
    if (selectedDate) title += " - NGÀY CẤP: " + selectedDate;

    const headerText = document.getElementById('progressTitle').innerText;
    const dateStr = new Date().toLocaleDateString('vi-VN');
    const firstInput = document.querySelector('#progressTableBody .input-prog');
    const projectName = firstInput ? firstInput.getAttribute('data-project') : "Chưa xác định";
    const headerImgUrl = "https://i.postimg.cc/ZR4GtdBQ/image.png";

    const rows = document.querySelectorAll('#progressTableBody tr');
    let stt = 1;
    let totalYeuCau = 0, totalDaCap = 0, totalConThieu = 0, totalCapDu = 0;
    let bodyHtml = '';

    rows.forEach(row => {
        if (row.style.display === 'none') return;
        const code = row.cells[2].innerText;
        const name = row.cells[3].innerText;
        const spec = row.cells[4].innerText;
        const reqCell = row.cells[5];
        const reqSpanPcs = reqCell.querySelector('.text-danger');
        let yeuCau = 0;
        const srcText = reqSpanPcs ? reqSpanPcs.innerText : reqCell.innerText;
        const m = srcText.match(/(\d+(?:,\d+)*(?:\.\d+)?)/);
        if (m) yeuCau = parseFloat(m[1].replace(/,/g, '')) || 0;

        const daCapInput = row.cells[7].querySelector('input');
        const daCap = daCapInput ? (parseFloat(daCapInput.value) || 0) : 0;
        const uniqueKey = daCapInput ? daCapInput.getAttribute('data-key') : null;

        let historyHtml = '<span style="color: #999;">-</span>';
        if (uniqueKey) {
            const itemData = rawProgressData.find(r => r.uniqueKey === uniqueKey);
            if (itemData && itemData.historyLogs && itemData.historyLogs.length > 0) {
                historyHtml = [...itemData.historyLogs].reverse().map(log => {
                    const parts = log.split(' (');
                    if (parts.length === 2) {
                        const color = parts[1].includes('+') ? '#198754' : '#dc3545';
                        return `<span style="color: #64748b; font-size: 10px;">${parts[0]}</span> <strong style="color: ${color}; font-size: 11px;">(${parts[1]}</strong>`;
                    }
                    return log;
                }).join('<div style="border-bottom: 1px dashed #cbd5e1; margin: 4px 0;"></div>');
            }
        }

        let unitText = row.cells[10].innerText.trim();
        if (reqSpanPcs && unitText.toUpperCase() === 'KG') {
            unitText = reqSpanPcs.innerText.replace(/[\d().,]/g, '').trim() || 'Tấm';
        }

        const conThieu = Math.max(0, yeuCau - daCap);
        const capDu = Math.max(0, daCap - yeuCau);
        totalYeuCau += yeuCau;
        totalDaCap += daCap;
        totalConThieu += conThieu;
        totalCapDu += capDu;

        bodyHtml += `<tr>
            <td>${stt++}</td>
            <td><strong>${code}</strong></td>
            <td class="text-left" style="color: #1a365d; font-weight: bold;">${name}</td>
            <td>${spec}</td>
            <td class="text-right">${yeuCau.toLocaleString('en-US')}</td>
            <td class="text-right" style="font-weight: bold; color: #198754; font-size: 13px;">${daCap.toLocaleString('en-US')}</td>
            <td class="text-right" style="line-height: 1.3;">${historyHtml}</td>
            <td class="text-right" style="font-weight: bold; color: #dc3545; font-size: 13px;">${conThieu > 0 ? conThieu.toLocaleString('en-US') : '-'}</td>
            <td class="text-right" style="font-weight: bold; font-size: 13px;">${capDu > 0 ? `<span style="color: #dc3545;">${capDu.toLocaleString('en-US')}</span>` : '-'}</td>
            <td>${unitText}</td>
        </tr>`;
    });

    const html = `<!DOCTYPE html><html><head><title>${title}</title>
        <style>
            @page { size: A4 landscape; margin: 10mm 12mm 12mm 12mm; }
            body { font-family: 'Segoe UI', sans-serif; padding: 0; margin: 0; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
            .report-header-img { width: 100%; max-height: 95px; object-fit: contain; display: block; margin: 0 auto 8px auto; }
            table { width: 100%; border-collapse: collapse; font-size: 12px; margin-top: 12px; }
            th, td { border: 1px solid #1a365d; padding: 7px 8px; text-align: center; vertical-align: middle; }
            th { background-color: #f0b067; color: #000; font-weight: bold; text-transform: uppercase; font-size: 11px; }
            thead { display: table-header-group; } tfoot { display: table-row-group; } tr { page-break-inside: avoid; }
            .text-left { text-align: left; } .text-right { text-align: right; }
        </style></head><body>
        <div><img src="${headerImgUrl}" class="report-header-img" alt="Header Banner" /></div>
        <div style="text-align: center; margin-bottom: 15px;">
            <h2 style="margin: 0; font-weight: bold; font-size: 18px; color: #d97706;">${title}</h2>
            <h4 style="margin: 4px 0; color: #1a365d;">${headerText}</h4>
            <h5 style="margin: 4px 0; color: #b91c1c; font-size: 14px; text-transform: uppercase;">DỰ ÁN: ${projectName}</h5>
            <p style="margin: 4px 0 0 0; font-style: italic; color: #555; font-size: 11px;">Ngày xuất báo cáo: ${dateStr}</p>
        </div>
        <table>
            <thead><tr><th style="width:35px;">STT</th><th style="width:80px;">Mã VT</th><th>Tên Vật Tư</th><th style="width:100px;">Quy Cách</th><th style="width:80px;">Yêu Cầu</th><th style="width:80px;">Đã Cấp</th><th style="width:170px;">Lịch Sử Cấp</th><th style="width:80px;">Còn Thiếu</th><th style="width:80px;">Cấp Dư</th><th style="width:50px;">ĐVT</th></tr></thead>
            <tbody>${bodyHtml}</tbody>
            <tfoot><tr style="background-color: #f8f9fa;">
                <td colspan="4" class="text-right" style="font-weight: bold; color: #1a365d;">TỔNG CỘNG:</td>
                <td class="text-right" style="font-weight: bold;">${totalYeuCau.toLocaleString('en-US')}</td>
                <td class="text-right" style="font-weight: bold; color: #198754;">${totalDaCap.toLocaleString('en-US')}</td>
                <td></td>
                <td class="text-right" style="font-weight: bold; color: #dc3545;">${totalConThieu.toLocaleString('en-US')}</td>
                <td class="text-right" style="font-weight: bold; color: #dc3545;">${totalCapDu > 0 ? totalCapDu.toLocaleString('en-US') : '-'}</td>
                <td></td>
            </tr></tfoot>
        </table></body></html>`;

    openPrintIframe(html, '.report-header-img');
}

function exportGlobalProgressPDF() {
    const selectedDate = document.getElementById('filterGlobalProgressDate').value.trim();
    if (!selectedDate) {
        showAppToast("Vui lòng click vào ô 'Chọn ngày báo cáo...' để chọn ngày xuất PDF!", "warning");
        return;
    }

    const pSelected = document.getElementById('projectFilter').value;
    const filteredData = rawProgressData.filter(r =>
        isMatchSteelType(r) &&
        (pSelected === 'ALL' || r.project === pSelected) &&
        (r.lastUpdated && r.lastUpdated.includes(selectedDate))
    );

    if (filteredData.length === 0) {
        const typeName = globalSteelType === 'TAM' ? "Thép Tấm" : (globalSteelType === 'HINH' ? "Thép Hình" : "Thép (Tổng Quan)");
        showAppToast(`Không có ${typeName} nào được cấp vào ngày ${selectedDate}`, "warning");
        return;
    }

    const typeName = globalSteelType === 'TAM' ? "THÉP TẤM" : (globalSteelType === 'HINH' ? "THÉP HÌNH" : "TỔNG QUAN");
    const title = `BÁO CÁO TỔNG HỢP CẤP THÉP HÀNG NGÀY (${typeName})`;
    const dateStr = new Date().toLocaleDateString('vi-VN');

    filteredData.sort((a, b) => {
        const diff = (a.colL || "").localeCompare(b.colL || "");
        return diff !== 0 ? diff : (a.colM || "").localeCompare(b.colM || "");
    });

    let stt = 1, lastPhieu = "";
    let totalSLYeuCau = 0, totalSLDaCap = 0, totalSLConThieu = 0;
    let totalKGYeuCau = 0, totalKGDaCap = 0, totalKGConThieu = 0;
    const formatN = (num) => Number(num).toLocaleString('en-US', { maximumFractionDigits: 2 });
    let bodyHtml = '';

    filteredData.forEach((item, index) => {
        const currentPhieu = item.colL || '-';
        const groupBorderClass = (currentPhieu !== lastPhieu && index > 0) ? " group-border" : "";
        const rowColorClass = (index % 2 === 0) ? "row-even" : "row-odd";
        const isAltUnitKG = (item.altUnit || '').toUpperCase().trim() === 'KG';
        const reqKg = (item.qtyKG > 0) ? item.qtyKG : item.qty;

        let reqPcs = 0;
        if (item.manualQty !== null && item.manualQty !== undefined && item.manualQty > 0) reqPcs = parseFloat(item.manualQty);
        else if (item.hsqd > 0 && !isAltUnitKG) reqPcs = item.qty;

        const isPcsMode = reqPcs > 0;
        const progInputRaw = parseFloat(item.progQty) || 0;
        const donePcs = isPcsMode ? progInputRaw : 0;
        const doneKg = isPcsMode ? ((reqPcs > 0) ? (progInputRaw / reqPcs) * reqKg : 0) : progInputRaw;
        const missingPcs = isPcsMode ? Math.max(0, reqPcs - donePcs) : 0;
        const missingKg = Math.max(0, reqKg - doneKg);

        totalSLYeuCau += isPcsMode ? reqPcs : 0;
        totalSLDaCap += isPcsMode ? donePcs : 0;
        totalSLConThieu += isPcsMode ? missingPcs : 0;
        totalKGYeuCau += reqKg;
        totalKGDaCap += doneKg;
        totalKGConThieu += missingKg;

        const unitText = isPcsMode ? (isAltUnitKG ? 'Tấm' : (item.altUnit || 'Tấm')) : '';
        bodyHtml += `<tr class="${rowColorClass}${groupBorderClass}">
            <td class="text-center">${stt++}</td>
            <td class="text-left"><span class="lbl-sm">P:</span> <span class="val-md">${currentPhieu}</span><br><span class="lbl-sm">L:</span> <span class="val-md">${item.colM || '-'}</span></td>
            <td class="text-center"><span class="val-md">${item.code}</span></td>
            <td class="text-left"><span class="vt-name">${item.name}</span><span class="vt-spec">${item.spec}</span></td>
            <td class="text-right"><span class="sl-text">${isPcsMode ? `${formatN(reqPcs)} <small>${unitText}</small>` : '-'}</span><span class="kl-text">${formatN(reqKg)} KG</span></td>
            <td class="text-right"><span class="sl-text text-success">${isPcsMode ? `${formatN(donePcs)} <small>${unitText}</small>` : '-'}</span><span class="kl-text text-success">${formatN(doneKg)} KG</span></td>
            <td class="text-right"><span class="sl-text text-danger">${isPcsMode ? `${formatN(missingPcs)} <small>${unitText}</small>` : '-'}</span><span class="kl-text text-danger">${formatN(missingKg)} KG</span></td>
            <td class="text-left"><span class="val-md" style="color: #334155;">${item.project || ''}</span></td>
        </tr>`;
        lastPhieu = currentPhieu;
    });

    const html = `<!DOCTYPE html><html><head><title>${title}</title>
        <style>
            @page { size: A4 landscape; margin: 0mm; }
            body { font-family: 'Segoe UI', Arial, sans-serif; padding: 12mm; margin: 0; color: #1e293b; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
            .report-header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 3px solid #1a365d; padding-bottom: 15px; margin-bottom: 20px; }
            .title-container { flex: 1; text-align: center; }
            .title-container h2 { margin: 0 0 8px 0; font-weight: 800; font-size: 22px; color: #1a365d; text-transform: uppercase; }
            .title-container p { margin: 0; color: #475569; font-size: 13px; font-weight: 600; }
            .meta-container { width: 150px; text-align: right; font-size: 11px; color: #64748b; }
            table { width: 100%; border-collapse: collapse; font-size: 11px; }
            th { background-color: #1a365d; color: #fff; padding: 12px 8px; text-align: center; font-weight: bold; border: 1px solid #94a3b8; text-transform: uppercase; font-size: 10px; }
            td { padding: 10px 8px; border: 1px solid #cbd5e1; vertical-align: middle; }
            .row-even { background-color: #f8fafc; } .row-odd { background-color: #fff; } .group-border { border-top: 2px solid #1a365d; }
            .text-left { text-align: left; } .text-center { text-align: center; } .text-right { text-align: right; }
            .lbl-sm { color: #64748b; font-size: 9px; font-weight: 600; } .val-md { color: #0f172a; font-size: 12px; font-weight: bold; }
            .vt-name { color: #1e40af; font-size: 12px; font-weight: bold; display: block; margin-bottom: 2px; } .vt-spec { color: #475569; font-size: 10px; }
            .sl-text { font-size: 11.5px; color: #334155; font-weight: bold; margin-bottom: 4px; display: block; } .kl-text { font-size: 13px; font-weight: bold; display: block; }
            .text-success { color: #15803d !important; } .text-danger { color: #b91c1c !important; }
        </style></head><body>
        <div style="display: flex; align-items: center; padding-bottom: 10px; width: fit-content; margin: 0 auto;">
            <div style="width: 150px; text-align: center;"><img src="https://daidung.com/daidung-content/uploads/2022/11/logo-01.png" style="max-width: 110px;" onerror="this.style.display='none'"></div>
            <div style="flex: 1; padding-left: 20px;">
                <div style="color: #e53e3e; font-size: 16px; font-weight: bold; margin-bottom: 8px;">CÔNG TY CỔ PHẦN CƠ KHÍ CHẾ TẠO ĐẠI DŨNG VŨNG TÀU</div>
                <div style="font-size: 12px; color: #333;">
                    <div style="margin-bottom: 6px;">Đường Số 12, KCN Đông Xuyên, Phường Rạch Dừa, TP. Vũng Tàu, Tỉnh Bà Rịa - Vũng Tàu, VN</div>
                    <div style="display: flex; gap: 30px;"><span>sale@daidung.vn</span><span>(84) 28 3868 1689</span><span>www.daidung.com</span></div>
                </div>
            </div>
        </div>
        <div style="border-bottom: 4px solid #e53e3e; margin-bottom: 20px;"></div>
        <div class="report-header">
            <div class="title-container">
                <h2>${title}</h2>
                <p>NGÀY CẤP: <span style="color: #e53e3e;">${selectedDate}</span> &nbsp;|&nbsp; DỰ ÁN: <span style="color: #e53e3e;">${pSelected === 'ALL' ? 'TẤT CẢ' : pSelected}</span></p>
            </div>
            <div class="meta-container">Ngày xuất:<br>${dateStr}</div>
        </div>
        <table>
            <thead><tr><th style="width:30px;">STT</th><th style="width:100px;">Phiếu | Lệnh</th><th style="width:80px;">Mã VT</th><th>Tên Vật Tư & Quy Cách</th><th style="width:120px;">Yêu Cầu</th><th style="width:120px;">Đã Xuất</th><th style="width:120px;">Còn Lại</th><th style="width:150px;">Tên Dự Án</th></tr></thead>
            <tbody>${bodyHtml}
                <tr style="background-color: #e2e8f0;">
                    <td colspan="4" class="text-right" style="color: #1a365d; font-size: 13px; font-weight: bold; border-top: 2px solid #1a365d;">TỔNG CỘNG:</td>
                    <td class="text-right" style="border-top: 2px solid #1a365d;"><span class="sl-text">${formatN(totalSLYeuCau)} Tấm/Cây</span><span class="kl-text">${formatN(totalKGYeuCau)} KG</span></td>
                    <td class="text-right" style="border-top: 2px solid #1a365d;"><span class="sl-text text-success">${formatN(totalSLDaCap)} Tấm/Cây</span><span class="kl-text text-success">${formatN(totalKGDaCap)} KG</span></td>
                    <td class="text-right" style="border-top: 2px solid #1a365d;"><span class="sl-text text-danger">${formatN(totalSLConThieu)} Tấm/Cây</span><span class="kl-text text-danger">${formatN(totalKGConThieu)} KG</span></td>
                    <td style="border-top: 2px solid #1a365d;"></td>
                </tr>
            </tbody>
        </table></body></html>`;

    openPrintIframe(html);
}

// Xuất Excel toàn bộ dữ liệu đang lọc (không bị thiếu dòng khi phân trang)
function exportToExcel(event, reportType) {
    if (event) event.preventDefault();

    let filename = 'Nhat_Ky_Tong_Hop.xls';
    let headers = [];
    let rows = [];

    if (reportType === 'TON') {
        filename = 'Bao_Cao_Ton_Kho.xls';
        const src = selectedInvKeys.size > 0 ? rawInvData.filter(r => selectedInvKeys.has(getInvKey(r))) : currentInvData;
        headers = ['Phân Nhóm', 'Mã VT', 'Tên Vật Tư', 'Batch', 'K.Lượng Tồn', 'ĐVT', 'S.Lượng', 'ĐVT2', 'Plant', 'Ghi Chú', 'Dự Án'];
        rows = src.map(r => {
            const plantCode = r.plant ? String(r.plant).substring(0, 4) : "";
            return [r.category || '', r.code, r.name, r.batch || '', r.qty, r.unit || 'KG', getCleanAltQty(r.name, r.batch, r.altQty, r.qty), r.altUnit || 'Tấm', plantCode, plantCode.startsWith("10") ? "Chuyển tồn Plant" : "", r.project];
        });
    } else if (reportType === 'NHAP' || reportType === 'XUAT') {
        filename = reportType === 'NHAP' ? 'Chi_Tiet_Nhap_Thep.xls' : 'Chi_Tiet_Xuat_Thep.xls';
        const src = selectedTransKeys.size > 0 ? currentTransDetailData.filter(r => selectedTransKeys.has(getTransKey(r))) : currentTransDetailData;
        headers = ['Ngày', 'Mã VT', 'Tên Vật Tư', 'Quy Cách', 'Loại/Bộ Phận', 'Khối Lượng', 'ĐVT', 'S.Lượng', 'ĐVT2', 'Dự Án'];
        rows = src.map(r => [r.date || '', r.code, r.name, r.spec || '', r.type || reportType, r.qty, r.unit || 'KG', getCleanAltQty(r.name, r.spec, r.altQty, r.qty), r.altUnit || 'Tấm', r.project]);
    } else {
        headers = ['Mã Vật Tư', 'Trạng Thái', 'Tên Vật Tư', 'Quy Cách', 'Ngày', 'Khối Lượng', 'ĐVT', 'SL Tờ/Cây', 'ĐVT2', 'Tên Dự Án'];
        rows = currentTableData.map(r => [r.code, r.type, r.name, r.spec, r.date, r.qty, r.unit, getCleanAltQty(r.name, r.spec, r.altQty, r.qty), r.altUnit, r.project]);
    }

    const tableHtml = `<table><thead><tr>${headers.map(h => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    const template = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
        <head><meta charset="utf-8"><style>table{border-collapse:collapse;font-family:Arial,sans-serif;font-size:12px;}th,td{border:1px solid #000;padding:6px;}th{background:#f2f2f2;font-weight:bold;text-align:center;}</style></head>
        <body>${tableHtml}</body></html>`;

    const blob = new Blob(['\uFEFF', template], { type: 'application/vnd.ms-excel;charset=utf-8' });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
}
