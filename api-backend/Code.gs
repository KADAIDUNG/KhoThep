const SPREADSHEET_ID = "17qHm5WkscBofYR3y0k1lqn-NK-7GYO3y_gBMD-wrEwc";

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

// Hỗ trợ cả JSON API (?action=getSteelData) lẫn giao diện cũ nếu cần
function doGet(e) {
  try {
    const params = (e && e.parameter) ? e.parameter : {};
    if (params.action === "getSteelData") {
      const forceRefresh = params.forceRefresh === "1" || params.forceRefresh === "true";
      const scope = params.scope ? String(params.scope).trim().toLowerCase() : "";
      return jsonResponse_(getSteelData(forceRefresh, scope));
    }
    if (params.action === "ping") {
      return jsonResponse_({ ok: true, time: new Date().toISOString() });
    }
    // Mặc định vẫn trả về JSON để test nhanh trên trình duyệt
    return jsonResponse_(getSteelData(false));
  } catch (err) {
    return jsonResponse_({ error: err.message || String(err) });
  }
}

// Nhận các lệnh lưu dữ liệu từ Web HTML/CSS/JS qua fetch POST (text/plain tránh CORS preflight)
function doPost(e) {
  try {
    const raw = (e && e.postData && e.postData.contents) ? e.postData.contents : "{}";
    const body = JSON.parse(raw);
    const action = body.action;
    let res = "";

    if (action === "saveProgress") {
      res = saveProgressToSheet(body.updates);
    } else if (action === "saveImportPlan") {
      res = saveImportPlanToSheet(body.updates);
    } else if (action === "saveIncoming") {
      res = saveIncomingToSheet(body.updates);
    } else if (action === "saveTransfer") {
      res = saveTransferToSheet(body.updates);
    } else if (action === "saveZ93") {
      res = saveZ93ToSheet(body.updates);
    } else if (action === "saveActualInvAction") {
      res = saveActualInvActionToSheet(body.payload);
    } else if (action === "exportToTempSheet") {
      res = exportToTempSheet(body.spreadsheetId, body.data2D);
    } else {
      return jsonResponse_({ error: "Unknown action: " + action });
    }

    if (res !== "SUCCESS") {
      return jsonResponse_({ error: res });
    }
    return jsonResponse_({ result: "SUCCESS" });
  } catch (err) {
    return jsonResponse_({ error: err.message || String(err) });
  }
}

function getSheetById(ss, gid) {
  const sheets = ss.getSheets();
  for (let i = 0; i < sheets.length; i++) {
    if (sheets[i].getSheetId() == gid) return sheets[i];
  }
  return null;
}

function simplifyProjectName(rawName, skipGrouping = false) {
  if (!rawName) return "Kho Chung";
  let name = rawName.toString().trim().toUpperCase();
  if (!skipGrouping) {
    if (name.includes("APEC S2")) return "DG TN APEC S2 (Tổng Hợp)";
    if (name.includes("SÂN VẬN ĐỘNG HÙNG VƯƠNG") || name.includes("SVĐ HÙNG VƯƠNG")) return "DG TN SVĐ HÙNG VƯƠNG";
    if (name.includes("SÂN BAY PHÚ QUỐC") || name.includes("CẢNG HÀNG KHÔNG QT PHÚ QUỐC")) return "DG TN SÂN BAY PHÚ QUỐC";
    if (name.includes("MOMBASA")) return "DG XK MOMBASA PORT";
  }
  let dgIndex = name.indexOf("DG");
  if (dgIndex !== -1) name = name.substring(dgIndex);
  name = name.replace(/\s+/g, ' ').trim();
  if (name.length > 60) return name.substring(0, 57) + "...";
  return name;
}

const CACHE_TTL_SEC = 180;
const CACHE_CHUNK_SIZE = 90000;

function getCachedSteelData_(prefix) {
  try {
    const p = prefix || "STEEL_DATA";
    const cache = CacheService.getScriptCache();
    const metaRaw = cache.get(p + "_META");
    if (!metaRaw) return null;
    const meta = JSON.parse(metaRaw);
    if (!meta || !meta.chunks) return null;
    const keys = [];
    for (let i = 0; i < meta.chunks; i++) keys.push(p + "_" + i);
    const parts = cache.getAll(keys);
    let json = "";
    for (let i = 0; i < meta.chunks; i++) {
      if (!parts[p + "_" + i]) return null;
      json += parts[p + "_" + i];
    }
    return JSON.parse(json);
  } catch (e) {
    return null;
  }
}

function setCachedSteelData_(data, prefix) {
  try {
    const p = prefix || "STEEL_DATA";
    const json = JSON.stringify(data);
    const chunks = Math.ceil(json.length / CACHE_CHUNK_SIZE);
    if (chunks > 20) return;
    const toPut = {};
    toPut[p + "_META"] = JSON.stringify({ chunks: chunks });
    for (let i = 0; i < chunks; i++) {
      toPut[p + "_" + i] = json.substr(i * CACHE_CHUNK_SIZE, CACHE_CHUNK_SIZE);
    }
    CacheService.getScriptCache().putAll(toPut, CACHE_TTL_SEC);
  } catch (e) {}
}

function clearSteelDataCache_() {
  try {
    const cache = CacheService.getScriptCache();
    ["STEEL_DATA", "STEEL_DATA_MOB"].forEach(p => {
      const metaRaw = cache.get(p + "_META");
      const keys = [p + "_META"];
      if (metaRaw) {
        const meta = JSON.parse(metaRaw);
        if (meta && meta.chunks) {
          for (let i = 0; i < meta.chunks; i++) keys.push(p + "_" + i);
        }
      }
      cache.removeAll(keys);
    });
  } catch (e) {}
}

function getSteelData(forceRefresh, scope) {
  try {
    const isMobile = scope === "mobile";
    const cachePrefix = isMobile ? "STEEL_DATA_MOB" : "STEEL_DATA";
    if (!forceRefresh) {
      const cached = getCachedSteelData_(cachePrefix);
      if (cached) return cached;
      if (isMobile) {
        const fullCached = getCachedSteelData_("STEEL_DATA");
        if (fullCached) {
          const mobSlice = {
            transactions: (fullCached.transactions || []).slice(-800),
            inventory: fullCached.inventory || [],
            progress: fullCached.progress || [],
            importPlan: fullCached.importPlan || [],
            z93: [], incoming: [], transfer: [],
            actualInv: fullCached.actualInv || [],
            masterItems: fullCached.masterItems || []
          };
          setCachedSteelData_(mobSlice, "STEEL_DATA_MOB");
          return mobSlice;
        }
      }
    }

    const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
    const allSheets = ss.getSheets();
    const sheetByGid = {};
    allSheets.forEach(s => { sheetByGid[s.getSheetId()] = s; });

    // 1. TienDo_DB
    let trackingSheet = ss.getSheetByName("TienDo_DB");
    if (!trackingSheet) {
      trackingSheet = ss.insertSheet("TienDo_DB");
      trackingSheet.appendRow(["UniqueKey", "Số Phiếu", "Số Lệnh", "Mã VT", "Quy Cách (Batch)", "SL Đã Cấp", "Vị trí Xưởng", "Vị trí Xuất", "Lần cấp gần nhất", "SL Quy đổi"]);
      trackingSheet.getRange("A1:J1").setFontWeight("bold").setBackground("#f0b067");
    }
    const trackingData = trackingSheet.getDataRange().getDisplayValues();
    let trackingGrouped = {};
    if (trackingData.length > 1) {
      for (let i = 1; i < trackingData.length; i++) {
        let rawKey = String(trackingData[i][0] || "");
        let dupIdx = rawKey.indexOf("_DUP");
        let baseKey = dupIdx !== -1 ? rawKey.substring(0, dupIdx) : rawKey;
        let logs = trackingData[i].slice(10).filter(val => String(val).trim() !== "");
        if (!trackingGrouped[baseKey]) {
          trackingGrouped[baseKey] = { progQty: 0, colO_arr: [], colP_arr: [], lastUpdated: "", manualQty: null, historyLogs: [] };
        }
        let grp = trackingGrouped[baseKey];
        grp.progQty += parseFloat(String(trackingData[i][5] || "").replace(/,/g, '')) || 0;
        if (trackingData[i][6]) grp.colO_arr.push(trackingData[i][6]);
        if (trackingData[i][7]) grp.colP_arr.push(trackingData[i][7]);
        if (trackingData[i][8]) grp.lastUpdated = trackingData[i][8];
        let manQ = parseFloat(trackingData[i][9]) || null;
        if (manQ) grp.manualQty = manQ;
        if (logs.length > 0) grp.historyLogs = grp.historyLogs.concat(logs);
      }
    }

    // 1.1 TienDoNhap_DB
    let importPlanSheet = ss.getSheetByName("TienDoNhap_DB");
    if (!importPlanSheet) {
      importPlanSheet = ss.insertSheet("TienDoNhap_DB");
      importPlanSheet.appendRow(["UniqueKey", "Số Phiếu", "Số Lệnh", "Mã VT", "Quy Cách (Batch)", "SL Đã Nhận", "Ghi Chú", "Người Nhận"]);
      importPlanSheet.getRange("A1:H1").setFontWeight("bold").setBackground("#0284c7");
    }
    const importPlanData = importPlanSheet.getDataRange().getDisplayValues();
    let importPlanGrouped = {};
    if (importPlanData.length > 1) {
      for (let i = 1; i < importPlanData.length; i++) {
        let rawKey = String(importPlanData[i][0] || "");
        let dupIdx = rawKey.indexOf("_DUP");
        let baseKey = dupIdx !== -1 ? rawKey.substring(0, dupIdx) : rawKey;
        if (!importPlanGrouped[baseKey]) importPlanGrouped[baseKey] = { progQty: 0, colO_arr: [], colP_arr: [] };
        let grp = importPlanGrouped[baseKey];
        grp.progQty += parseFloat(String(importPlanData[i][5] || "").replace(/,/g, '')) || 0;
        if (importPlanData[i][6]) grp.colO_arr.push(importPlanData[i][6]);
        if (importPlanData[i][7]) grp.colP_arr.push(importPlanData[i][7]);
      }
    }

    // 1.5 Z93_DB, 1.6 Incoming_DB, 1.7 Transfer_DB (chỉ đọc cho bản PC, bỏ qua cho scope=mobile)
    let z93Map = {}, incTrackingMap = {}, transTrackingMap = {};
    if (!isMobile) {
      let z93Sheet = ss.getSheetByName("Z93_DB");
      if (!z93Sheet) {
        z93Sheet = ss.insertSheet("Z93_DB");
        z93Sheet.appendRow(["UniqueKey", "Số Phiếu (M)", "Số Lệnh (O)", "Mã VT", "SL Đã Xử Lý", "Vị trí Xưởng", "Vị trí Xuất"]);
        z93Sheet.getRange("A1:G1").setFontWeight("bold").setBackground("#9f7aea");
      }
      const z93DataDB = z93Sheet.getDataRange().getDisplayValues();
      if (z93DataDB.length > 1) {
        for (let i = 1; i < z93DataDB.length; i++) {
          let key = z93DataDB[i][0];
          z93Map[key] = { progQty: parseFloat(z93DataDB[i][4].replace(/,/g, '')) || 0, colO: z93DataDB[i][5] || "", colP: z93DataDB[i][6] || "" };
        }
      }

      let incTrackingSheet = ss.getSheetByName("Incoming_DB");
      if (!incTrackingSheet) {
        incTrackingSheet = ss.insertSheet("Incoming_DB");
        incTrackingSheet.appendRow(["UniqueKey", "PO", "IB", "Mã VT", "Batch", "SL Đã Về"]);
        incTrackingSheet.getRange("A1:F1").setFontWeight("bold").setBackground("#10b981");
      }
      const incTrackingData = incTrackingSheet.getDataRange().getValues();
      if (incTrackingData.length > 1) {
        for (let i = 1; i < incTrackingData.length; i++) incTrackingMap[incTrackingData[i][0]] = parseFloat(incTrackingData[i][5]) || 0;
      }

      let transTrackingSheet = ss.getSheetByName("Transfer_DB");
      if (!transTrackingSheet) {
        transTrackingSheet = ss.insertSheet("Transfer_DB");
        transTrackingSheet.appendRow(["UniqueKey", "Mã VT", "Batch", "SL Đã Nhận"]);
        transTrackingSheet.getRange("A1:D1").setFontWeight("bold").setBackground("#d97706");
      }
      const transTrackingData = transTrackingSheet.getDataRange().getValues();
      if (transTrackingData.length > 1) {
        for (let i = 1; i < transTrackingData.length; i++) transTrackingMap[transTrackingData[i][0]] = parseFloat(transTrackingData[i][3]) || 0;
      }
    }

    // 2. Sheet 1 (Thép)
    const sheet1 = allSheets[0];
    const lastRow1 = sheet1.getLastRow();
    const lastCol1 = sheet1.getLastColumn();
    const data1 = lastRow1 > 1 ? sheet1.getRange(1, 1, lastRow1, Math.min(13, lastCol1)).getDisplayValues() : [];
    const valuesGI1 = (lastRow1 > 1 && lastCol1 >= 7) ? sheet1.getRange(1, 7, lastRow1, Math.min(3, lastCol1 - 6)).getValues() : [];

    let transData = [], progressArr = [], importPlanArr = [];
    if (data1.length > 1) {
      let validIndices = [];
      for (let i = 1; i < data1.length; i++) {
        const hasDate = data1[i][5] && String(data1[i][5]).trim() !== "";
        const hasCode = data1[i][1] && String(data1[i][1]).trim() !== "";
        const colLVal = data1[i][11] ? String(data1[i][11]).trim() : "";
        const colMVal = data1[i][12] ? String(data1[i][12]).trim() : "";
        const hasDoc = colLVal !== "" || colMVal !== "";
        const isHdr = colLVal.toLowerCase().includes("material") || colLVal.toLowerCase().includes("phiếu");
        if (hasDate || (hasCode && hasDoc && !isHdr)) validIndices.push(i);
      }

      transData = validIndices.map(i => {
        let r = data1[i], rVal = valuesGI1[i] || [];
        let qty = parseFloat(String(rVal[0] || "").replace(/,/g, '')) || 0;
        let altQty = parseFloat(String(rVal[2] || "").replace(/,/g, '')) || 0;
        let altUnit = r[9] ? r[9].trim() : "Tấm";
        let altUnitCheck = altUnit.toLowerCase();
        if (Math.abs(altQty) >= 1000 && altQty % 1000 === 0 && (altUnitCheck === "tấm" || altUnitCheck === "cây")) altQty = altQty / 1000;

        let typeText = r[2] ? r[2].trim().toUpperCase() : "";
        let type = "Nhập";
        if (typeText.includes("XUẤT") || typeText.includes("XUA")) type = "Xuất";
        else if (typeText.includes("ĐIỀU CHUYỂN")) type = "Điều chuyển";

        return {
          date: r[5] ? r[5].trim() : "",
          project: simplifyProjectName(r[10]),
          plant: r[10] ? String(r[10]).trim().substring(0, 4) : "",
          code: r[1] ? r[1].trim() : "",
          name: r[3] ? r[3].trim() : "",
          spec: r[4] ? r[4].trim() : "",
          type: type, qty: qty, unit: r[7] ? r[7].trim() : "KG", altQty: altQty, altUnit: altUnit
        };
      });

      let progressMap = {}, importMap = {};
      validIndices.forEach(i => {
        let r = data1[i], rVal = valuesGI1[i] || [];
        let colL = r[11] ? String(r[11]).trim() : "";
        let colM = r[12] ? String(r[12]).trim() : "";
        let isHeader = colL.toLowerCase().includes("material") || colL.toLowerCase().includes("phiếu");
        if (isHeader || (colL === "" && colM === "")) return;

        let code = r[1] ? String(r[1]).trim() : "";
        let spec = r[4] ? String(r[4]).trim() : "";
        let typeText = r[2] ? r[2].trim().toUpperCase() : "";
        let originalQtyKG = parseFloat(String(rVal[0] || "").replace(/,/g, '')) || 0;
        let originalQty = parseFloat(String(rVal[2] || "").replace(/,/g, '')) || 0;
        let unitCheck = r[9] ? String(r[9]).trim().toLowerCase() : "tấm";
        if (Math.abs(originalQty) >= 1000 && originalQty % 1000 === 0 && (unitCheck === "tấm" || unitCheck === "cây")) originalQty = originalQty / 1000;
        if (originalQty === 0 && originalQtyKG === 0) return;

        let qty = Math.abs(originalQty), qtyKG = Math.abs(originalQtyKG);
        let safeSpec = spec.replace(/[^a-zA-Z0-9]/g, '_');
        let uniqueKey = colL + "_" + colM + "_" + code + "_" + safeSpec;

        let isNhap = false;
        if (originalQty > 0 || originalQtyKG > 0) isNhap = true;
        else if (originalQty < 0 || originalQtyKG < 0) isNhap = false;
        else {
          let cleanTypeText = typeText.replace("XUẤT XỨ", "").trim();
          if (cleanTypeText.includes("NHẬP") || cleanTypeText.includes("NHA") || cleanTypeText.includes("ĐIỀU CHUYỂN") || cleanTypeText.includes("CHUYỂN BATCH")) isNhap = true;
          else if (cleanTypeText.includes("XUẤT") || cleanTypeText.includes("XUA")) isNhap = false;
          else isNhap = true;
        }

        let itemData = {
          uniqueKey: uniqueKey, category: r[0] ? String(r[0]).trim() : "", date: r[5] ? r[5].trim() : "",
          code: code, name: r[3] ? r[3].trim() : "", spec: spec, qty: qty, qtyKG: qtyKG, hsqd: 0,
          unit: r[9] ? r[9].trim() : (r[7] ? r[7].trim() : "KG"), altUnit: r[9] ? r[9].trim() : "Tấm",
          colL: colL, colM: colM, project: simplifyProjectName(r[10]),
          plant: r[10] ? String(r[10]).trim().substring(0, 4) : "", transType: isNhap ? "NHAP" : "XUAT"
        };

        if (isNhap) {
          const sheetRow = i + 1; // data1[0] = dòng 1 trên Sheet 1 -> data1[i] = dòng (i + 1)
          if (sheetRow < 5088) return; // Phiếu nhập bắt đầu lấy từ dòng 5088 trở đi
          if (!importMap[uniqueKey]) importMap[uniqueKey] = itemData;
          else { importMap[uniqueKey].qty += qty; importMap[uniqueKey].qtyKG += qtyKG; }
        } else {
          if (!progressMap[uniqueKey]) progressMap[uniqueKey] = itemData;
          else { progressMap[uniqueKey].qty += qty; progressMap[uniqueKey].qtyKG += qtyKG; }
        }
      });

      Object.values(importMap).forEach(item => {
        item.hsqd = (item.qty > 0) ? (item.qtyKG / item.qty) : 0;
        let grp = importPlanGrouped[item.uniqueKey];
        item.progQty = grp ? grp.progQty : 0;
        item.colO = grp ? grp.colO_arr.filter(Boolean).join(" | ") : "";
        item.colP = grp ? grp.colP_arr.filter(Boolean).join(" | ") : "";
        importPlanArr.push(item);
      });

      Object.values(progressMap).forEach(item => {
        item.hsqd = (item.qty > 0) ? (item.qtyKG / item.qty) : 0;
        let grp = trackingGrouped[item.uniqueKey];
        if (grp) {
          item.progQty = Math.round(grp.progQty * 1000) / 1000;
          item.colO = grp.colO_arr.filter(Boolean).join(" | ");
          item.colP = grp.colP_arr.filter(Boolean).join(" | ");
          item.lastUpdated = grp.lastUpdated;
          item.manualQty = grp.manualQty;
          item.historyLogs = grp.historyLogs;
        } else {
          item.progQty = 0; item.colO = ""; item.colP = ""; item.lastUpdated = ""; item.manualQty = null; item.historyLogs = [];
        }
        progressArr.push(item);
      });
    }

    // 3. Z93 (bỏ qua cho scope=mobile)
    let z93Arr = [];
    let z93RawSheet = !isMobile ? (sheetByGid[1908215423] || null) : null;
    if (z93RawSheet) {
      const zLastRow = z93RawSheet.getLastRow(), zLastCol = z93RawSheet.getLastColumn();
      const z93RawData = zLastRow > 1 ? z93RawSheet.getRange(1, 1, zLastRow, Math.min(29, zLastCol)).getDisplayValues() : [];
      if (z93RawData.length > 1) {
        z93RawData.shift();
        let seenRows = new Set();
        z93RawData.forEach(r => {
          let isHeader = String(r[12] || "").toLowerCase().includes("material") || String(r[12] || "").toLowerCase().includes("phiếu");
          if (isHeader) return;
          let colM_Z93 = r[12] ? String(r[12]).trim() : "";
          let colO_Z93 = r[14] ? String(r[14]).trim() : "";
          if (colM_Z93 !== "" || colO_Z93 !== "") {
            let code = r[1] ? String(r[1]).trim() : "";
            let name = r[4] ? String(r[4]).trim() : (r[3] ? r[3].trim() : "");
            let spec = r[5] ? String(r[5]).trim() : "";
            let qty = parseFloat(String(r[17] || r[6] || "").replace(/,/g, '')) || 0;
            let altQty = parseFloat(String(r[22] || r[8] || "").replace(/,/g, '')) || 0;
            let unit = r[18] ? String(r[18]).trim() : "KG";
            let altUnit = r[26] ? String(r[26]).trim() : "Tấm";
            let dateVal = r[16] ? String(r[16]).trim() : (r[3] ? String(r[3]).trim() : (r[5] ? String(r[5]).trim() : ""));
            let projVal = simplifyProjectName(r[28] || r[10] || "", true);
            let sign = qty > 0 ? "POS" : "NEG";
            let uniqueKeyZ93 = "Z93_" + colM_Z93 + "_" + colO_Z93 + "_" + code + "_" + spec.replace(/[^a-zA-Z0-9]/g, '_') + "_" + sign;
            if (seenRows.has(uniqueKeyZ93)) return;
            seenRows.add(uniqueKeyZ93);
            let tracked = z93Map[uniqueKeyZ93] || { progQty: 0, colO: "", colP: "" };
            z93Arr.push({
              uniqueKey: uniqueKeyZ93, date: dateVal, code: code, name: name, spec: spec, qty: qty, altQty: altQty,
              altUnit: altUnit, progQty: tracked.progQty, colO_val: tracked.colO, colP_val: tracked.colP,
              unit: unit, colL: colM_Z93, colN: colO_Z93, project: projVal
            });
          }
        });
      }
    }

    // 4. zmm07 (Tồn kho & Điều chuyển Block)
    const sheet2 = allSheets[1];
    const isSheet2Master = sheet2 && sheet2.getSheetId() == 1647974832;
    const s2LastRow = sheet2 ? sheet2.getLastRow() : 0;
    const s2LastCol = sheet2 ? sheet2.getLastColumn() : 0;
    const data2 = s2LastRow > 1 ? sheet2.getRange(1, 1, s2LastRow, Math.min(12, s2LastCol)).getDisplayValues() : [];
    let invData = [], transferArr = [], masterItemsArr = [];

    if (data2.length > 1) {
      data2.shift();
      data2.filter(r => r[1] && r[1].trim() !== "").forEach(r => {
        let category = r[0] ? r[0].trim() : "", code = r[1] ? r[1].trim() : "", rawName = r[2] ? r[2].trim() : "";
        let name = rawName, batch = r[3] ? r[3].trim() : "";
        let qty = parseFloat(String(r[5] || "").replace(/,/g, '')) || 0;
        let blockQty = parseFloat(String(r[4] || "").replace(/,/g, '')) || 0;
        let altQty = parseFloat(String(r[7] || "").replace(/,/g, '')) || 0;
        let altUnit = r[8] ? r[8].trim() : "Tấm";
        let project = simplifyProjectName(r[9]);
        let plant = r[10] ? String(r[10]).trim() : "";
        let sloc = r[11] ? String(r[11]).trim() : "";

        // SL quy đổi chỉ tính theo tồn UU (không tính phần tồn Block)
        let uuAltQty = 0;
        if (qty <= 0) {
          uuAltQty = 0;
        } else if (blockQty > 0 && (qty + blockQty) > 0 && altQty > 0) {
          uuAltQty = Math.round((altQty * (qty / (qty + blockQty))) * 100) / 100;
        } else {
          uuAltQty = altQty;
        }

        if (isSheet2Master) masterItemsArr.push({ code: code, name: rawName, batch: batch, project: project });
        let plantCode = plant.substring(0, 4);
        if (plantCode.endsWith("09") && sloc === "3705" && !name.toLowerCase().includes("k.gửi")) name = name + " (K.gửi)";

        invData.push({ category: category, code: code, name: name, batch: batch, qty: qty, blockQty: blockQty, unit: "KG", altQty: uuAltQty, totalAltQty: altQty, altUnit: altUnit, project: project, plant: plant });

        if (!isMobile && blockQty > 0) {
          let totalWeight = blockQty + qty, blockAltQty = 0;
          if (totalWeight > 0 && altQty > 0) blockAltQty = Math.round((blockQty / (totalWeight / altQty)) * 100) / 100;
          let uniqueKeyTrans = "TRANS_" + code + "_" + batch.replace(/[^a-zA-Z0-9]/g, '_') + "_" + project.replace(/[\s\W]/g, "");
          transferArr.push({
            uniqueKey: uniqueKeyTrans, code: code, name: name, batch: batch,
            qty: blockAltQty, rcvQty: transTrackingMap[uniqueKeyTrans] || 0, unit: altUnit,
            altQty: blockQty, altUnit: altUnit, project: project
          });
        }
      });
    }

    // 5. Kế hoạch hàng về (gid = 1287302162, bỏ qua cho scope=mobile)
    let incomingArr = [];
    let incomingRawSheet = !isMobile ? (sheetByGid[1287302162] || null) : null;
    if (incomingRawSheet) {
      const incLastRow = incomingRawSheet.getLastRow(), incLastCol = incomingRawSheet.getLastColumn();
      const incomingRawData = incLastRow > 1 ? incomingRawSheet.getRange(1, 1, incLastRow, Math.min(17, incLastCol)).getDisplayValues() : [];
      if (incomingRawData.length > 1) {
        incomingRawData.shift();
        let incMap = {};
        incomingRawData.forEach(r => {
          let dateVal = r[0] ? String(r[0]).trim() : "", ib = r[1] ? String(r[1]).trim() : "";
          let code = r[6] ? String(r[6]).trim() : "", batch = r[10] ? String(r[10]).trim() : "", po = r[16] ? String(r[16]).trim() : "";
          if (!dateVal && !code && !po) return;
          let uniqueKeyInc = ib + "_" + code + "_" + batch.replace(/[^a-zA-Z0-9]/g, '_') + "_" + po;
          let qty = parseFloat(String(r[8] || "0").replace(/,/g, '')) || 0;
          if (!incMap[uniqueKeyInc]) {
            incMap[uniqueKeyInc] = {
              uniqueKey: uniqueKeyInc, date: dateVal, ib: ib,
              supplier: r[2] ? String(r[2]).trim() : "", receiver: r[4] ? String(r[4]).trim() : "",
              code: code, name: r[7] ? String(r[7]).trim() : "", qty: 0,
              rcvQty: incTrackingMap[uniqueKeyInc] || 0, unit: r[9] ? String(r[9]).trim() : "KG",
              batch: batch, po: po, project: simplifyProjectName(r[15])
            };
          }
          incMap[uniqueKeyInc].qty += qty;
        });
        incomingArr = Object.values(incMap);
      }
    }

    // 6. Tồn kho thực tế (gid = 1298257232)
    let actualInvArr = [];
    let actualInvSheet = sheetByGid[1298257232] || null;
    if (actualInvSheet) {
      const actLastRow = actualInvSheet.getLastRow(), actLastCol = actualInvSheet.getLastColumn();
      const actualInvData = actLastRow > 1 ? actualInvSheet.getRange(1, 1, actLastRow, Math.min(6, actLastCol)).getValues() : [];
      if (actualInvData.length > 1) {
        actualInvData.shift();
        actualInvData.forEach(r => {
          let location = r[0] ? String(r[0]).trim() : "";
          if (!location) return;
          actualInvArr.push({
            location: location, code: r[1] ? String(r[1]).trim() : "", name: r[2] ? String(r[2]).trim() : "",
            project: simplifyProjectName(r[3]), batch: r[4] ? String(r[4]).trim() : "", qty: parseFloat(r[5]) || 0
          });
        });
      }
    }

    const result = {
      transactions: isMobile && transData.length > 800 ? transData.slice(-800) : transData,
      inventory: invData, progress: progressArr,
      importPlan: importPlanArr, z93: z93Arr, incoming: incomingArr,
      transfer: transferArr, actualInv: actualInvArr, masterItems: masterItemsArr
    };
    setCachedSteelData_(result, cachePrefix);
    return result;
  } catch (e) {
    throw new Error("Lỗi kết nối trang tính: " + e.message);
  }
}

function saveProgressToSheet(updates) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    if (!updates || !Array.isArray(updates)) return "Dữ liệu gửi lên rỗng hoặc sai định dạng!";
    const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
    const trackingSheet = ss.getSheetByName("TienDo_DB");
    if (!trackingSheet) return "Không tìm thấy Sheet TienDo_DB!";
    const actualInvSheet = getSheetById(ss, 1298257232);

    let trackingData = trackingSheet.getDataRange().getValues();
    let rowMap = {}, oldAllocations = {};
    for (let i = 1; i < trackingData.length; i++) {
      rowMap[trackingData[i][0]] = i;
      oldAllocations[trackingData[i][0]] = String(trackingData[i][7] || "");
    }
    let maxCols = Math.max(trackingData[0].length, 10);

    let invData = [], colFValues = [];
    if (actualInvSheet) {
      invData = actualInvSheet.getDataRange().getValues();
      if (invData.length > 0) colFValues = actualInvSheet.getRange(1, 6, invData.length, 1).getValues();
    }

    function parseAlloc(str) {
      let res = {};
      if (!str) return res;
      String(str).split(/[|,]/).forEach(p => {
        if (p.includes('[Nhận bù') || p.includes('[Đã bù')) return;
        let match = p.match(/(.+?)\s*\(\s*(\d+(?:\.\d+)?)\s*\)/);
        if (match) res[match[1].trim()] = (res[match[1].trim()] || 0) + parseFloat(match[2]);
      });
      return res;
    }

    const timestamp = Utilities.formatDate(new Date(), "GMT+7", "dd/MM/yyyy HH:mm");
    let invModified = false;

    updates.forEach(u => {
      let rIdx = rowMap[u.uniqueKey];
      let oldMap = parseAlloc(oldAllocations[u.uniqueKey] || "");
      let newMap = parseAlloc(u.colP || "");
      if (actualInvSheet && invData.length > 0) {
        let allLocs = new Set([...Object.keys(oldMap), ...Object.keys(newMap)]);
        allLocs.forEach(loc => {
          let diff = (newMap[loc] || 0) - (oldMap[loc] || 0);
          if (diff !== 0) {
            for (let r = 1; r < invData.length; r++) {
              if (String(invData[r][0] || "").trim() === loc && String(invData[r][1] || "").trim() === String(u.code).trim()) {
                colFValues[r][0] = (parseFloat(colFValues[r][0]) || 0) - diff;
                invModified = true;
                break;
              }
            }
          }
        });
      }

      if (rIdx !== undefined) {
        trackingData[rIdx][5] = u.progQty;
        trackingData[rIdx][6] = u.colO;
        trackingData[rIdx][7] = u.colP;
        trackingData[rIdx][8] = timestamp;
        trackingData[rIdx][9] = u.manualQty || "";
        if (u.historyLog) {
          let placed = false;
          for (let c = 10; c < trackingData[rIdx].length; c++) {
            if (String(trackingData[rIdx][c]).trim() === "") { trackingData[rIdx][c] = u.historyLog; placed = true; break; }
          }
          if (!placed) {
            trackingData[rIdx].push(u.historyLog);
            if (trackingData[rIdx].length > maxCols) maxCols = trackingData[rIdx].length;
          }
        }
      } else {
        let newRow = [u.uniqueKey, u.colL, u.colM, u.code, u.spec, u.progQty, u.colO, u.colP, timestamp, u.manualQty || ""];
        if (u.historyLog) newRow.push(u.historyLog);
        trackingData.push(newRow);
        if (newRow.length > maxCols) maxCols = newRow.length;
      }
    });

    trackingData[0][8] = "Lần cấp gần nhất";
    trackingData[0][9] = "SL Quy đổi";
    for (let c = 10; c < maxCols; c++) { if (!trackingData[0][c]) trackingData[0][c] = "Lần " + (c - 9); }
    trackingData.forEach(row => { while (row.length < maxCols) row.push(""); });
    trackingSheet.getRange(1, 1, trackingData.length, maxCols).setValues(trackingData);
    if (actualInvSheet && invModified) actualInvSheet.getRange(1, 6, colFValues.length, 1).setValues(colFValues);

    clearSteelDataCache_();
    return "SUCCESS";
  } catch (e) {
    return "Lỗi Apps Script: " + e.message;
  } finally {
    lock.releaseLock();
  }
}

function saveImportPlanToSheet(updates) {
  try {
    if (!updates || !Array.isArray(updates)) return "Dữ liệu gửi lên rỗng hoặc sai định dạng!";
    const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
    const trackingSheet = ss.getSheetByName("TienDoNhap_DB");
    if (!trackingSheet) return "Không tìm thấy Sheet TienDoNhap_DB!";
    const actualInvSheet = getSheetById(ss, 1298257232);

    const data = trackingSheet.getDataRange().getValues();
    let rowMap = {}, oldAllocations = {};
    for (let i = 1; i < data.length; i++) {
      rowMap[data[i][0]] = i + 1;
      oldAllocations[data[i][0]] = String(data[i][6] || "");
    }
    let invData = actualInvSheet ? actualInvSheet.getDataRange().getValues() : [];

    function parseAlloc(str) {
      let res = {};
      if (!str) return res;
      String(str).split(/[|,]/).forEach(p => {
        if (p.includes('[Nhận bù') || p.includes('[Đã bù')) return;
        let match = p.match(/(.+?)\s*\(\s*(\d+(?:\.\d+)?)\s*\)/);
        if (match) res[match[1].trim()] = (res[match[1].trim()] || 0) + parseFloat(match[2]);
      });
      return res;
    }

    let invModified = false, newInvRows = [], trackingModified = false, newTrackingRows = [];
    updates.forEach(u => {
      let targetRow = rowMap[u.uniqueKey];
      let oldMap = parseAlloc(oldAllocations[u.uniqueKey] || "");
      let newMap = parseAlloc(u.colO || "");
      if (targetRow) {
        const idx = targetRow - 1;
        data[idx][5] = u.progQty;
        data[idx][6] = u.colO;
        data[idx][7] = u.colP;
        trackingModified = true;
      } else {
        newTrackingRows.push([u.uniqueKey, u.colL, u.colM, u.code, u.spec, u.progQty, u.colO, u.colP]);
      }

      if (actualInvSheet) {
        let allLocs = new Set([...Object.keys(oldMap), ...Object.keys(newMap)]);
        allLocs.forEach(loc => {
          let diff = (newMap[loc] || 0) - (oldMap[loc] || 0);
          if (diff !== 0) {
            let foundExisting = false;
            for (let r = 1; r < invData.length; r++) {
              if (String(invData[r][0] || "").trim() === loc && String(invData[r][1] || "").trim() === String(u.code).trim()) {
                invData[r][5] = (parseFloat(invData[r][5]) || 0) + diff;
                invModified = true;
                foundExisting = true;
                break;
              }
            }
            if (!foundExisting && diff > 0) newInvRows.push([loc, u.code, u.name, u.project, u.spec, diff]);
          }
        });
      }
    });

    if (trackingModified && data.length > 1) {
      const colFGH = data.slice(1).map(r => [r[5], r[6], r[7]]);
      trackingSheet.getRange(2, 6, colFGH.length, 3).setValues(colFGH);
    }
    if (newTrackingRows.length > 0) {
      trackingSheet.getRange(trackingSheet.getLastRow() + 1, 1, newTrackingRows.length, 8).setValues(newTrackingRows);
    }

    if (actualInvSheet) {
      if (invModified && invData.length > 1) {
        const colF = invData.slice(1).map(r => [r[5]]);
        actualInvSheet.getRange(2, 6, colF.length, 1).setValues(colF);
      }
      if (newInvRows.length > 0) actualInvSheet.getRange(actualInvSheet.getLastRow() + 1, 1, newInvRows.length, 6).setValues(newInvRows);
    }

    SpreadsheetApp.flush();
    clearSteelDataCache_();
    return "SUCCESS";
  } catch (e) {
    return "Lỗi Apps Script: " + e.message;
  }
}

function saveIncomingToSheet(updates) {
  try {
    if (!updates || !Array.isArray(updates)) return "Dữ liệu gửi lên rỗng hoặc sai định dạng!";
    const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
    const trackingSheet = ss.getSheetByName("Incoming_DB");
    if (!trackingSheet) return "Không tìm thấy Sheet Incoming_DB!";
    const data = trackingSheet.getDataRange().getValues();
    let rowMap = {};
    for (let i = 1; i < data.length; i++) rowMap[data[i][0]] = i + 1;
    updates.forEach(u => {
      let targetRow = rowMap[u.uniqueKey];
      if (targetRow) trackingSheet.getRange(targetRow, 6).setValue(u.rcvQty);
      else trackingSheet.appendRow([u.uniqueKey, u.po, u.ib, u.code, u.batch, u.rcvQty]);
    });
    clearSteelDataCache_();
    return "SUCCESS";
  } catch (e) {
    return "Lỗi Apps Script: " + e.message;
  }
}

function saveTransferToSheet(updates) {
  try {
    if (!updates || !Array.isArray(updates)) return "Dữ liệu gửi lên rỗng hoặc sai định dạng!";
    const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
    const trackingSheet = ss.getSheetByName("Transfer_DB");
    if (!trackingSheet) return "Không tìm thấy Sheet Transfer_DB!";
    const data = trackingSheet.getDataRange().getValues();
    let rowMap = {};
    for (let i = 1; i < data.length; i++) rowMap[data[i][0]] = i + 1;
    updates.forEach(u => {
      let targetRow = rowMap[u.uniqueKey];
      if (targetRow) trackingSheet.getRange(targetRow, 4).setValue(u.rcvQty);
      else trackingSheet.appendRow([u.uniqueKey, u.code, u.batch, u.rcvQty]);
    });
    clearSteelDataCache_();
    return "SUCCESS";
  } catch (e) {
    return "Lỗi Apps Script: " + e.message;
  }
}

function saveZ93ToSheet(updates) {
  try {
    const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
    const trackingSheet = ss.getSheetByName("Z93_DB");
    if (!trackingSheet) return "Lỗi: Không tìm thấy Sheet Z93_DB";
    const data = trackingSheet.getDataRange().getValues();
    let rowMap = {};
    for (let i = 1; i < data.length; i++) rowMap[data[i][0]] = i + 1;
    updates.forEach(u => {
      let targetRow = rowMap[u.uniqueKey];
      if (targetRow) trackingSheet.getRange(targetRow, 5, 1, 3).setValues([[u.progQty, u.colO_val, u.colP_val]]);
      else trackingSheet.appendRow([u.uniqueKey, u.colL, u.colN, u.code, u.progQty, u.colO_val, u.colP_val]);
    });
    clearSteelDataCache_();
    return "SUCCESS";
  } catch (e) {
    throw new Error(e.message);
  }
}

// ====================================================================
// HÀM PHÂN BỔ / SỬA / CHUYỂN Ô / XÓA TỒN KHO THỰC TẾ TỪ KHO 3D
// ====================================================================
function saveActualInvActionToSheet(payload) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    if (!payload || !payload.op) return "Thiếu tham số thao tác!";
    const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
    const sheet = getSheetById(ss, 1298257232);
    if (!sheet) return "Không tìm thấy sheet tồn kho thực tế!";

    const data = sheet.getDataRange().getValues();
    const norm = (v) => String(v || "").trim().toUpperCase();

    function findRow(loc, code, batch) {
      for (let r = 1; r < data.length; r++) {
        if (norm(data[r][0]) === norm(loc) && norm(data[r][1]) === norm(code) && norm(data[r][4]) === norm(batch)) {
          return r;
        }
      }
      return -1;
    }

    const op = payload.op;
    const qty = parseFloat(payload.qty) || 0;

    if (op === "syncBay" && Array.isArray(payload.syncLocs)) {
      // Đồng bộ chính xác thứ tự từng tầng/tờ thép từ dưới lên (STT 1 -> STT N) cho các ô thay đổi
      payload.syncLocs.forEach(group => {
        const targetLoc = norm(group.loc);
        if (!targetLoc) return;
        for (let r = data.length - 1; r >= 1; r--) {
          if (norm(data[r][0]) === targetLoc) {
            sheet.deleteRow(r + 1);
            data.splice(r, 1);
          }
        }
        const rowsToAdd = (group.items || []).filter(it => (parseFloat(it.qty) || 0) > 0).map(it => [
          group.loc, it.code || "", it.name || "", it.project || "", it.batch || "", parseFloat(it.qty) || 0
        ]);
        if (rowsToAdd.length > 0) {
          sheet.getRange(sheet.getLastRow() + 1, 1, rowsToAdd.length, 6).setValues(rowsToAdd);
        }
      });
    } else if (op === "add") {
      const idx = findRow(payload.toLoc, payload.code, payload.batch);
      if (idx !== -1) {
        const nextQty = (parseFloat(data[idx][5]) || 0) + qty;
        sheet.getRange(idx + 1, 6).setValue(nextQty);
      } else {
        sheet.appendRow([payload.toLoc, payload.code, payload.name || "", payload.project || "", payload.batch || "", qty]);
      }
    } else if (op === "update") {
      const idx = findRow(payload.fromLoc, payload.code, payload.batch);
      if (idx !== -1) {
        sheet.getRange(idx + 1, 6).setValue(qty);
      } else {
        sheet.appendRow([payload.fromLoc, payload.code, payload.name || "", payload.project || "", payload.batch || "", qty]);
      }
    } else if (op === "delete") {
      const idx = findRow(payload.fromLoc, payload.code, payload.batch);
      if (idx !== -1) {
        sheet.deleteRow(idx + 1);
      }
    } else if (op === "move") {
      const srcIdx = findRow(payload.fromLoc, payload.code, payload.batch);
      if (srcIdx !== -1) {
        const remain = Math.max(0, (parseFloat(data[srcIdx][5]) || 0) - qty);
        sheet.getRange(srcIdx + 1, 6).setValue(remain);
        data[srcIdx][5] = remain;
      }
      const dstIdx = findRow(payload.toLoc, payload.code, payload.batch);
      if (dstIdx !== -1) {
        const nextDst = (parseFloat(data[dstIdx][5]) || 0) + qty;
        sheet.getRange(dstIdx + 1, 6).setValue(nextDst);
      } else {
        sheet.appendRow([payload.toLoc, payload.code, payload.name || "", payload.project || "", payload.batch || "", qty]);
      }
    }

    clearSteelDataCache_();
    return "SUCCESS";
  } catch (e) {
    return "Lỗi Apps Script: " + e.message;
  } finally {
    lock.releaseLock();
  }
}

function exportToTempSheet(spreadsheetId, data2D) {
  try {
    var ss = SpreadsheetApp.openById(spreadsheetId);
    var sheet = ss.getSheets()[0];
    sheet.clear();
    if (data2D && data2D.length > 0) {
      sheet.getRange(1, 1, data2D.length, data2D[0].length).setValues(data2D);
      sheet.getRange(1, 1, 1, data2D[0].length).setFontWeight("bold").setBackground("#1a365d").setFontColor("white").setHorizontalAlignment("center");
      sheet.autoResizeColumns(1, data2D[0].length);
    }
    return "SUCCESS";
  } catch (e) {
    throw new Error(e.toString());
  }
}
