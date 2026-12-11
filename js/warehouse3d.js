// ============================================================
// KHO 3D DIGITAL TWIN — BÃI THÉP DDC SHIPYARD (PHOTOREALISTIC PBR)
// - PMREM Sky Environment Reflections (phản chiếu ánh sáng lên thép thật)
// - PBR BumpMap + RoughnessMap cho đá dăm, thép tấm cán nóng, ống thép, mái tôn sóng, vỏ tàu
// - Bảng màu công nghiệp ngoài trời chân thực (khử màu nhựa/hoạt hình)
// - 2 Cẩu trục cam 30T giàn không gian chi tiết + biển hiệu Đại Dũng + bảng an toàn + vỏ tàu + cây tán tự nhiên
// ============================================================

window.Warehouse3D = (function () {
    let scene, camera, renderer, controls;
    let containerEl = null;
    let isInitialized = false;
    let isRunning = false;
    let animFrameId = null;

    let bayMeshes = [];
    let bayRecords = new Map();
    let otherZonesMap = new Map();
    let animatedTrolleys = [];
    let clock = null;

    // Shared PBR Textures (Diffuse + Bump)
    let T = {};

    let selectedBayId = null;
    let activeInspectorLoc = null;
    let hoveredBayId = null;
    let focusedCode = null;
    let xrayMatchedBayIds = new Set();
    let highlightGroup = null;
    let sheetSliceGroup = null;
    let sheetSliceBayId = null;
    let activeHighlightedStt = null;
    let searchSliceGroup = null;
    let searchSliceMat = null;
    let searchArrowRefs = [];
    let selected3dThick = new Set();
    let filterMatchedBayIds = new Set();
    let filterMatchedRangesByBay = new Map();
    let hasActive3dFilter = false;
    let inspectorTab = 'sheets'; // 'sheets' (Từng tờ STT 1->N) | 'layers' (Theo tầng mã + đảo tầng)
    let inspectorSttAsc = true;  // true: STT 1 (Đáy) -> Đỉnh | false: Đỉnh -> STT 1 (Đáy)
    let inspectorSheetLimit = 160;
    let inspectorSttFilter = '';
    let editingLayerIdx = -1;
    let locatorPin = null;
    let locatorPinBaseY = 3.2;
    let highlightedPlateMats = [];
    let autoRotate = false;
    let colorMode = 'zone'; // 'zone' (PBR thật) | 'heat' (X-Ray Heatmap)
    let searchQuery = '';
    let camLerp = null;
    let pointerDownPos = { x: 0, y: 0 };

    function stripAccents(str) {
        return String(str || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
    }

    const raycaster = typeof THREE !== 'undefined' ? new THREE.Raycaster() : null;
    const pointer = typeof THREE !== 'undefined' ? new THREE.Vector2() : null;

    // Kích thước thực tế bãi thép (1 đơn vị = 1 mét):
    // Tổng dài 150m | Tổng rộng 18m (Ray trái -9m -> Ray phải +9m)
    // Khoảng cách từ đường ray vào bãi thép = 1m mỗi bên (bãi thép từ -8m..-2m và +2m..+8m)
    // Đường đi giữa rộng 4m (-2m..+2m)
    const YARD_LENGTH = 150;
    const YARD_WIDTH = 18;
    const RAIL_CLEARANCE = 1.0;
    const AISLE_W = 4.0;
    const GAP_X = 0.4;
    const SIDE_ZONE_W = (YARD_WIDTH - AISLE_W - RAIL_CLEARANCE * 2) / 2; // 6.0m mỗi bên
    const BAY_W = (SIDE_ZONE_W - GAP_X) / 2; // 2.8m mỗi ô
    const ROWS = 13;
    const BAY_D = 10.65; // 13 * 10.65 + 12 * 0.72 = 147.09m (nằm gọn trong bãi dài 150m)
    const GAP_Z = 0.72;

    const COL_X = [
        -(AISLE_W / 2) - BAY_W * 1.5 - GAP_X, // -6.6m (B: -8.0m .. -5.2m)
        -(AISLE_W / 2) - BAY_W * 0.5,          // -3.4m (B2: -4.8m .. -2.0m)
        +(AISLE_W / 2) + BAY_W * 0.5,          // +3.4m (A1: +2.0m .. +4.8m)
        +(AISLE_W / 2) + BAY_W * 1.5 + GAP_X   // +6.6m (A2: +5.2m .. +8.0m)
    ];

    function rowToZ(rowIdx) {
        const totalDepth = ROWS * BAY_D + (ROWS - 1) * GAP_Z;
        return -totalDepth / 2 + BAY_D / 2 + rowIdx * (BAY_D + GAP_Z);
    }

    // Khoảng trống 4 ô đầu bãi bên trái (r=11..12) dựng Nhà Kho; 10 hàng còn lại (r=1..10) là B-1..10 & B2-1..10 (bỏ B-11, B2-11, B-12, B2-12)
    const WH_TOP_Z = rowToZ(11) - BAY_D / 2;
    const WH_BOT_Z = rowToZ(12) + BAY_D / 2;
    const WH_CENTER_Z = (WH_TOP_Z + WH_BOT_Z) / 2;
    const WH_DEPTH = WH_BOT_Z - WH_TOP_Z;           // ~22.02m (đúng diện tích 4 ô đầu bãi)
    const WH_WIDTH = BAY_W * 2 + GAP_X;             // 6.0m
    const WH_CENTER_X = (COL_X[0] + COL_X[1]) / 2;  // -5.0m

    function normalizeLocKey(str) {
        return String(str || '').trim().toUpperCase().replace(/\s+/g, ' ');
    }

    // ==================== PHOTOREALISTIC PROCEDURAL PBR MAPS ====================
    function makeCheckerFloorTexture() {
        const c = document.createElement('canvas'); c.width = 512; c.height = 512;
        const ctx = c.getContext('2d');
        const cells = 4;
        const step = 512 / cells;
        for (let y = 0; y < cells; y++) {
            for (let x = 0; x < cells; x++) {
                ctx.fillStyle = (x + y) % 2 === 0 ? '#111622' : '#181f2e';
                ctx.fillRect(x * step, y * step, step, step);
            }
        }
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
        ctx.lineWidth = 2;
        for (let i = 0; i <= cells; i++) {
            ctx.beginPath(); ctx.moveTo(i * step, 0); ctx.lineTo(i * step, 512); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(0, i * step); ctx.lineTo(512, i * step); ctx.stroke();
        }
        const tex = new THREE.CanvasTexture(c);
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(48, 48);
        tex.anisotropy = 8;
        tex.encoding = THREE.sRGBEncoding;
        return tex;
    }

    function makeRoadTexture() {
        const c = document.createElement('canvas'); c.width = 512; c.height = 512;
        const ctx = c.getContext('2d');
        // Mặt đường nhựa / bê tông xám thực tế
        ctx.fillStyle = '#3a3f47';
        ctx.fillRect(0, 0, 512, 512);
        for (let i = 0; i < 16000; i++) {
            const x = Math.random() * 512, y = Math.random() * 512;
            const v = 45 + Math.floor(Math.random() * 34);
            ctx.fillStyle = `rgb(${v},${v + 1},${v + 3})`;
            ctx.fillRect(x, y, 1.8, 1.8);
        }
        // Vệt bánh xe nhẹ
        ctx.fillStyle = 'rgba(20, 22, 26, 0.22)';
        ctx.fillRect(110, 0, 68, 512);
        ctx.fillRect(334, 0, 68, 512);
        // Vạch biên đường màu vàng công nghiệp 2 bên
        ctx.fillStyle = '#eab308';
        ctx.fillRect(18, 0, 12, 512);
        ctx.fillRect(482, 0, 12, 512);
        // Vạch tim đường đứt nét màu trắng ở giữa
        ctx.fillStyle = 'rgba(241, 245, 249, 0.85)';
        ctx.fillRect(250, 40, 12, 180);
        ctx.fillRect(250, 296, 12, 180);

        const tex = new THREE.CanvasTexture(c);
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(1, 30);
        tex.anisotropy = 8;
        tex.encoding = THREE.sRGBEncoding;
        return tex;
    }

    function makeWeatheredSteelMaps(isPipe = false) {
        const c = document.createElement('canvas'); c.width = 512; c.height = 512;
        const b = document.createElement('canvas'); b.width = 512; b.height = 512;
        const ctx = c.getContext('2d'), bctx = b.getContext('2d');

        // Tông thép cán nóng ánh bạc sáng nổi bật trên nền đen
        const g = ctx.createLinearGradient(0, 0, 512, 512);
        g.addColorStop(0, '#9aa8b8');
        g.addColorStop(0.45, '#cfd9e3');
        g.addColorStop(1, '#7c8b9c');
        ctx.fillStyle = g; ctx.fillRect(0, 0, 512, 512);
        bctx.fillStyle = '#808080'; bctx.fillRect(0, 0, 512, 512);

        // Chút vệt ánh đồng/cán thép nhẹ tạo cảm giác kim loại thật
        for (let i = 0; i < 45; i++) {
            const rx = Math.random() * 512, ry = Math.random() * 512, rr = 18 + Math.random() * 55;
            const rg = ctx.createRadialGradient(rx, ry, 2, rx, ry, rr);
            rg.addColorStop(0, 'rgba(148, 102, 62, 0.14)');
            rg.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = rg; ctx.fillRect(0, 0, 512, 512);
        }
        // Vệt xước phay kim loại sáng bắt đèn
        for (let i = 0; i < 2400; i++) {
            const x = Math.random() * 512, y = Math.random() * 512;
            const len = 14 + Math.random() * 52;
            ctx.fillStyle = Math.random() > 0.45
                ? `rgba(255, 255, 255, ${0.08 + Math.random() * 0.14})`
                : `rgba(45, 55, 72, ${0.06 + Math.random() * 0.1})`;
            ctx.fillRect(x, y, len, 1.4);
            const bv = 90 + Math.floor(Math.random() * 80);
            bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
            bctx.fillRect(x, y, len, 1.4);
        }
        const map = new THREE.CanvasTexture(c);
        const bump = new THREE.CanvasTexture(b);
        [map, bump].forEach(t => { t.wrapS = t.wrapT = THREE.RepeatWrapping; });
        map.encoding = THREE.sRGBEncoding;
        return { map, bump };
    }

    function makeCorrugatedRoofMaps(hexColor, isWhitePaint = false) {
        const c = document.createElement('canvas'); c.width = 256; c.height = 256;
        const b = document.createElement('canvas'); b.width = 256; b.height = 256;
        const ctx = c.getContext('2d'), bctx = b.getContext('2d');
        ctx.fillStyle = hexColor; ctx.fillRect(0, 0, 256, 256);
        for (let x = 0; x < 256; x += 8) {
            ctx.fillStyle = isWhitePaint ? 'rgba(100,116,139,0.11)' : 'rgba(0,0,0,0.22)';
            ctx.fillRect(x, 0, 3, 256);
            ctx.fillStyle = isWhitePaint ? 'rgba(255,255,255,0.65)' : 'rgba(255,255,255,0.12)';
            ctx.fillRect(x + 3, 0, 2, 256);
            bctx.fillStyle = '#303030'; bctx.fillRect(x, 0, 4, 256);
            bctx.fillStyle = '#e0e0e0'; bctx.fillRect(x + 4, 0, 4, 256);
        }
        const map = new THREE.CanvasTexture(c);
        const bump = new THREE.CanvasTexture(b);
        [map, bump].forEach(t => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(6, 4); });
        map.encoding = THREE.sRGBEncoding;
        return { map, bump };
    }

    function makeShipHullMaps() {
        const c = document.createElement('canvas'); c.width = 512; c.height = 256;
        const b = document.createElement('canvas'); b.width = 512; b.height = 256;
        const ctx = c.getContext('2d'), bctx = b.getContext('2d');
        const g = ctx.createLinearGradient(0, 0, 0, 256);
        g.addColorStop(0, '#7c4529'); g.addColorStop(0.55, '#683a24'); g.addColorStop(1, '#43271a');
        ctx.fillStyle = g; ctx.fillRect(0, 0, 512, 256);
        bctx.fillStyle = '#808080'; bctx.fillRect(0, 0, 512, 256);

        // Đường hàn ghép tấm vỏ tàu
        ctx.strokeStyle = 'rgba(35,20,12,0.55)'; ctx.lineWidth = 2;
        bctx.strokeStyle = '#c8c8c8'; bctx.lineWidth = 2;
        for (let y = 32; y < 256; y += 32) {
            ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(512, y); ctx.stroke();
            bctx.beginPath(); bctx.moveTo(0, y); bctx.lineTo(512, y); bctx.stroke();
        }
        for (let x = 64; x < 512; x += 64) {
            ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 256); ctx.stroke();
        }
        // Vệt gỉ chảy dọc vỏ tàu
        for (let i = 0; i < 120; i++) {
            ctx.fillStyle = `rgba(145, 72, 32, ${0.12 + Math.random() * 0.22})`;
            ctx.fillRect(Math.random() * 512, Math.random() * 180, 4 + Math.random() * 12, 25 + Math.random() * 75);
        }
        const map = new THREE.CanvasTexture(c);
        const bump = new THREE.CanvasTexture(b);
        [map, bump].forEach(t => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 1); });
        map.encoding = THREE.sRGBEncoding;
        return { map, bump };
    }

    function makeWoodTexture() {
        const c = document.createElement('canvas'); c.width = 128; c.height = 128;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#6e4c2e'; ctx.fillRect(0, 0, 128, 128);
        for (let i = 0; i < 160; i++) {
            ctx.fillStyle = `rgba(38, 22, 10, ${0.18 + Math.random() * 0.3})`;
            ctx.fillRect(0, Math.random() * 128, 128, 1.5);
        }
        const tex = new THREE.CanvasTexture(c);
        tex.encoding = THREE.sRGBEncoding;
        return tex;
    }

    function makeHazardTexture() {
        const c = document.createElement('canvas'); c.width = 128; c.height = 128;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#d9a414'; ctx.fillRect(0, 0, 128, 128);
        ctx.fillStyle = '#18181b';
        for (let i = -128; i < 256; i += 32) {
            ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + 16, 0); ctx.lineTo(i + 144, 128); ctx.lineTo(i + 128, 128); ctx.closePath(); ctx.fill();
        }
        const tex = new THREE.CanvasTexture(c);
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(6, 1);
        tex.encoding = THREE.sRGBEncoding;
        return tex;
    }

    function makeShutterDoorTexture() {
        const c = document.createElement('canvas'); c.width = 256; c.height = 256;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#94a3b8'; ctx.fillRect(0, 0, 256, 256);
        for (let y = 0; y < 256; y += 8) {
            ctx.fillStyle = '#cbd5e1'; ctx.fillRect(0, y, 256, 3);
            ctx.fillStyle = '#475569'; ctx.fillRect(0, y + 6, 256, 2);
        }
        // Dải cảnh báo vàng-đen chân cửa cuốn
        ctx.fillStyle = '#f59e0b'; ctx.fillRect(0, 236, 256, 20);
        ctx.fillStyle = '#111827';
        for (let x = -20; x < 280; x += 28) {
            ctx.beginPath(); ctx.moveTo(x, 236); ctx.lineTo(x + 14, 236); ctx.lineTo(x + 26, 256); ctx.lineTo(x + 12, 256); ctx.closePath(); ctx.fill();
        }
        const tex = new THREE.CanvasTexture(c);
        tex.encoding = THREE.sRGBEncoding;
        return tex;
    }

    function makeWarehouseBannerTexture(titleTxt, subTxt) {
        const c = document.createElement('canvas'); c.width = 1024; c.height = 256;
        const ctx = c.getContext('2d');
        const g = ctx.createLinearGradient(0, 0, 1024, 0);
        g.addColorStop(0, '#1e293b'); g.addColorStop(0.5, '#334155'); g.addColorStop(1, '#1e293b');
        ctx.fillStyle = g; ctx.fillRect(0, 0, 1024, 256);
        ctx.strokeStyle = '#bb0000'; ctx.lineWidth = 12; ctx.strokeRect(10, 10, 1004, 236);
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 88px Segoe UI, Arial, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(titleTxt, 512, 126);
        ctx.fillStyle = '#cbd5e1';
        ctx.font = 'bold 42px Segoe UI, Arial, sans-serif';
        ctx.fillText(subTxt, 512, 198);
        const tex = new THREE.CanvasTexture(c);
        tex.anisotropy = 8;
        tex.encoding = THREE.sRGBEncoding;
        return tex;
    }

    function buildFrontWarehouse() {
        const wh = new THREE.Group();
        wh.position.set(WH_CENTER_X, 0, WH_CENTER_Z);

        const W = WH_WIDTH;   // 6.0m
        const D = WH_DEPTH;   // 22.02m
        const plinthH = 0.18;
        const wallH = 4.30;

        const concMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.9, metalness: 0.08 });
        // Vách nhà kho màu thép kim loại mạ kẽm
        const steelWallMat = new THREE.MeshStandardMaterial({
            map: T.whWall.map, bumpMap: T.whWall.bump, bumpScale: 0.055,
            color: 0x9aa8b8, roughness: 0.36, metalness: 0.68
        });
        // Mái ngang tôn sơn tĩnh điện màu TRẮNG sáng
        const whiteRoofMat = new THREE.MeshStandardMaterial({
            map: T.whRoof.map, bumpMap: T.whRoof.bump, bumpScale: 0.045,
            color: 0xffffff, emissive: 0xf8fafc, emissiveIntensity: 0.08,
            roughness: 0.30, metalness: 0.12
        });
        const whiteRibMat = new THREE.MeshStandardMaterial({
            color: 0xe2e8f0, roughness: 0.34, metalness: 0.15
        });
        const darkSteelMat = new THREE.MeshStandardMaterial({
            color: 0x526071, roughness: 0.38, metalness: 0.76
        });
        // Toàn bộ hệ cột, đà giằng, khung cửa & diềm viền mái sơn màu ĐỎ #700909
        const redTrimMat = new THREE.MeshStandardMaterial({
            color: 0x700909, emissive: 0x440000, emissiveIntensity: 0.14,
            roughness: 0.34, metalness: 0.22
        });
        const shutterMat = new THREE.MeshStandardMaterial({ map: T.shutter, roughness: 0.36, metalness: 0.72 });
        const hazardMat = new THREE.MeshStandardMaterial({ map: T.hazard, roughness: 0.5 });

        // 1. Bệ móng bê tông
        const plinth = new THREE.Mesh(new THREE.BoxGeometry(W + 0.22, plinthH, D + 0.22), concMat);
        plinth.position.y = plinthH / 2;
        plinth.receiveShadow = true;
        plinth.castShadow = true;
        wh.add(plinth);

        // 2. Thân nhà kho tôn sóng màu thép + chân tường thép sẫm
        const mainBody = new THREE.Mesh(new THREE.BoxGeometry(W, wallH, D), steelWallMat);
        mainBody.position.y = plinthH + wallH / 2;
        mainBody.castShadow = true;
        mainBody.receiveShadow = true;
        wh.add(mainBody);

        const baseSkirt = new THREE.Mesh(new THREE.BoxGeometry(W + 0.04, 0.72, D + 0.04), darkSteelMat);
        baseSkirt.position.y = plinthH + 0.36;
        wh.add(baseSkirt);

        // 3. Hệ cột góc & dầm viền màu ĐỎ #BB0000 (chỉ đặt cột tại 4 góc để không chắn cửa cuốn và biển NHÀ KHO)
        [-D / 2, D / 2].forEach(cz => {
            [-W / 2 - 0.05, W / 2 + 0.05].forEach(cx => {
                const col = new THREE.Mesh(new THREE.BoxGeometry(0.22, wallH + 0.06, 0.24), redTrimMat);
                col.position.set(cx, plinthH + wallH / 2, cz);
                col.castShadow = true;
                wh.add(col);
            });
            // Dầm ngang đầu hồi màu đỏ đỡ mái ngang
            const roofBeam = new THREE.Mesh(new THREE.BoxGeometry(W + 0.26, 0.18, 0.20), redTrimMat);
            roofBeam.position.set(0, plinthH + wallH - 0.06, cz);
            wh.add(roofBeam);
        });

        // Đà giằng đỉnh cột màu đỏ chạy dọc 2 mép mái
        [-W / 2 - 0.05, W / 2 + 0.05].forEach(cx => {
            const topGirt = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, D + 0.12), redTrimMat);
            topGirt.position.set(cx, plinthH + wallH - 0.06, 0);
            wh.add(topGirt);
        });

        // 4. Mái ngang phẳng màu TRẮNG + gờ diềm bo viền mái màu ĐỎ
        const overhangX = 0.28;
        const overhangZ = 0.34;
        const flatRoof = new THREE.Mesh(
            new THREE.BoxGeometry(W + overhangX * 2, 0.18, D + overhangZ * 2),
            whiteRoofMat
        );
        flatRoof.position.set(0, plinthH + wallH + 0.09, 0);
        flatRoof.castShadow = true;
        flatRoof.receiveShadow = true;
        wh.add(flatRoof);

        // Gờ bo diềm mái ngang màu ĐỎ sắc nét quanh 4 cạnh mái trắng
        const fasciaH = 0.24;
        const roofW = W + overhangX * 2;
        const roofD = D + overhangZ * 2;
        [-roofW / 2 - 0.03, roofW / 2 + 0.03].forEach(fx => {
            const edgeX = new THREE.Mesh(new THREE.BoxGeometry(0.06, fasciaH, roofD + 0.08), redTrimMat);
            edgeX.position.set(fx, plinthH + wallH + 0.11, 0);
            wh.add(edgeX);
        });
        [-roofD / 2 - 0.03, roofD / 2 + 0.03].forEach(fz => {
            const edgeZ = new THREE.Mesh(new THREE.BoxGeometry(roofW + 0.12, fasciaH, 0.06), redTrimMat);
            edgeZ.position.set(0, plinthH + wallH + 0.11, fz);
            wh.add(edgeZ);
        });

        // Xà gồ / gân sóng nổi màu trắng sáng trên mặt mái phẳng
        for (let i = 0; i <= 8; i++) {
            const rz = -D / 2 + (i / 8) * D;
            const rib = new THREE.Mesh(new THREE.BoxGeometry(roofW - 0.12, 0.05, 0.11), whiteRibMat);
            rib.position.set(0, plinthH + wallH + 0.205, rz);
            wh.add(rib);
        }

        // 5. 2 Cửa cuốn thép hướng ra đường trục giữa 4m (+X) + khung viền đỏ + mái che trắng + ram dốc
        [-D * 0.25, D * 0.25].forEach(dz => {
            const doorW = 3.6, doorH = 3.05;
            const door = new THREE.Mesh(new THREE.BoxGeometry(0.08, doorH, doorW), shutterMat);
            door.position.set(W / 2 + 0.03, plinthH + doorH / 2, dz);
            wh.add(door);

            const topBar = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, doorW + 0.34), redTrimMat);
            topBar.position.set(W / 2 + 0.05, plinthH + doorH + 0.08, dz);
            wh.add(topBar);
            [-doorW / 2 - 0.09, doorW / 2 + 0.09].forEach(oz => {
                const jamb = new THREE.Mesh(new THREE.BoxGeometry(0.16, doorH + 0.16, 0.18), redTrimMat);
                jamb.position.set(W / 2 + 0.05, plinthH + (doorH + 0.16) / 2, dz + oz);
                wh.add(jamb);

                const bollard = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.95, 10), hazardMat);
                bollard.position.set(W / 2 + 0.36, 0.48, dz + oz * 1.06);
                bollard.castShadow = true;
                wh.add(bollard);
            });

            // Mái che mưa ngang màu trắng đồng bộ mái chính
            const canopy = new THREE.Mesh(new THREE.BoxGeometry(0.80, 0.09, doorW + 0.65), whiteRoofMat);
            canopy.position.set(W / 2 + 0.42, plinthH + doorH + 0.26, dz);
            canopy.castShadow = true;
            wh.add(canopy);

            const ramp = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.08, doorW + 0.2), concMat);
            ramp.position.set(W / 2 + 0.40, 0.05, dz);
            ramp.rotation.z = -0.14;
            ramp.receiveShadow = true;
            wh.add(ramp);
        });

        // 6. Cửa cuốn mặt tiền đầu bãi (+Z) + khung viền đỏ + mái che trắng
        const fDoorW = 3.0, fDoorH = 2.95;
        const frontDoor = new THREE.Mesh(new THREE.BoxGeometry(fDoorW, fDoorH, 0.08), shutterMat);
        frontDoor.position.set(0, plinthH + fDoorH / 2, D / 2 + 0.03);
        wh.add(frontDoor);

        [-fDoorW / 2 - 0.09, fDoorW / 2 + 2 * 0.045].forEach(ox => {
            const fJamb = new THREE.Mesh(new THREE.BoxGeometry(0.18, wallH + 0.04, 0.18), redTrimMat);
            fJamb.position.set(ox, plinthH + wallH / 2, D / 2 + 0.05);
            wh.add(fJamb);
        });

        const frontCanopy = new THREE.Mesh(new THREE.BoxGeometry(fDoorW + 0.75, 0.09, 0.82), whiteRoofMat);
        frontCanopy.position.set(0, plinthH + fDoorH + 0.24, D / 2 + 0.42);
        frontCanopy.castShadow = true;
        wh.add(frontCanopy);

        // 7. Biển tên "NHÀ KHO" gắn gọn trên trán tường phẳng mặt tiền (+Z) và mặt đường trục (+X)
        const bannerTex = makeWarehouseBannerTexture('NHÀ KHO', 'DDC SHIPYARD');
        const bannerMat = new THREE.MeshBasicMaterial({ map: bannerTex });

        const frontSign = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.74, 0.08), bannerMat);
        frontSign.position.set(0, plinthH + wallH - 0.56, D / 2 + 0.08);
        wh.add(frontSign);

        const sideSign = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.78, 3.8), bannerMat);
        sideSign.position.set(W / 2 + 0.08, plinthH + wallH - 0.56, 0);
        wh.add(sideSign);

        return wh;
    }

    function makeSeaTexture() {
        const c = document.createElement('canvas'); c.width = 512; c.height = 256;
        const ctx = c.getContext('2d');
        const g = ctx.createLinearGradient(0, 0, 0, 256);
        g.addColorStop(0, '#5c7285'); g.addColorStop(0.5, '#73899b'); g.addColorStop(1, '#8ea2b2');
        ctx.fillStyle = g; ctx.fillRect(0, 0, 512, 256);
        for (let i = 0; i < 1100; i++) {
            ctx.fillStyle = Math.random() > 0.5 ? 'rgba(240,248,255,0.14)' : 'rgba(40,56,70,0.16)';
            ctx.fillRect(Math.random() * 512, Math.random() * 256, 14 + Math.random() * 44, 1.8);
        }
        const tex = new THREE.CanvasTexture(c);
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(5, 3);
        tex.encoding = THREE.sRGBEncoding;
        return tex;
    }

    function makeFoliageTexture() {
        const c = document.createElement('canvas'); c.width = 256; c.height = 256;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#243b24'; ctx.fillRect(0, 0, 256, 256);
        for (let i = 0; i < 1600; i++) {
            const x = Math.random() * 256, y = Math.random() * 256;
            const greens = ['#1c301c', '#2b4728', '#385730', '#48683a', '#162618'];
            ctx.fillStyle = greens[Math.floor(Math.random() * greens.length)];
            ctx.beginPath(); ctx.ellipse(x, y, 3 + Math.random() * 5, 2 + Math.random() * 3, Math.random() * Math.PI, 0, Math.PI * 2); ctx.fill();
        }
        const tex = new THREE.CanvasTexture(c);
        tex.encoding = THREE.sRGBEncoding;
        return tex;
    }

    function createRealisticSkyDome() {
        const c = document.createElement('canvas'); c.width = 512; c.height = 512;
        const ctx = c.getContext('2d');
        // Bầu trời cảng biển thực tế (hơi mù nắng dịu, không xanh gắt hoạt hình)
        const g = ctx.createLinearGradient(0, 0, 0, 512);
        g.addColorStop(0, '#5b7fa6');
        g.addColorStop(0.28, '#89a7c4');
        g.addColorStop(0.50, '#c8d6e3');
        g.addColorStop(0.58, '#e6e8e3');
        g.addColorStop(1, '#9ca3af');
        ctx.fillStyle = g; ctx.fillRect(0, 0, 512, 512);

        // Mây mỏng nhẹ tự nhiên
        for (let i = 0; i < 35; i++) {
            const cx = Math.random() * 512, cy = 80 + Math.random() * 170, cr = 30 + Math.random() * 65;
            const cg = ctx.createRadialGradient(cx, cy, 4, cx, cy, cr);
            cg.addColorStop(0, 'rgba(255,255,255,0.22)');
            cg.addColorStop(1, 'rgba(255,255,255,0)');
            ctx.fillStyle = cg; ctx.fillRect(0, 0, 512, 512);
        }
        const tex = new THREE.CanvasTexture(c);
        tex.encoding = THREE.sRGBEncoding;
        return new THREE.Mesh(
            new THREE.SphereGeometry(340, 28, 18),
            new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, fog: false })
        );
    }

    // Tạo Environment Map từ Sky Dome để kim loại thép phản chiếu bầu trời thật (như Unreal Engine)
    function applySkyEnvReflections(skyMesh) {
        if (!THREE.PMREMGenerator) return;
        const pmrem = new THREE.PMREMGenerator(renderer);
        pmrem.compileEquirectangularShader();
        const envScene = new THREE.Scene();
        envScene.add(skyMesh.clone());
        const envRT = pmrem.fromScene(envScene, 0.04);
        scene.environment = envRT.texture;
        pmrem.dispose();
    }

    function makeLabelTexture(text, bgColor, textColor) {
        const canvas = document.createElement('canvas'); canvas.width = 256; canvas.height = 112;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = bgColor; ctx.fillRect(0, 0, 256, 112);
        ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 5; ctx.strokeRect(4, 4, 248, 104);
        ctx.fillStyle = textColor;
        ctx.font = 'bold 44px Segoe UI, Arial, sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(text, 128, 58);
        const tex = new THREE.CanvasTexture(canvas);
        tex.anisotropy = 4; tex.encoding = THREE.sRGBEncoding;
        return tex;
    }

    const DDC_RED_LOGO_URI = "data:image/png;base64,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";

    function makeSignboardTexture(line1, line2) {
        const canvas = document.createElement('canvas'); canvas.width = 1024; canvas.height = 384;
        const ctx = canvas.getContext('2d');
        const drawBase = () => {
            ctx.fillStyle = '#f5f5f4'; ctx.fillRect(0, 0, 1024, 384);
            ctx.fillStyle = '#991b1b'; ctx.fillRect(0, 304, 1024, 80);
            ctx.strokeStyle = '#991b1b'; ctx.lineWidth = 16; ctx.strokeRect(8, 8, 1008, 368);
            ctx.fillStyle = '#991b1b'; ctx.font = 'bold 64px Segoe UI, Arial, sans-serif'; ctx.textAlign = 'center';
            ctx.fillText(line1, 560, 134);
            ctx.fillStyle = '#7f1d1d'; ctx.font = 'bold 58px Segoe UI, Arial, sans-serif';
            ctx.fillText(line2, 560, 234);
        };
        drawBase();

        const tex = new THREE.CanvasTexture(canvas);
        tex.anisotropy = 8;
        tex.encoding = THREE.sRGBEncoding;

        const logoImg = new Image();
        logoImg.onload = () => {
            // Vẽ logo DDC đỏ góc trái trên đúng tỷ lệ gốc (157×110)
            ctx.drawImage(logoImg, 36, 28, 134, 94);
            tex.needsUpdate = true;
        };
        logoImg.src = DDC_RED_LOGO_URI;
        return tex;
    }

    const DDC_WHITE_LOGO_URI = "data:image/png;base64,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";

    function makeDdcWhiteLogoTexture() {
        const tex = new THREE.TextureLoader().load(DDC_WHITE_LOGO_URI);
        tex.anisotropy = 8;
        tex.encoding = THREE.sRGBEncoding;
        return tex;
    }

    function makeCraneBeamTexture(text) {
        const canvas = document.createElement('canvas'); canvas.width = 1024; canvas.height = 128;
        const ctx = canvas.getContext('2d');
        const g = ctx.createLinearGradient(0, 0, 0, 128);
        g.addColorStop(0, '#c8501c'); g.addColorStop(0.5, '#b64415'); g.addColorStop(1, '#8f3410');
        ctx.fillStyle = g; ctx.fillRect(0, 0, 1024, 128);
        // Vết dầu mỡ & thời tiết công nghiệp trên dầm cẩu
        for (let i = 0; i < 600; i++) {
            ctx.fillStyle = `rgba(30, 15, 5, ${0.03 + Math.random() * 0.08})`;
            ctx.fillRect(Math.random() * 1024, Math.random() * 128, 12 + Math.random() * 24, 3);
        }
        ctx.fillStyle = '#7c2d12'; ctx.fillRect(0, 0, 1024, 10); ctx.fillRect(0, 118, 1024, 10);
        ctx.font = 'bold 44px Segoe UI, Arial, sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillStyle = '#172554';
        ctx.fillText(text, 512, 66);
        const tex = new THREE.CanvasTexture(canvas); tex.encoding = THREE.sRGBEncoding;
        return tex;
    }

    // ==================== CẨU TRỤC CỔNG 30T DẦM ĐÔI SIÊU CHI TIẾT ====================
    function buildGantryCrane(zPos, railLeftX, railRightX, labelText, trolleyPhase) {
        const crane = new THREE.Group();
        crane.position.set(0, 0, zPos);

        const span = railRightX - railLeftX;
        const height = 10.6;
        const bridgeLen = span + 3.4;
        const girderZ = 0.82; // 2 dầm chính hộp đôi song song tại z = -0.82 và +0.82

        const orangeMat = new THREE.MeshStandardMaterial({ color: 0xc24914, metalness: 0.52, roughness: 0.40 });
        const orangeDarkMat = new THREE.MeshStandardMaterial({ color: 0x8f3410, metalness: 0.58, roughness: 0.44 });
        const darkSteelMat = new THREE.MeshStandardMaterial({ color: 0x22272e, metalness: 0.82, roughness: 0.32 });
        const gunmetalMat = new THREE.MeshStandardMaterial({ color: 0x3f4752, metalness: 0.78, roughness: 0.36 });
        const brightSteelMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.86, roughness: 0.24 });
        const yellowSafetyMat = new THREE.MeshStandardMaterial({ color: 0xeab308, metalness: 0.35, roughness: 0.45 });
        const hazardMat = new THREE.MeshStandardMaterial({ map: T.hazard, roughness: 0.52 });
        const lampGlowMat = new THREE.MeshBasicMaterial({ color: 0xfef9c3 });
        const beaconMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xf59e0b, emissiveIntensity: 0.9, roughness: 0.2 });
        const beamSideMat = new THREE.MeshStandardMaterial({ map: makeCraneBeamTexture(labelText), metalness: 0.22, roughness: 0.72 });

        // Hàm dựng thanh kết cấu nối chính xác 2 điểm 3D (dùng cho chân chữ A & giằng chéo chữ X)
        function addStrut(parent, p1, p2, thicknessX, thicknessZ, mat) {
            const dir = new THREE.Vector3().subVectors(p2, p1);
            const len = dir.length();
            if (len < 0.01) return;
            const mesh = new THREE.Mesh(new THREE.BoxGeometry(thicknessX, len, thicknessZ), mat);
            mesh.position.copy(p1).add(p2).multiplyScalar(0.5);
            mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
            mesh.castShadow = true;
            parent.add(mesh);
        }

        // 1. HỆ DẦM CHÍNH HỘP ĐÔI (DOUBLE BOX GIRDERS) + GÂN TĂNG CỨNG + RAY XE CON
        [-girderZ, girderZ].forEach(gz => {
            const girder = new THREE.Mesh(
                new THREE.BoxGeometry(bridgeLen, 1.36, 0.54),
                [orangeDarkMat, orangeDarkMat, orangeMat, orangeDarkMat, beamSideMat, beamSideMat]
            );
            girder.position.set(0, height, gz);
            girder.castShadow = true;
            girder.receiveShadow = true;
            crane.add(girder);

            // Bản cánh trên & dưới dày dặn
            [-0.70, 0.70].forEach(dy => {
                const flange = new THREE.Mesh(new THREE.BoxGeometry(bridgeLen + 0.08, 0.07, 0.64), orangeDarkMat);
                flange.position.set(0, height + dy, gz);
                crane.add(flange);
            });

            // Ray thép xe con chạy trên đỉnh 2 dầm chính
            const trolleyRail = new THREE.Mesh(new THREE.BoxGeometry(bridgeLen - 0.5, 0.11, 0.10), brightSteelMat);
            trolleyRail.position.set(0, height + 0.78, gz);
            crane.add(trolleyRail);

            // Cục chặn hành trình xe con 2 đầu ray (kèm sọc cảnh báo)
            [-bridgeLen / 2 + 0.35, bridgeLen / 2 - 0.35].forEach(ex => {
                const endStop = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.32, 0.24), hazardMat);
                endStop.position.set(ex, height + 0.88, gz);
                crane.add(endStop);
            });

            // Gân tăng cứng đứng hàn dọc thân dầm
            for (let x = -bridgeLen / 2 + 1.0; x <= bridgeLen / 2 - 1.0; x += 2.1) {
                const rib = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.32, 0.60), orangeDarkMat);
                rib.position.set(x, height, gz);
                crane.add(rib);
            }
        });

        // Gắn 1 Logo DDC màu trắng gọn gàng bên trái dòng chữ SAFETY FIRST 30T (mặt trước & mặt sau dầm cẩu)
        if (T.ddcLogo) {
            const logoMat = new THREE.MeshBasicMaterial({
                map: T.ddcLogo,
                transparent: true,
                alphaTest: 0.05,
                depthWrite: false,
                polygonOffset: true,
                polygonOffsetFactor: -2
            });
            const beamLogoGeo = new THREE.PlaneGeometry(1.42, 1.00); // Tỷ lệ chuẩn 1.413 : 1, nằm gọn phía trên thanh cáp sâu đo
            const lx = -6.65;
            const logoFront = new THREE.Mesh(beamLogoGeo, logoMat);
            logoFront.position.set(lx, height + 0.08, girderZ + 0.315);
            crane.add(logoFront);

            const logoBack = new THREE.Mesh(beamLogoGeo, logoMat);
            logoBack.position.set(lx, height + 0.08, -girderZ - 0.315);
            logoBack.rotation.y = Math.PI;
            crane.add(logoBack);
        }

        // Dầm liên kết ngang nối 2 dầm chính ở 2 đầu công-xôn & tại 2 gối chân chữ A
        [-bridgeLen / 2 + 0.15, railLeftX, railRightX, bridgeLen / 2 - 0.15].forEach((tx, idx) => {
            const isSaddle = (idx === 1 || idx === 2);
            const tie = new THREE.Mesh(
                new THREE.BoxGeometry(isSaddle ? 0.95 : 0.32, isSaddle ? 1.15 : 0.95, girderZ * 2 + 0.62),
                isSaddle ? orangeMat : orangeDarkMat
            );
            tie.position.set(tx, height - (isSaddle ? 0.22 : 0.05), 0);
            tie.castShadow = true;
            crane.add(tie);
        });

        // 2. SÀN THAO TÁC BẢO TRÌ + LAN CAN AN TOÀN CHẠY DỌC MẶT SAU DẦM
        const walkZ = -girderZ - 0.68;
        const catwalk = new THREE.Mesh(new THREE.BoxGeometry(bridgeLen - 0.4, 0.08, 0.78), gunmetalMat);
        catwalk.position.set(0, height + 0.58, walkZ);
        crane.add(catwalk);

        // Thanh lan can trên, giữa và tấm chắn chân màu vàng an toàn
        const railZ = walkZ - 0.36;
        [0.12, 0.56, 1.05].forEach((ry, idx) => {
            const railBar = new THREE.Mesh(
                new THREE.BoxGeometry(bridgeLen - 0.4, idx === 0 ? 0.14 : 0.05, 0.05),
                yellowSafetyMat
            );
            railBar.position.set(0, height + 0.58 + ry, railZ);
            crane.add(railBar);
        });
        for (let x = -bridgeLen / 2 + 0.3; x <= bridgeLen / 2 - 0.3; x += 2.2) {
            const post = new THREE.Mesh(new THREE.BoxGeometry(0.055, 1.08, 0.055), yellowSafetyMat);
            post.position.set(x, height + 1.12, railZ);
            crane.add(post);
        }

        // 3. HỆ CÁP ĐIỆN SÂU ĐO (FESTOON CABLE) & 4 ĐÈN PHA LED CHIẾU BÃI DƯỚI GẦM DẦM
        const festoonTrack = new THREE.Mesh(new THREE.BoxGeometry(bridgeLen - 1.2, 0.07, 0.07), darkSteelMat);
        festoonTrack.position.set(0, height - 0.48, girderZ + 0.36);
        crane.add(festoonTrack);
        const loopGeo = new THREE.TorusGeometry(0.28, 0.025, 6, 12, Math.PI);
        for (let x = -span * 0.42; x <= span * 0.42; x += 1.45) {
            const loop = new THREE.Mesh(loopGeo, darkSteelMat);
            loop.rotation.z = Math.PI;
            loop.position.set(x, height - 0.54, girderZ + 0.36);
            crane.add(loop);
        }

        [-span * 0.34, -span * 0.12, span * 0.12, span * 0.34].forEach(lx => {
            [-girderZ, girderZ].forEach(lz => {
                const housing = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.18, 0.28), darkSteelMat);
                housing.position.set(lx, height - 0.80, lz);
                crane.add(housing);
                const lens = new THREE.Mesh(new THREE.PlaneGeometry(0.38, 0.22), lampGlowMat);
                lens.rotation.x = Math.PI / 2;
                lens.position.set(lx, height - 0.90, lz);
                crane.add(lens);
            });
        });

        // 4. CHÂN CỔNG CHỮ A + CỤM BÁNH XE RAY + MÔ-TƠ DI CHUYỂN + GIẰNG CHÉO X-BRACING
        const wheelGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.22, 18);
        wheelGeo.rotateZ(Math.PI / 2);
        const flangeGeo = new THREE.CylinderGeometry(0.33, 0.33, 0.04, 18);
        flangeGeo.rotateZ(Math.PI / 2);
        const motorGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.52, 12);
        motorGeo.rotateX(Math.PI / 2);

        [railLeftX, railRightX].forEach((rx, sideIdx) => {
            // Dầm biên dưới (End-carriage Bogie)
            const bogieLen = 6.8;
            const bogie = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.58, bogieLen), orangeMat);
            bogie.position.set(rx, 0.68, 0);
            bogie.castShadow = true;
            crane.add(bogie);

            // Dải sọc cảnh báo vàng-đen & đệm cao su giảm chấn 2 đầu dầm biên
            const hazardStrip = new THREE.Mesh(new THREE.BoxGeometry(0.80, 0.22, bogieLen + 0.04), hazardMat);
            hazardStrip.position.set(rx, 0.52, 0);
            crane.add(hazardStrip);

            [-bogieLen / 2 - 0.14, bogieLen / 2 + 0.14].forEach(bz => {
                const bufPlate = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.32, 0.12), darkSteelMat);
                bufPlate.position.set(rx, 0.56, bz);
                crane.add(bufPlate);
                const rubber = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.22, 10), darkSteelMat);
                rubber.rotation.x = Math.PI / 2;
                rubber.position.set(rx, 0.56, bz + (bz > 0 ? 0.14 : -0.14));
                crane.add(rubber);
            });

            // 4 Bánh xe thép chạy trên ray + gờ bánh + hộp trục + 2 mô-tơ điện dẫn động
            [-2.55, -1.35, 1.35, 2.55].forEach((wz, wi) => {
                const wheel = new THREE.Mesh(wheelGeo, brightSteelMat);
                wheel.position.set(rx, 0.46, wz);
                crane.add(wheel);
                [-0.12, 0.12].forEach(fx => {
                    const wf = new THREE.Mesh(flangeGeo, darkSteelMat);
                    wf.position.set(rx + fx, 0.46, wz);
                    crane.add(wf);
                });
                const hub = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.32, 0.42), gunmetalMat);
                hub.position.set(rx, 0.48, wz);
                crane.add(hub);

                // Mô-tơ + hộp giảm tốc ở 2 bánh chủ động ngoài cùng
                if (wi === 0 || wi === 3) {
                    const dirOut = sideIdx === 0 ? -1 : 1;
                    const gearbox = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.36, 0.42), darkSteelMat);
                    gearbox.position.set(rx + dirOut * 0.56, 0.62, wz);
                    crane.add(gearbox);
                    const motor = new THREE.Mesh(motorGeo, gunmetalMat);
                    motor.position.set(rx + dirOut * 0.56, 0.68, wz + (wi === 0 ? 0.44 : -0.44));
                    crane.add(motor);
                }
            });

            // 2 Chân cổng chính hình chữ A nối đúng từ dầm biên dưới lên gối dầm chính
            const legBotY = 0.96, legTopY = height - 0.62;
            const legBotZ = 2.25, legTopZ = girderZ;
            const pBotF = new THREE.Vector3(rx, legBotY, legBotZ);
            const pTopF = new THREE.Vector3(rx, legTopY, legTopZ);
            const pBotB = new THREE.Vector3(rx, legBotY, -legBotZ);
            const pTopB = new THREE.Vector3(rx, legTopY, -legTopZ);

            addStrut(crane, pBotF, pTopF, 0.48, 0.46, orangeMat);
            addStrut(crane, pBotB, pTopB, 0.48, 0.46, orangeMat);

            // Bản mã thép tam giác tăng cứng tại chân & đỉnh cột chữ A
            [pBotF, pBotB].forEach(p => {
                const gusset = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.48, 0.72), orangeDarkMat);
                gusset.position.set(p.x, p.y + 0.12, p.z);
                crane.add(gusset);
            });

            // Thanh giằng ngang + hệ giằng chéo chữ X (X-Bracing) giữa 2 chân chữ A
            const ratios = [0.22, 0.52, 0.80];
            const ptsF = ratios.map(r => new THREE.Vector3().lerpVectors(pBotF, pTopF, r));
            const ptsB = ratios.map(r => new THREE.Vector3().lerpVectors(pBotB, pTopB, r));
            for (let k = 0; k < ratios.length; k++) {
                addStrut(crane, ptsF[k], ptsB[k], 0.24, 0.24, orangeDarkMat);
                if (k < ratios.length - 1) {
                    addStrut(crane, ptsF[k], ptsB[k + 1], 0.14, 0.14, orangeMat);
                    addStrut(crane, ptsB[k], ptsF[k + 1], 0.14, 0.14, orangeMat);
                }
            }
        });

        // 5. TỦ ĐIỆN ĐIỀU KHIỂN & THANG LEO CÓ LỒNG BẢO VỆ TRÊN CHÂN TRÁI
        const elecBox = new THREE.Mesh(new THREE.BoxGeometry(0.52, 1.35, 0.95), gunmetalMat);
        elecBox.position.set(railLeftX - 0.52, 2.25, -1.65);
        elecBox.castShadow = true;
        crane.add(elecBox);
        const elecDoor = new THREE.Mesh(new THREE.BoxGeometry(0.04, 1.15, 0.78), brightSteelMat);
        elecDoor.position.set(railLeftX - 0.79, 2.25, -1.65);
        crane.add(elecDoor);

        // Thang leo thẳng đứng lên sàn thao tác & cabin
        const ladX = railLeftX - 0.42, ladZ = -girderZ - 0.32;
        [-0.20, 0.20].forEach(dz => {
            const rail = new THREE.Mesh(new THREE.BoxGeometry(0.05, height - 0.3, 0.05), yellowSafetyMat);
            rail.position.set(ladX, (height + 0.8) / 2, ladZ + dz);
            crane.add(rail);
        });
        for (let y = 1.2; y <= height + 0.5; y += 0.45) {
            const rung = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.42), yellowSafetyMat);
            rung.position.set(ladX, y, ladZ);
            crane.add(rung);
        }
        // Vòng lồng thép bảo vệ an toàn quanh thang leo (từ độ cao 2.8m trở lên)
        const hoopGeo = new THREE.TorusGeometry(0.36, 0.025, 6, 14);
        hoopGeo.rotateX(Math.PI / 2);
        for (let y = 2.8; y <= height + 0.3; y += 1.25) {
            const hoop = new THREE.Mesh(hoopGeo, yellowSafetyMat);
            hoop.position.set(ladX - 0.22, y, ladZ);
            crane.add(hoop);
        }

        // 6. CABIN ĐIỀU KHIỂN MÀU XANH DƯƠNG ĐẬM CHI TIẾT (KÍNH TOÀN CẢNH + ĐIỀU HÒA + ĐÈN BÁO)
        const cabinBlueMat = new THREE.MeshStandardMaterial({ color: 0x1e3a8a, metalness: 0.42, roughness: 0.38 });
        const roofBlueMat = new THREE.MeshStandardMaterial({ color: 0x1d4ed8, metalness: 0.48, roughness: 0.35 });
        const glassMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, emissive: 0x1e293b, emissiveIntensity: 0.25, metalness: 0.92, roughness: 0.08 });

        const cabX = railLeftX - 0.25;
        const cabY = height + 1.62;
        const cabZ = 0.05;
        const cabGrp = new THREE.Group();
        cabGrp.position.set(cabX, cabY, cabZ);

        // Thân cabin xanh dương đậm + khung đế đỡ nối vào dầm
        const cabSupport = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.26, 2.0), darkSteelMat);
        cabSupport.position.y = -1.02;
        cabGrp.add(cabSupport);

        const cabBody = new THREE.Mesh(new THREE.BoxGeometry(2.15, 1.85, 2.05), cabinBlueMat);
        cabBody.castShadow = true;
        cabGrp.add(cabBody);

        // Mái cabin xanh dương đậm có vươn che nắng + cục nóng điều hòa + đèn chớp báo hiệu vàng
        const cabRoof = new THREE.Mesh(new THREE.BoxGeometry(2.42, 0.18, 2.32), roofBlueMat);
        cabRoof.position.y = 1.02;
        cabRoof.castShadow = true;
        cabGrp.add(cabRoof);

        const acUnit = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.42, 0.48), brightSteelMat);
        acUnit.position.set(-0.55, 1.32, -0.45);
        cabGrp.add(acUnit);

        const beaconBase = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.10, 10), darkSteelMat);
        beaconBase.position.set(0.75, 1.16, 0.72);
        cabGrp.add(beaconBase);
        const beaconLight = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.10, 0.18, 10), beaconMat);
        beaconLight.position.set(0.75, 1.29, 0.72);
        cabGrp.add(beaconLight);

        // Kính toàn cảnh mặt trước, mặt hông phải (nhìn xuống bãi thép) & khung viền đen sắc nét
        const frontWin = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.96, 0.06), glassMat);
        frontWin.position.set(0, 0.18, 1.03);
        cabGrp.add(frontWin);
        const sideWinR = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.96, 1.56), glassMat);
        sideWinR.position.set(1.08, 0.18, 0.05);
        cabGrp.add(sideWinR);
        const sideWinL = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.85, 1.15), glassMat);
        sideWinL.position.set(-1.08, 0.22, 0.25);
        cabGrp.add(sideWinL);
        // Nẹp dọc chia khung kính
        [-0.45, 0.45].forEach(mx => {
            const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.98, 0.08), darkSteelMat);
            mullion.position.set(mx, 0.18, 1.04);
            cabGrp.add(mullion);
        });
        crane.add(cabGrp);

        // 7. XE CON TỜI ĐÔI 30T (WINCH TROLLEY) + 4 DÂY CÁP THÉP + CỤM PULI + MÓC CẨU CONG CHỮ J THỰC TẾ
        const trolleyGroup = new THREE.Group();
        trolleyGroup.position.set(0, height + 0.84, 0);

        // Khung xe con chạy trên 2 đường ray đỉnh dầm
        const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.34, girderZ * 2 + 0.42), darkSteelMat);
        chassis.position.y = 0.26;
        chassis.castShadow = true;
        trolleyGroup.add(chassis);

        // 4 bánh xe con chạy đúng trên 2 ray đỉnh dầm
        const twGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.14, 14);
        twGeo.rotateX(Math.PI / 2);
        [-0.78, 0.78].forEach(tx => {
            [-girderZ, girderZ].forEach(tz => {
                const tw = new THREE.Mesh(twGeo, brightSteelMat);
                tw.position.set(tx, 0.12, tz);
                trolleyGroup.add(tw);
            });
        });

        // Tang cuốn cáp thép lớn (Winch Drum) + mô-tơ tời nâng 30T + hộp số
        const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 1.15, 20), gunmetalMat);
        drum.rotation.z = Math.PI / 2;
        drum.position.set(0.15, 0.72, 0);
        drum.castShadow = true;
        trolleyGroup.add(drum);

        const hoistMotor = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.82, 14), cabinBlueMat);
        hoistMotor.rotation.z = Math.PI / 2;
        hoistMotor.position.set(-0.68, 0.72, 0.38);
        trolleyGroup.add(hoistMotor);

        const hoistGearbox = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.62, 0.68), orangeDarkMat);
        hoistGearbox.position.set(-0.65, 0.68, -0.25);
        trolleyGroup.add(hoistGearbox);

        // Vỏ bảo vệ phía trên xe con
        const trolleyCap = new THREE.Mesh(new THREE.BoxGeometry(1.95, 0.12, 1.45), orangeMat);
        trolleyCap.position.set(0, 1.24, 0);
        trolleyGroup.add(trolleyCap);

        // 4 sợi cáp thép song song thả xuống từ tang tời giữa 2 dầm chính
        const cableLen = 5.4;
        const cableGeo = new THREE.CylinderGeometry(0.026, 0.026, cableLen, 8);
        [[-0.22, -0.18], [0.22, -0.18], [-0.22, 0.18], [0.22, 0.18]].forEach(([cx, cz]) => {
            const cable = new THREE.Mesh(cableGeo, brightSteelMat);
            cable.position.set(cx, 0.45 - cableLen / 2, cz);
            trolleyGroup.add(cable);
        });

        // Cụm Puli móc cẩu 30T (sọc cảnh báo vàng-đen + bánh ròng rọc thép)
        const hookY = 0.45 - cableLen;
        const hookBlock = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.72, 0.46), hazardMat);
        hookBlock.position.set(0, hookY - 0.12, 0);
        hookBlock.castShadow = true;
        trolleyGroup.add(hookBlock);

        // 2 đĩa puli thép nhô nhẹ trên đỉnh cụm móc
        const sheaveGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.10, 16);
        sheaveGeo.rotateX(Math.PI / 2);
        [-0.14, 0.14].forEach(sz => {
            const sheave = new THREE.Mesh(sheaveGeo, darkSteelMat);
            sheave.position.set(0, hookY + 0.12, sz);
            trolleyGroup.add(sheave);
        });

        // Cổ xoay + Móc cẩu thép rèn uốn cong chữ J + chốt an toàn chống tuột cáp
        const swivel = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.34, 12), darkSteelMat);
        swivel.position.set(0, hookY - 0.62, 0);
        trolleyGroup.add(swivel);

        const jHook = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.075, 10, 20, Math.PI * 1.42), darkSteelMat);
        jHook.rotation.z = Math.PI * 0.78;
        jHook.position.set(0.05, hookY - 1.00, 0);
        jHook.castShadow = true;
        trolleyGroup.add(jHook);

        const safetyLatch = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.32, 0.05), yellowSafetyMat);
        safetyLatch.position.set(0.18, hookY - 0.84, 0);
        safetyLatch.rotation.z = 0.42;
        trolleyGroup.add(safetyLatch);

        crane.add(trolleyGroup);
        animatedTrolleys.push({ group: trolleyGroup, phase: trolleyPhase, range: span * 0.34 });
        return crane;
    }

    // ==================== CẢNH QUAN XUNG QUANH CHÂN THỰC ====================
    function buildSurroundings(floorD, railLeftX, railRightX) {
        // 1. BÊN TRÁI: Hàng rào vàng-đen + Cây tán lá hữu cơ tự nhiên + Nhà xưởng mái tôn sóng
        const fenceX = railLeftX - 2.3;
        const fenceBase = new THREE.Mesh(
            new THREE.BoxGeometry(0.32, 0.65, floorD + 4),
            new THREE.MeshStandardMaterial({ map: T.hazard, roughness: 0.78 })
        );
        fenceBase.position.set(fenceX, 0.32, 0); scene.add(fenceBase);

        const workshop = new THREE.Mesh(
            new THREE.BoxGeometry(10.5, 8.2, floorD - 6),
            new THREE.MeshStandardMaterial({ color: 0xcbd0d3, roughness: 0.85 })
        );
        workshop.position.set(fenceX - 8.8, 4.1, 0); workshop.receiveShadow = true; scene.add(workshop);

        const wsRoof = new THREE.Mesh(
            new THREE.BoxGeometry(11.2, 0.45, floorD - 5.2),
            new THREE.MeshStandardMaterial({ map: T.roofGreen.map, bumpMap: T.roofGreen.bump, bumpScale: 0.14, roughness: 0.62, metalness: 0.35 })
        );
        wsRoof.position.set(fenceX - 8.8, 8.45, 0); scene.add(wsRoof);

        // Hàng cây tán lá tự nhiên đa tầng (dùng foliage texture + nhiều cụm lá lệch tâm, không hình cầu tròn đều hoạt hình)
        const trunkMat = new THREE.MeshStandardMaterial({ color: 0x453528, roughness: 0.95 });
        const leafMat = new THREE.MeshStandardMaterial({ map: T.foliage, roughness: 0.9, metalness: 0.02 });
        for (let z = -floorD / 2 + 4; z <= floorD / 2 - 4; z += 4.8) {
            const tree = new THREE.Group();
            tree.position.set(fenceX - 2.0 + (Math.sin(z) * 0.3), 0, z);
            const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.28, 3.0, 8), trunkMat);
            trunk.position.y = 1.5; trunk.castShadow = true; tree.add(trunk);

            [[0, 3.8, 0, 1.9, 1.3], [-0.9, 4.3, 0.7, 1.35, 1.05], [0.85, 4.5, -0.6, 1.4, 1.1], [0.1, 5.2, 0.2, 1.25, 0.95]].forEach(([cx, cy, cz, rx, ry]) => {
                const puff = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 2), leafMat);
                puff.position.set(cx, cy, cz);
                puff.scale.set(rx, ry, rx * 0.92);
                puff.rotation.set(cx, cy, cz);
                puff.castShadow = true;
                tree.add(puff);
            });
            scene.add(tree);
        }

        // 2. BÊN PHẢI: Mái tôn sóng xanh + Container + Thân tàu đóng mới vỏ thép hàn gỉ thật + Bảng an toàn đầu bãi
        const rightWallX = railRightX + 2.6;
        const shedRoof = new THREE.Mesh(
            new THREE.BoxGeometry(5.6, 0.18, 17),
            new THREE.MeshStandardMaterial({ map: T.roofGreen.map, bumpMap: T.roofGreen.bump, bumpScale: 0.12, metalness: 0.42, roughness: 0.55 })
        );
        shedRoof.position.set(rightWallX + 3.0, 4.3, 14);
        shedRoof.rotation.z = -0.16; shedRoof.castShadow = true; scene.add(shedRoof);

        const container = new THREE.Mesh(
            new THREE.BoxGeometry(2.6, 2.7, 6.4),
            new THREE.MeshStandardMaterial({ map: T.roofBeige.map, bumpMap: T.roofBeige.bump, bumpScale: 0.08, roughness: 0.7, metalness: 0.3 })
        );
        container.position.set(rightWallX + 7.4, 1.35, 13); container.castShadow = true; scene.add(container);

        // Thân tàu đóng mới khổng lồ với texture vỏ thép hàn + vết gỉ chảy
        const shipHull = new THREE.Mesh(
            new THREE.BoxGeometry(11.5, 6.4, 36),
            new THREE.MeshStandardMaterial({ map: T.shipHull.map, bumpMap: T.shipHull.bump, bumpScale: 0.1, metalness: 0.58, roughness: 0.68 })
        );
        shipHull.position.set(rightWallX + 13.8, 3.2, -6); shipHull.castShadow = true; scene.add(shipHull);

        const shipDeck = new THREE.Mesh(
            new THREE.BoxGeometry(11.0, 0.45, 35.4),
            new THREE.MeshStandardMaterial({ color: 0x3b4046, roughness: 0.85 })
        );
        shipDeck.position.set(rightWallX + 13.8, 6.5, -6); scene.add(shipDeck);

        // Tàu đỏ neo ngoài cảng phía xa
        const farShip = new THREE.Mesh(
            new THREE.BoxGeometry(15, 5.2, 8.5),
            new THREE.MeshStandardMaterial({ color: 0x992a22, roughness: 0.62, metalness: 0.35 })
        );
        farShip.position.set(17, 2.6, -floorD / 2 - 24); scene.add(farShip);

        // Bảng thông tin an toàn mái đỏ ở đầu bãi bên phải (giống góc dưới phải ảnh thật)
        const boardZ = floorD / 2 - 1.8;
        const boardX = (COL_X[2] + COL_X[3]) / 2 - 1.2;
        const infoBoard = new THREE.Mesh(
            new THREE.BoxGeometry(3.4, 1.75, 0.18),
            new THREE.MeshStandardMaterial({ map: makeSignboardTexture('BẢNG AN TOÀN KHO', 'KHU THÉP TẤM (A1 - A2)'), roughness: 0.4 })
        );
        infoBoard.position.set(boardX, 1.35, boardZ); infoBoard.castShadow = true; scene.add(infoBoard);

        const boardRoof = new THREE.Mesh(
            new THREE.BoxGeometry(3.8, 0.14, 0.95),
            new THREE.MeshStandardMaterial({ color: 0xa62626, roughness: 0.55 })
        );
        boardRoof.position.set(boardX, 2.38, boardZ); boardRoof.rotation.x = 0.22; scene.add(boardRoof);
    }

    // Phân loại chuẩn: Thép Hình / Ống / Đặc tách sang Bãi Thép Hình riêng; Bãi chính 150m×18m chỉ chứa 100% Thép Tấm
    function isStructuralSteelItem(item) {
        const cat = String((item && (item.category || item.zmm07)) || '').toLowerCase();
        const name = String((item && item.name) || '').toLowerCase();
        if (name.includes('tấm') || name.includes('plate') || cat.includes('tấm')) return false;
        if (cat.includes('1001') || name.includes('ống') || name.includes('hình') ||
            name.includes('i/h') || name.includes('l/v') || name.includes('u/c') ||
            name.includes('tròn đặc') || name.includes('vuông đặc') || name.includes('đặc') ||
            name.includes('hộp') || name.includes('ray') || name.includes('rail') || name.includes('tổ hợp')) {
            return true;
        }
        return false;
    }

    function buildLocationStockMap() {
        const plateMap = new Map();
        const structMap = new Map();
        const list = (typeof rawActualInvData !== 'undefined' && Array.isArray(rawActualInvData)) ? rawActualInvData : [];
        const pSelected = document.getElementById('projectFilter') ? document.getElementById('projectFilter').value : 'ALL';
        list.forEach(item => {
            if (pSelected !== 'ALL' && item.project !== pSelected) return;
            const locKey = normalizeLocKey(item.location);
            if (!locKey) return;
            if (locKey !== 'REMAIN' && isStructuralSteelItem(item)) {
                if (!structMap.has(locKey)) structMap.set(locKey, []);
                structMap.get(locKey).push(item);
            } else {
                if (!plateMap.has(locKey)) plateMap.set(locKey, []);
                plateMap.get(locKey).push(item);
            }
        });
        return { plateMap, structMap };
    }

    function init() {
        if (typeof THREE === 'undefined') {
            showAppToast('Không tải được thư viện Three.js (kiểm tra kết nối mạng).', 'danger');
            return;
        }
        containerEl = document.getElementById('warehouse3dCanvasWrap');
        if (!containerEl) return;

        if (!isInitialized) {
            clock = new THREE.Clock();
            T.checker = makeCheckerFloorTexture();
            T.road = makeRoadTexture();
            T.plate = makeWeatheredSteelMaps(false);
            T.pipe = makeWeatheredSteelMaps(true);
            T.wood = makeWoodTexture();
            T.hazard = makeHazardTexture();
            T.whWall = makeCorrugatedRoofMaps('#9aa8b8', false);
            T.whRoof = makeCorrugatedRoofMaps('#ffffff', true);
            T.shutter = makeShutterDoorTexture();
            T.ddcLogo = makeDdcWhiteLogoTexture();

            scene = new THREE.Scene();
            scene.background = new THREE.Color(0x0b0f19);
            scene.fog = new THREE.FogExp2(0x0b0f19, 0.0022);

            const w = containerEl.clientWidth || 800;
            const h = containerEl.clientHeight || 540;
            camera = new THREE.PerspectiveCamera(42, w / h, 0.5, 650);
            camera.position.set(0, 35, 112);

            renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
            renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
            renderer.setSize(w, h);
            renderer.shadowMap.enabled = true;
            renderer.shadowMap.type = THREE.PCFSoftShadowMap;
            renderer.toneMapping = THREE.ACESFilmicToneMapping;
            renderer.toneMappingExposure = 1.05;
            renderer.outputEncoding = THREE.sRGBEncoding;
            containerEl.appendChild(renderer.domElement);

            controls = new THREE.OrbitControls(camera, renderer.domElement);
            controls.enableDamping = true;
            controls.dampingFactor = 0.07;
            // Trượt chuột phải theo mặt phẳng mặt đất (XZ) thay vì kéo tụt trục Y xuống lòng đất
            controls.screenSpacePanning = false;
            controls.minPolarAngle = 0.02;
            controls.maxPolarAngle = Math.PI / 2 - 0.08;
            controls.minDistance = 8;
            controls.maxDistance = 240;
            controls.target.set(0, 1.8, 16);
            controls.addEventListener('start', () => {
                camLerp = null;
            });
            controls.addEventListener('change', () => {
                controls.target.x = Math.max(-75, Math.min(75, controls.target.x));
                controls.target.y = Math.max(0.3, Math.min(16, controls.target.y));
                controls.target.z = Math.max(-115, Math.min(115, controls.target.z));
                if (camera.position.y < 0.9) camera.position.y = 0.9;
            });

            const skyDome = createRealisticSkyDome();
            applySkyEnvReflections(skyDome);

            const hemi = new THREE.HemisphereLight(0xffffff, 0x334155, 1.05);
            scene.add(hemi);

            const sunLight = new THREE.DirectionalLight(0xffffff, 1.65);
            sunLight.position.set(45, 85, 55);
            sunLight.castShadow = true;
            sunLight.shadow.mapSize.width = 2048;
            sunLight.shadow.mapSize.height = 2048;
            sunLight.shadow.bias = -0.0004;
            sunLight.shadow.camera.near = 5;
            sunLight.shadow.camera.far = 260;
            sunLight.shadow.camera.left = -95;
            sunLight.shadow.camera.right = 95;
            sunLight.shadow.camera.top = 95;
            sunLight.shadow.camera.bottom = -95;
            scene.add(sunLight);

            // Đèn viền xanh lạnh hắt ngược làm nổi bật cạnh kim loại các chồng thép
            const rimLight = new THREE.DirectionalLight(0x7dd3fc, 0.75);
            rimLight.position.set(-45, 36, -55);
            scene.add(rimLight);

            buildEnvironment();
            bindEvents();
            isInitialized = true;
        }

        rebuildBays();
        resize();
        startLoop();
    }

    function buildEnvironment() {
        const floorD = YARD_LENGTH; // 150m tổng chiều dài
        const railLeftX = -(YARD_WIDTH / 2);  // -9.0m (cách mép bãi thép -8.0m đúng 1.0m)
        const railRightX = +(YARD_WIDTH / 2); // +9.0m (cách mép bãi thép +8.0m đúng 1.0m)

        // Nền caro đen sang trọng
        const checkerFloor = new THREE.Mesh(
            new THREE.PlaneGeometry(420, 420),
            new THREE.MeshStandardMaterial({ map: T.checker, roughness: 0.82, metalness: 0.12 })
        );
        checkerFloor.rotation.x = -Math.PI / 2;
        checkerFloor.position.y = -0.02;
        checkerFloor.receiveShadow = true;
        scene.add(checkerFloor);

        // Đường đi nhựa xám ở giữa rộng đúng 4m, dài 150m
        const roadStrip = new THREE.Mesh(
            new THREE.PlaneGeometry(AISLE_W, floorD),
            new THREE.MeshStandardMaterial({ map: T.road, roughness: 0.9, metalness: 0.05 })
        );
        roadStrip.rotation.x = -Math.PI / 2;
        roadStrip.position.set(0, 0.01, 0);
        roadStrip.receiveShadow = true;
        scene.add(roadStrip);

        // Đường ray cẩu trục thép đen 2 bên bãi (khẩu độ 18m, dài 150m, cách mép bãi thép 1m)
        const railMat = new THREE.MeshStandardMaterial({ color: 0x2c3238, metalness: 0.9, roughness: 0.25 });
        [railLeftX, railRightX].forEach(rx => {
            const rail = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.18, floorD), railMat);
            rail.position.set(rx, 0.09, 0); rail.castShadow = true; scene.add(rail);
        });

        // 2 Cẩu trục 30T màu cam dọc theo bãi dài 150m
        animatedTrolleys = [];
        scene.add(buildGantryCrane(32, railLeftX, railRightX, 'S A F E T Y   F I R S T   3 0 T', 0));
        scene.add(buildGantryCrane(-34, railLeftX, railRightX, 'S A F E T Y   F I R S T   3 0 T', 2.4));

        // Dựng Nhà Kho 3D tại khoảng trống 4 ô đầu bãi bên trái (vị trí cũ của B-1, B-2, B2-1, B2-2 sau khi dồn lên)
        scene.add(buildFrontWarehouse());

        // Biển hiệu đầu bãi bên trái (chỉ in nội dung 1 mặt trước +Z, 4 cạnh viền đỏ và mặt sau tôn thép trơn)
        const signZ = floorD / 2 + 2.8;
        const signX = (COL_X[0] + COL_X[1]) / 2;
        const signFrontMat = new THREE.MeshStandardMaterial({ map: makeSignboardTexture('TẬP ĐOÀN ĐẠI DŨNG', 'BÃI THÉP DDC SHIPYARD'), roughness: 0.35 });
        const signEdgeMat = new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.42, metalness: 0.25 });
        const signBackMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.52, metalness: 0.55 });
        const signBoard = new THREE.Mesh(
            new THREE.BoxGeometry(5.6, 2.15, 0.24),
            [signEdgeMat, signEdgeMat, signEdgeMat, signEdgeMat, signFrontMat, signBackMat]
        );
        signBoard.position.set(signX, 1.28, signZ); signBoard.castShadow = true; scene.add(signBoard);
    }

    function clearExistingBays() {
        clearSheetSliceHighlight(true);
        clearSearchSliceHighlights();
        bayRecords.forEach(rec => { if (rec.group) scene.remove(rec.group); });
        bayRecords.clear();
        bayMeshes = [];
    }

    // Biểu đồ nhiệt cảnh báo theo độ cao thực tế của chồng thép tấm (Tối đa 2.5m):
    // 0 - 1.5m: Xanh lá | 1.5 - 2.2m: Vàng | > 2.2m: Đỏ (vượt ngưỡng / vượt tối đa 2.5m)
    const MAX_PLATE_STACK_H = 2.5;
    function getStackHeatInfo(rawHeightM) {
        if (!rawHeightM || rawHeightM <= 0) {
            return { level: 'empty', hex: 0x64748b, badgeCls: 'bg-secondary', txt: 'Trống' };
        }
        if (rawHeightM <= 1.5) {
            return { level: 'safe', hex: 0x16a34a, badgeCls: 'bg-success', txt: 'An toàn (0–1.5m)' };
        }
        if (rawHeightM <= 2.2) {
            return { level: 'warn', hex: 0xeab308, badgeCls: 'bg-warning text-dark', txt: 'Cảnh báo (1.5–2.2m)' };
        }
        return {
            level: 'danger',
            hex: 0xdc2626,
            badgeCls: 'bg-danger',
            txt: rawHeightM > MAX_PLATE_STACK_H ? `VƯỢT TỐI ĐA 2.5m (${rawHeightM.toFixed(2)}m)!` : `Vượt ngưỡng >2.2m (${rawHeightM.toFixed(2)}m)`
        };
    }

    // Trích xuất độ dày thép tấm thực tế (mm) từ tên vật tư (VD: "Thép tấm 12mm Q355B", "Thép tấm 14x2000x12000")
    function parsePlateThicknessMm(name) {
        const s = String(name || '');
        const m1 = s.match(/(\d+(?:\.\d+)?)\s*mm/i);
        if (m1) return Math.min(80, Math.max(4, parseFloat(m1[1])));
        const m2 = s.match(/t[ấa]m\s*(\d+(?:\.\d+)?)\s*[x×]/i);
        if (m2) return Math.min(80, Math.max(4, parseFloat(m2[1])));
        const m3 = s.match(/[x×]\s*(\d+(?:\.\d+)?)(?:\s|$)/i);
        if (m3) {
            const v = parseFloat(m3[1]);
            if (v >= 3 && v <= 60) return v;
        }
        return 12; // Mặc định 12mm nếu không ghi rõ độ dày
    }

    // Đọc khổ thực tế (rộng × dài, mét) từ Quy cách/Lô ("2X12CN", "1.5X6CN", "6VN", "12VN") hoặc tên ("14x2000x12000", "90x90x7x12000")
    function parsePlateSizeM(item) {
        const batch = String((item && item.batch) || '').trim();
        // 1. Dạng Rộng x Dài trong cột Lô/Quy cách: "2X12CN", "3.3X12KR", "1.5X6CN", "2.75X9.7JP"
        const mb = batch.match(/(\d+(?:[.,]\d+)?)\s*[x×]\s*(\d+(?:[.,]\d+)?)/i);
        if (mb) {
            const a = parseFloat(mb[1].replace(',', '.'));
            const b = parseFloat(mb[2].replace(',', '.'));
            if (a > 0.5 && a < 5 && b > 1 && b < 20) return { widthM: a, lengthM: b, known: true };
        }
        // 2. Dạng Dày x Rộng(mm) x Dài(mm) trong tên vật tư: "14x2000x12000"
        const name = String((item && item.name) || '');
        const mn = name.match(/\d+(?:\.\d+)?\s*[x×]\s*(\d{3,4})\s*[x×]\s*(\d{4,5})/i);
        if (mn) {
            const w = parseFloat(mn[1]) / 1000, l = parseFloat(mn[2]) / 1000;
            if (w > 0.5 && w < 5 && l > 1 && l < 20) return { widthM: w, lengthM: l, known: true };
        }
        // 3. Dạng chiều dài đơn trong cột Lô ("6VN", "12VN", "12CN", "6TR", "11.8UK")
        const ml = batch.match(/^(\d+(?:[.,]\d+)?)\s*[a-zA-Z]{1,4}$/);
        if (ml) {
            const len = parseFloat(ml[1].replace(',', '.'));
            if (len >= 3 && len <= 16) return { widthM: 2.0, lengthM: len, known: true };
        }
        // 4. Dạng chiều dài mm cuối quy cách thép hình ("90x90x7x12000")
        const mp = name.match(/[x×]\s*(6000|9000|10000|11000|12000)\b/);
        if (mp) {
            return { widthM: 2.0, lengthM: parseFloat(mp[1]) / 1000, known: true };
        }
        return { widthM: 2.0, lengthM: 12.0, known: false };
    }

    // Quy đổi tỷ lệ kích thước tấm thật (3m..12.6m × 1m..3.3m) nằm gọn đẹp trong lòng 4 cọc chặn của ô (không đâm xuyên cọc / đè ô cạnh)
    function mapRealSizeToBay(widthM, lengthM, bayW, bayD) {
        const clearMaxW = bayW - 0.38; // Chừa khoảng an toàn với 4 cọc cam-đen ở góc
        const clearMaxL = bayD - 0.42;
        // Tỷ lệ chuẩn theo tấm tiêu chuẩn 12.2m: tấm 12m chiếm trọn lòng ô, tấm 9m = 75%, tấm 6m = đúng 50% ô, tấm 3m = 25% ô!
        const drawL = Math.min(clearMaxL, Math.max(1.8, (lengthM / 12.2) * clearMaxL));
        const drawW = Math.min(clearMaxW, Math.max(0.95, (widthM / 2.75) * (clearMaxW * 0.90)));
        return { drawW, drawL };
    }

    // Tính chiều cao chồng thép tấm thực tế (tối đa 2.5m) & GIỮ ĐÚNG THỨ TỰ VỊ TRÍ TỪNG TỜ THÉP TỪ DƯỚI LÊN (STT #1 = Dưới cùng -> STT #N = Trên cùng)
    function computeRealStackSpec(items) {
        const tiers = [];
        let rawHeightM = 0;
        let totalPlates = 0;
        let curStt = 0;

        (items || []).forEach((it, itemIdx) => {
            const rawQty = parseFloat(it.qty) || 0;
            if (rawQty <= 0) return;
            const thickMm = parsePlateThicknessMm(it.name);
            const size = parsePlateSizeM(it);
            const nameLow = String(it.name || '').toLowerCase();
            const isBulkKgRow = nameLow.includes('lỡ cỡ') && rawQty > 1000 && !Number.isInteger(rawQty);
            let plates;
            if (isBulkKgRow) {
                const singlePlateKg = Math.max(50, thickMm * size.widthM * size.lengthM * 7.85);
                plates = Math.max(1, Math.round(rawQty / singlePlateKg));
            } else {
                plates = Math.max(1, Math.round(rawQty));
            }
            const hM = plates * (thickMm / 1000);
            const sttStart = curStt + 1;
            const sttEnd = curStt + plates;
            const yBottomM = rawHeightM;
            const yTopM = rawHeightM + hM;

            tiers.push({
                itemIdx,
                item: it,
                thickMm,
                widthM: size.widthM,
                lengthM: size.lengthM,
                sizeKnown: size.known,
                plates,
                heightM: hM,
                sttStart,
                sttEnd,
                yBottomM,
                yTopM
            });

            curStt = sttEnd;
            rawHeightM = yTopM;
            totalPlates += plates;
        });

        if (tiers.length === 0) {
            return { totalHeightM: 0, rawHeightM: 0, thicknessSummary: '', totalPlates: 0, tiers: [], heat: getStackHeatInfo(0) };
        }

        const MAX_STACK_H = MAX_PLATE_STACK_H; // Tối đa 2.5m cho 1 chồng thép tấm
        const clampedH = Math.min(MAX_STACK_H, Math.max(0.02, rawHeightM));
        const scaleRatio = rawHeightM > MAX_STACK_H ? (MAX_STACK_H / rawHeightM) : 1;
        tiers.forEach(t => {
            t.renderHeightM = Math.max(0.008, t.heightM * scaleRatio);
            t.platesAbove = totalPlates - t.sttEnd;
        });

        const thicknessSummary = Array.from(new Set(tiers.map(t => t.thickMm))).sort((a, b) => b - a).map(v => `${v}mm`).join(', ');
        const heat = getStackHeatInfo(rawHeightM);

        return {
            totalHeightM: clampedH,
            rawHeightM,
            thicknessSummary,
            totalPlates,
            tiers,
            heat
        };
    }

    // Texture cạnh bên cho TỪNG TẦNG thép đúng số tấm & độ dày thực tế (mm) của riêng tầng đó
    const stackEdgeTexCache = new Map();
    function makeSteelEdgeLaminationTexture(exactThickMm, tierHeightM, exactPlates) {
        const platesCount = Math.max(2, Math.min(180, exactPlates || Math.round((tierHeightM * 1000) / Math.max(4, exactThickMm))));
        const key = `${exactThickMm}_${platesCount}_${Math.round(tierHeightM * 25)}`;
        if (stackEdgeTexCache.has(key)) return stackEdgeTexCache.get(key);

        const c = document.createElement('canvas');
        c.width = 256; c.height = 512;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(0, 0, 256, 512);

        const pxPerPlate = 512 / platesCount;
        const tones = ['#9aa8b8', '#b6c4d4', '#7e8e9f', '#c7d2de', '#8a98a8'];
        for (let i = 0; i < platesCount; i++) {
            const y = i * pxPerPlate;
            const h = Math.max(1, pxPerPlate - Math.min(1.5, pxPerPlate * 0.22));
            ctx.fillStyle = tones[(i * 7 + (i % 3)) % tones.length];
            ctx.fillRect(0, y, 256, h);
            if (pxPerPlate >= 2.5) {
                ctx.fillStyle = 'rgba(255,255,255,0.22)';
                ctx.fillRect(0, y, 256, 1);
            }
            if (i % 5 === 0) {
                ctx.fillStyle = 'rgba(160, 108, 66, 0.16)';
                ctx.fillRect((i * 37) % 180, y, 64, h);
            }
        }

        const tex = new THREE.CanvasTexture(c);
        tex.anisotropy = 4;
        tex.encoding = THREE.sRGBEncoding;
        stackEdgeTexCache.set(key, tex);
        return tex;
    }

    // Dựng bó ống thép & dầm thép chữ I/H chân thực cho Bãi Thép Hình Riêng
    function createStructuralBundleMesh(totalQty, w, d) {
        const group = new THREE.Group();
        const woodMat = new THREE.MeshStandardMaterial({ map: T.wood, roughness: 0.9 });
        const dunnageH = 0.10;
        [-d * 0.34, 0, d * 0.34].forEach(dz => {
            const sleeper = new THREE.Mesh(new THREE.BoxGeometry(w * 0.88, dunnageH, 0.15), woodMat);
            sleeper.position.set(0, 0.05 + dunnageH / 2, dz);
            sleeper.castShadow = true;
            group.add(sleeper);
        });
        if (totalQty <= 0) return group;

        const pipeMat = new THREE.MeshStandardMaterial({
            map: T.pipe.map,
            bumpMap: T.pipe.bump,
            bumpScale: 0.03,
            color: 0x93c5fd,
            metalness: 0.78,
            roughness: 0.28
        });
        const rows = Math.min(4, Math.max(1, Math.ceil(Math.log10(totalQty + 2) * 1.4)));
        const cols = 5;
        const radius = Math.min(0.22, (w * 0.78) / (cols * 2));
        const pipeLen = d * 0.86;
        const pipeGeo = new THREE.CylinderGeometry(radius, radius, pipeLen, 12);
        pipeGeo.rotateX(Math.PI / 2);

        for (let r = 0; r < rows; r++) {
            const cCount = Math.max(2, cols - (r % 2));
            const startX = -((cCount - 1) * radius * 2.05) / 2;
            const py = 0.05 + dunnageH + radius + r * (radius * 1.82);
            for (let c = 0; c < cCount; c++) {
                const pipe = new THREE.Mesh(pipeGeo, pipeMat);
                pipe.position.set(startX + c * radius * 2.05, py, 0);
                pipe.castShadow = true;
                pipe.receiveShadow = true;
                group.add(pipe);
            }
        }
        return group;
    }

    function createSteelStackMesh(zone, totalQty, w, d, spec) {
        const group = new THREE.Group();
        const hasStock = totalQty > 0 && spec && spec.totalHeightM > 0;
        const dunnageH = 0.10; // Thanh gỗ kê chuẩn thực tế 100mm (10cm)
        const woodMat = new THREE.MeshStandardMaterial({ map: T.wood, roughness: 0.9 });

        if (zone === 'HINH_YARD') {
            return createStructuralBundleMesh(totalQty, w, d);
        }

        if (zone === 'REMAIN') {
            [-d * 0.34, 0, d * 0.34].forEach(dz => {
                const sleeper = new THREE.Mesh(new THREE.BoxGeometry(w * 0.88, dunnageH, 0.16), woodMat);
                sleeper.position.set(0, 0.05 + dunnageH / 2, dz);
                sleeper.castShadow = true;
                group.add(sleeper);
            });
            const mat = new THREE.MeshStandardMaterial({ map: T.plate.map, bumpMap: T.plate.bump, bumpScale: 0.04, color: 0x4b5563, metalness: 0.85, roughness: 0.38 });
            const p1 = new THREE.Mesh(new THREE.BoxGeometry(w * 0.42, 0.42, d * 0.65), mat);
            p1.position.set(-w * 0.22, 0.05 + dunnageH + 0.21, 0); p1.castShadow = true; p1.userData.isRemainPlate = true; group.add(p1);
            const p2 = new THREE.Mesh(new THREE.BoxGeometry(w * 0.34, 0.28, d * 0.52), mat);
            p2.position.set(w * 0.22, 0.05 + dunnageH + 0.14, 0.12); p2.rotation.y = 0.14; p2.castShadow = true; p2.userData.isRemainPlate = true; group.add(p2);
            return group;
        }

        if (zone === 'TAM' || zone === 'TAM_LEFT') {
            const heatInfo = (spec && spec.heat) ? spec.heat : getStackHeatInfo(0);
            // Bình thường giữ màu thép kim loại chuẩn; CHỈ khi bật "Biểu đồ nhiệt cảnh báo" mới tô màu Xanh lá / Vàng / Đỏ!
            const useThermalColor = colorMode === 'heat';
            const isOverLimitRed = useThermalColor && hasStock && heatInfo.level === 'danger';
            const accentHex = useThermalColor
                ? (hasStock ? heatInfo.hex : 0x64748b)
                : (zone === 'TAM_LEFT' ? 0x38bdf8 : 0x10b981);

            if (!hasStock) {
                const emptyPad = new THREE.Mesh(
                    new THREE.BoxGeometry(w * 0.84, 0.025, d * 0.88),
                    new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.3, roughness: 0.7, transparent: true, opacity: 0.22 })
                );
                emptyPad.position.y = 0.065;
                group.add(emptyPad);
                return group;
            }

            const stackBaseY = 0.05 + dunnageH;
            spec.tiers.forEach(t => {
                const mapped = mapRealSizeToBay(t.widthM, t.lengthM, w, d);
                t.drawW = mapped.drawW;
                t.drawL = mapped.drawL;
            });
            const maxDrawW = Math.max(...spec.tiers.map(t => t.drawW));
            const maxDrawL = Math.max(...spec.tiers.map(t => t.drawL));
            const baseCenterZ = (d - 0.42 - maxDrawL) * 0.28;

            const botTier = spec.tiers[0];
            const sleeperOffsets = botTier.drawL <= 4.2
                ? [-0.32, 0.32]
                : (botTier.drawL <= 7.2 ? [-0.36, 0, 0.36] : [-0.38, -0.13, 0.13, 0.38]);
            sleeperOffsets.forEach(ratio => {
                const sleeper = new THREE.Mesh(new THREE.BoxGeometry(botTier.drawW + 0.14, dunnageH, 0.15), woodMat);
                sleeper.position.set(0, 0.05 + dunnageH / 2, baseCenterZ + ratio * botTier.drawL);
                sleeper.castShadow = true;
                group.add(sleeper);
            });

            const topPlateMat = new THREE.MeshStandardMaterial({
                map: useThermalColor ? null : T.plate.map,
                bumpMap: useThermalColor ? null : T.plate.bump,
                bumpScale: 0.03,
                color: useThermalColor ? heatInfo.hex : 0xe2e8f0,
                emissive: useThermalColor ? heatInfo.hex : 0x1e293b,
                emissiveIntensity: useThermalColor ? (isOverLimitRed ? 0.48 : 0.36) : 0.08,
                metalness: useThermalColor ? 0.28 : 0.74,
                roughness: useThermalColor ? 0.32 : 0.25,
                transparent: colorMode === 'heat',
                opacity: colorMode === 'heat' ? 0.86 : 1
            });

            // Dựng ĐÚNG THỨ TỰ TỪ DƯỚI LÊN: STT #1 (dưới cùng sát thanh gỗ kê) -> STT #N (đỉnh chồng), KHÔNG vẽ viền xanh/vàng gây rối mắt
            let curY = stackBaseY;
            let woodSpacerCount = 0;
            spec.tiers.forEach((tier, tIdx) => {
                const tw = tier.drawW, tl = tier.drawL;
                const tierZ = baseCenterZ + (maxDrawL - tl) * 0.38;
                tier.tierZ = tierZ;
                const prevTier = tIdx > 0 ? spec.tiers[tIdx - 1] : null;
                const needWoodSpacer = tIdx > 0 && woodSpacerCount < 3 && (tier.plates >= 5 || (prevTier && Math.abs(prevTier.lengthM - tier.lengthM) >= 1.2));

                if (needWoodSpacer) {
                    woodSpacerCount++;
                    const spacerH = 0.035;
                    const spOffsets = tl <= 5.5 ? [-0.34, 0, 0.34] : [-0.36, -0.12, 0.12, 0.36];
                    spOffsets.forEach(r => {
                        const sp = new THREE.Mesh(new THREE.BoxGeometry(tw + 0.06, spacerH, 0.12), woodMat);
                        sp.position.set(0, curY + spacerH / 2, tierZ + r * tl);
                        group.add(sp);
                    });
                    curY += spacerH;
                }

                const tierStartY = curY;
                tier.renderYStart = tierStartY;

                if (tier.plates <= 18) {
                    const realThickM = Math.max(0.004, tier.renderHeightM / tier.plates);
                    const seamGap = Math.min(0.0025, realThickM * 0.14);
                    const drawH = Math.max(0.0035, realThickM - seamGap);
                    for (let i = 0; i < tier.plates; i++) {
                        const jitter = ((i % 2) === 0 ? 1 : 0.994);
                        const pGeo = new THREE.BoxGeometry(tw * jitter, drawH, tl * jitter);
                        const plate = new THREE.Mesh(pGeo, topPlateMat);
                        plate.position.set(0, curY + drawH / 2, tierZ);
                        plate.castShadow = true;
                        plate.receiveShadow = true;
                        plate.userData.tierIdx = tIdx;
                        plate.userData.exactStt = tier.sttStart + i;
                        group.add(plate);
                        curY += realThickM;
                    }
                } else {
                    const tierH = tier.renderHeightM;
                    const sideMat = useThermalColor
                        ? topPlateMat
                        : new THREE.MeshStandardMaterial({
                            map: makeSteelEdgeLaminationTexture(tier.thickMm, tierH, tier.plates),
                            color: 0xe2e8f0,
                            emissive: 0x1e293b,
                            emissiveIntensity: 0.08,
                            metalness: 0.72,
                            roughness: 0.32
                        });
                    const boxGeo = new THREE.BoxGeometry(tw, tierH, tl);
                    const tierMesh = new THREE.Mesh(boxGeo, [sideMat, sideMat, topPlateMat, topPlateMat, sideMat, sideMat]);
                    tierMesh.position.set(0, curY + tierH / 2, tierZ);
                    tierMesh.castShadow = true;
                    tierMesh.receiveShadow = true;
                    tierMesh.userData.tierIdx = tIdx;
                    group.add(tierMesh);
                    curY += tierH;
                }

                tier.renderYEnd = curY;
            });

            // Chỉ bật viền đế LED khi người dùng mở chế độ "Biểu đồ nhiệt cảnh báo"
            if (useThermalColor) {
                const glowFrame = new THREE.Mesh(
                    new THREE.BoxGeometry(w + 0.06, 0.045, d + 0.06),
                    new THREE.MeshBasicMaterial({ color: accentHex, transparent: true, opacity: isOverLimitRed ? 0.95 : 0.78 })
                );
                glowFrame.position.y = 0.03;
                group.add(glowFrame);
            }
        }
        return group;
    }

    function addBay({ id, zone, label, origLoc, x, z, w, d, items }) {
        const totalQty = items.reduce((s, it) => s + (parseFloat(it.qty) || 0), 0);
        const hasItems = items.length > 0 && totalQty > 0;
        const group = new THREE.Group();
        group.position.set(x, 0, z);

        const baseH = zone === 'REMAIN' ? 0.12 : 0.05;
        const baseColor = zone === 'REMAIN' ? 0x14161a : (zone === 'HINH_YARD' ? 0x334155 : 0x52565c);
        const baseMesh = new THREE.Mesh(
            new THREE.BoxGeometry(w, baseH, d),
            new THREE.MeshStandardMaterial({
                color: baseColor,
                roughness: 0.88,
                metalness: 0.1,
                transparent: !hasItems && zone !== 'REMAIN',
                opacity: (!hasItems && zone !== 'REMAIN') ? 0.35 : 0.88
            })
        );
        baseMesh.position.y = baseH / 2;
        baseMesh.receiveShadow = true;
        baseMesh.userData.bayId = id;
        group.add(baseMesh);
        bayMeshes.push(baseMesh);

        const stackSpec = zone === 'HINH_YARD'
            ? { totalHeightM: hasItems ? 1.1 : 0, rawHeightM: 0, thicknessSummary: 'Ống / Hình', totalPlates: 0, tiers: [], heat: getStackHeatInfo(0) }
            : computeRealStackSpec(items);

        const isPlateZone = zone === 'TAM' || zone === 'TAM_LEFT';
        const isDangerBay = colorMode === 'heat' && isPlateZone && hasItems && stackSpec.heat && stackSpec.heat.level === 'danger';

        // Biển mã vị trí đặt nghiêng ngay mép trước ô (ô vượt ngưỡng >2.2m đổi biển sang nền đỏ cảnh báo!)
        const lblBg = zone === 'REMAIN' ? '#111827' : (isDangerBay ? '#991b1b' : (hasItems ? '#0f172a' : '#334155'));
        const lblFg = zone === 'REMAIN' ? '#facc15' : (isDangerBay ? '#fef08a' : (hasItems ? '#38bdf8' : '#cbd5e1'));
        const lblW = Math.min(w * 0.68, 1.65);
        const lblH = lblW * 0.42;
        const lblPlane = new THREE.Mesh(
            new THREE.PlaneGeometry(lblW, lblH),
            new THREE.MeshBasicMaterial({ map: makeLabelTexture(label, lblBg, lblFg) })
        );
        lblPlane.rotation.x = -Math.PI / 3.2;
        lblPlane.position.set(0, baseH + 0.16, d / 2 + 0.14);
        group.add(lblPlane);

        let stackGroup = null;
        let plateMeshes = [];
        if (hasItems || zone === 'REMAIN' || isPlateZone || zone === 'HINH_YARD') {
            stackGroup = createSteelStackMesh(zone, hasItems ? totalQty : 0, w, d, stackSpec);
            stackGroup.traverse(obj => {
                if (obj.isMesh) {
                    obj.userData.bayId = id;
                    obj.userData.origMat = obj.material;
                    bayMeshes.push(obj);
                    plateMeshes.push(obj);
                }
            });
            group.add(stackGroup);
        }

        // 4 cọc chặn cam-đen cao 1.4m ở 4 góc mỗi ô thép tấm
        if (isPlateZone) {
            const postH = 1.4;
            const pGeo = new THREE.BoxGeometry(0.14, postH, 0.14);
            const bandGeo = new THREE.BoxGeometry(0.155, 0.24, 0.155);
            const footGeo = new THREE.BoxGeometry(0.26, 0.06, 0.26);
            const yMat = new THREE.MeshStandardMaterial({ color: 0xc2410c, emissive: 0x9a3412, emissiveIntensity: 0.12, roughness: 0.42, metalness: 0.25 });
            const bMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.5, metalness: 0.4 });

            const cx = w / 2 - 0.09;
            const cz = d / 2 - 0.09;
            [[-cx, -cz], [cx, -cz], [-cx, cz], [cx, cz]].forEach(([px, pz]) => {
                const post = new THREE.Mesh(pGeo, yMat);
                post.position.set(px, postH / 2 + 0.04, pz);
                post.castShadow = true;
                group.add(post);

                [postH - 0.18, postH * 0.62, postH * 0.30].forEach(by => {
                    const band = new THREE.Mesh(bandGeo, bMat);
                    band.position.set(px, by, pz);
                    group.add(band);
                });

                const foot = new THREE.Mesh(footGeo, bMat);
                foot.position.set(px, 0.05, pz);
                group.add(foot);
            });
        }

        const stackHeight = hasItems ? (stackSpec.totalHeightM + 0.16) : 0.3;
        const rimH = Math.max(0.45, stackHeight + 0.18);
        const rimGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(w + 0.14, rimH, d + 0.14));
        const rimMat = new THREE.LineBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0 });
        const rimMesh = new THREE.LineSegments(rimGeo, rimMat);
        rimMesh.position.y = rimH / 2;
        group.add(rimMesh);

        scene.add(group);
        bayRecords.set(id, { id, origLoc: origLoc || id, zone, label, x, z, w, d, items, totalQty, stackHeight, stackSpec, group, baseMesh, stackGroup, plateMeshes, rimMesh });
    }

    function rebuildBays() {
        if (!scene) return;
        clearExistingBays();
        const { plateMap, structMap } = buildLocationStockMap();
        const usedPlateKeys = new Set();
        const takePlateItems = (key) => { const k = normalizeLocKey(key); usedPlateKeys.add(k); return plateMap.get(k) || []; };

        // 1. Ô ĐEN REMAIN ở hàng trên cùng bên trái (row 0)
        addBay({ id: 'REMAIN', zone: 'REMAIN', label: 'REMAIN', x: (COL_X[0] + COL_X[1]) / 2, z: rowToZ(0), w: BAY_W * 2 + GAP_X, d: BAY_D, items: [...takePlateItems('REMAIN')] });

        // 2. BÊN TRÁI (B & B2): Dồn B-1..B-10 & B2-1..B2-10 lên r=1..10 (cùng kích thước chuẩn BAY_D thẳng hàng với A1/A2; bỏ B-11, B2-11, B-12, B2-12)
        for (let r = 1; r <= 10; r++) {
            const num = 11 - r;
            addBay({ id: `B-${num}`, zone: 'TAM_LEFT', label: `B-${num}`, x: COL_X[0], z: rowToZ(r), w: BAY_W, d: BAY_D, items: takePlateItems(`B-${num}`) });
            addBay({ id: `B2-${num}`, zone: 'TAM_LEFT', label: `B2-${num}`, x: COL_X[1], z: rowToZ(r), w: BAY_W, d: BAY_D, items: takePlateItems(`B2-${num}`) });
        }

        for (let r = 0; r < 13; r++) {
            const num = 13 - r;
            addBay({ id: `A1-${num}`, zone: 'TAM', label: `A1-${num}`, x: COL_X[2], z: rowToZ(r), w: BAY_W, d: BAY_D, items: takePlateItems(`A1-${num}`) });
            addBay({ id: `A2-${num}`, zone: 'TAM', label: `A2-${num}`, x: COL_X[3], z: rowToZ(r), w: BAY_W, d: BAY_D, items: takePlateItems(`A2-${num}`) });
        }

        otherZonesMap.clear();
        plateMap.forEach((items, key) => { if (!usedPlateKeys.has(key)) otherZonesMap.set(key, items); });
        renderOtherZonesChips();

        let occupiedPlate = 0, totalPlateBays = 0, totalLines = 0;
        let cntSafe = 0, cntWarn = 0, cntDanger = 0;
        bayRecords.forEach(rec => {
            totalLines += rec.items.length;
            if (rec.zone === 'TAM' || rec.zone === 'TAM_LEFT') {
                totalPlateBays++;
                if (rec.items.length > 0 && rec.totalQty > 0) {
                    occupiedPlate++;
                    const lvl = rec.stackSpec && rec.stackSpec.heat ? rec.stackSpec.heat.level : 'safe';
                    if (lvl === 'danger') cntDanger++;
                    else if (lvl === 'warn') cntWarn++;
                    else cntSafe++;
                }
            }
        });
        otherZonesMap.forEach(items => { totalLines += items.length; });

        const badge = document.getElementById('w3dStatsBadge');
        if (badge) badge.textContent = `${occupiedPlate} / ${totalPlateBays} ô có hàng`;
        const tel = document.getElementById('w3dTotalItemsTelemetry');
        if (tel) tel.textContent = `${totalLines} dòng thép tấm`;

        const elSafe = document.getElementById('w3dCntSafe');
        const elWarn = document.getElementById('w3dCntWarn');
        const elDanger = document.getElementById('w3dCntDanger');
        if (elSafe) elSafe.textContent = cntSafe;
        if (elWarn) elWarn.textContent = cntWarn;
        if (elDanger) elDanger.textContent = cntDanger;

        applyFilters('REBUILD', false);
        applyXrayStyle();
    }

    function highlightActiveLocationChip(locKey) {
        const norm = locKey ? normalizeLocKey(locKey) : '';
        document.querySelectorAll('#w3dOtherZones .w3d-zone-chip').forEach(btn => {
            btn.classList.toggle('active', norm !== '' && btn.getAttribute('data-loc') === norm);
        });
    }

    function renderOtherZonesChips() {
        const container = document.getElementById('w3dOtherZones');
        if (!container) return;

        const makeBayChip = (bayId) => {
            const rec = bayRecords.get(bayId);
            if (!rec) return '';
            const count = rec.items ? rec.items.length : 0;
            const qty = rec.totalQty || 0;
            const hasStock = count > 0 && qty > 0;
            const norm = normalizeLocKey(bayId);
            const isAct = selectedBayId && normalizeLocKey(selectedBayId) === norm;
            const lvl = colorMode === 'heat' && (rec.zone === 'TAM' || rec.zone === 'TAM_LEFT') && hasStock && rec.stackSpec && rec.stackSpec.heat
                ? rec.stackSpec.heat.level
                : '';
            const heatCls = lvl === 'danger' ? 'heat-chip-danger' : (lvl === 'warn' ? 'heat-chip-warn' : '');
            const badgeBg = lvl === 'danger' ? 'bg-danger' : (lvl === 'warn' ? 'bg-warning text-dark' : (rec.zone === 'HINH_YARD' ? 'bg-info text-dark' : 'bg-primary'));
            const cls = `w3d-zone-chip ${hasStock ? 'has-stock' : 'is-empty'} ${heatCls} ${isAct ? 'active' : ''}`;
            const heightHint = (rec.zone === 'TAM' || rec.zone === 'TAM_LEFT') && hasStock && rec.stackSpec
                ? ` · ${rec.stackSpec.rawHeightM.toFixed(2)}m`
                : '';
            const badgeHtml = hasStock
                ? `<span class="badge ${badgeBg} ms-1">${count}</span> <small class="opacity-75">(${fmt(qty)}${heightHint})</small>`
                : `<small class="opacity-75 ms-1">(0)</small>`;
            return `<button type="button" class="${cls}" data-loc="${escapeHtml(norm)}" onclick="Warehouse3D.focusBayEntry('${escapeJsStr(bayId)}', null, true)">${escapeHtml(rec.label)}${badgeHtml}</button>`;
        };

        const a1Ids = [], a2Ids = [], bIds = [], b2Ids = [], structIds = [];
        for (let i = 1; i <= 13; i++) { a1Ids.push(`A1-${i}`); a2Ids.push(`A2-${i}`); }
        for (let i = 1; i <= 10; i++) { bIds.push(`B-${i}`); b2Ids.push(`B2-${i}`); }
        bayRecords.forEach((rec, id) => { if (rec.zone === 'HINH_YARD') structIds.push(id); });

        const extChips = [makeBayChip('REMAIN')];
        Array.from(otherZonesMap.keys()).sort().forEach(k => {
            const items = otherZonesMap.get(k) || [];
            const sum = items.reduce((s, it) => s + (parseFloat(it.qty) || 0), 0);
            const hasStock = items.length > 0 && sum > 0;
            const norm = normalizeLocKey(k);
            extChips.push(`<button type="button" class="w3d-zone-chip ${hasStock ? 'has-stock' : 'is-empty'}" data-loc="${escapeHtml(norm)}" onclick="Warehouse3D.focusBayEntry('${escapeJsStr(k)}', null, true)">${escapeHtml(k)} <span class="badge bg-secondary ms-1">${items.length}</span> <small class="opacity-75">(${fmt(sum)})</small></button>`);
        });

        const groups = [
            { label: 'Tấm A1:', html: a1Ids.map(makeBayChip).join('') },
            { label: 'Tấm A2:', html: a2Ids.map(makeBayChip).join('') },
            { label: 'Tấm B:', html: bIds.map(makeBayChip).join('') },
            { label: 'Tấm B2:', html: b2Ids.map(makeBayChip).join('') }
        ];
        if (structIds.length > 0) {
            groups.push({ label: 'Thép Hình:', html: structIds.map(makeBayChip).join('') });
        }
        groups.push({ label: 'Khác:', html: extChips.join('') });

        container.innerHTML = groups.map(g =>
            `<div class="w3d-zone-group"><span class="w3d-zone-group-label">${g.label}</span>${g.html}</div>`
        ).join('');
    }

    function inspectExternalZone(zoneKey, btnEl) {
        selectedBayId = null;
        focusedCode = null;
        xrayMatchedBayIds.clear();
        clearHighlightPin();
        applyXrayStyle();
        highlightActiveLocationChip(zoneKey);
        if (btnEl) btnEl.classList.add('active');
        const items = otherZonesMap.get(zoneKey) || [];
        renderInspector({ id: zoneKey, zone: 'OTHER', label: zoneKey, items, totalQty: items.reduce((s, it) => s + (parseFloat(it.qty) || 0), 0) });
    }

    const W3D_TIER_COLORS = ['#38bdf8', '#f59e0b', '#a78bfa', '#34d399', '#f472b6', '#fb923c', '#60a5fa', '#facc15', '#4ade80', '#e879f9', '#2dd4bf', '#f87171'];
    let sheetSliceMat = null;

    function clearSheetSliceHighlight(skipStyleRefresh = false) {
        const hadPrev = Boolean(sheetSliceGroup);
        if (sheetSliceGroup && scene) {
            scene.remove(sheetSliceGroup);
        }
        sheetSliceGroup = null;
        sheetSliceBayId = null;
        activeHighlightedStt = null;
        if (!skipStyleRefresh && hadPrev && hasActive3dFilter) {
            applyXrayStyle();
        }
    }

    function clearSearchSliceHighlights() {
        if (searchSliceGroup && scene) {
            scene.remove(searchSliceGroup);
        }
        searchSliceGroup = null;
        searchSliceMat = null;
        searchArrowRefs = [];
    }

    function isSttInFilteredRanges(bayId, stt) {
        const ranges = filterMatchedRangesByBay.get(bayId);
        if (!ranges || ranges.length === 0) return false;
        return ranges.some(r => stt >= r.sttStart && stt <= r.sttEnd);
    }

    function isTierInFilteredRanges(bayId, tier) {
        const ranges = filterMatchedRangesByBay.get(bayId);
        if (!ranges || ranges.length === 0 || !tier) return false;
        return ranges.some(r => !(tier.sttEnd < r.sttStart || tier.sttStart > r.sttEnd));
    }

    // Tạo mũi tên 3D màu đỏ hướng thẳng mũi nhọn xuống chồng thép khớp tìm kiếm
    function createRedDownArrowMesh(headGeo, shaftGeo, capGeo, arrowMat, capMat) {
        const grp = new THREE.Group();
        const head = new THREE.Mesh(headGeo, arrowMat);
        head.rotation.x = Math.PI; // Quay đầu nhọn hướng thẳng xuống (-Y)
        head.position.y = 0.40;    // Đỉnh nhọn nằm đúng tại y = 0
        grp.add(head);

        const shaft = new THREE.Mesh(shaftGeo, arrowMat);
        shaft.position.y = 0.78 + 0.36;
        grp.add(shaft);

        const cap = new THREE.Mesh(capGeo, capMat);
        cap.position.y = 0.78 + 0.72 + 0.03;
        grp.add(cap);
        return grp;
    }

    // Tạo vật liệu thép tấm tô ĐỎ trực tiếp trên tấm thép (giữ nguyên vân gân thép, KHÔNG vẽ viền dây)
    function getOrBuildRedPlateMaterial(mesh) {
        if (mesh.userData.redMat) return mesh.userData.redMat;
        const orig = mesh.userData.origMat || mesh.material;
        const makeRed = (m) => {
            const rm = m.clone();
            rm.color.setHex(0xdc2626);
            if (rm.emissive) {
                rm.emissive.setHex(0x7f1d1d);
                rm.emissiveIntensity = 0.28;
            }
            rm.metalness = 0.35;
            rm.roughness = 0.34;
            return rm;
        };
        mesh.userData.redMat = Array.isArray(orig) ? orig.map(makeRed) : makeRed(orig);
        return mesh.userData.redMat;
    }

    // Gắn mũi tên 3D màu đỏ chỉ thẳng xuống các chồng thép khớp bộ lọc (bản thân tấm thép khớp đã được tô màu đỏ trực tiếp trong applyXrayStyle, không viền!)
    function renderSearchSlicesIn3D() {
        clearSearchSliceHighlights();
        if (!scene || !hasActive3dFilter || (filterMatchedRangesByBay.size === 0 && filterMatchedBayIds.size === 0)) return;

        searchSliceGroup = new THREE.Group();

        const arrowHeadGeo = new THREE.ConeGeometry(0.48, 0.80, 20);
        const arrowShaftGeo = new THREE.CylinderGeometry(0.19, 0.19, 0.72, 20);
        const arrowCapGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.06, 20);
        const arrowRedMat = new THREE.MeshStandardMaterial({
            color: 0xdc2626,
            emissive: 0x991b1b,
            emissiveIntensity: 0.36,
            roughness: 0.28,
            metalness: 0.22
        });
        const arrowCapMat = new THREE.MeshStandardMaterial({
            color: 0xfef2f2,
            emissive: 0xfca5a5,
            emissiveIntensity: 0.18,
            roughness: 0.35,
            metalness: 0.15
        });

        filterMatchedBayIds.forEach(bayId => {
            const rec = bayRecords.get(bayId);
            if (!rec) return;
            const ranges = filterMatchedRangesByBay.get(bayId);
            const arrowZ = rec.z + ((ranges && ranges[0] && ranges[0].tier && ranges[0].tier.tierZ) ? ranges[0].tier.tierZ : 0);
            const baseY = Math.max(0.55, (rec.stackHeight || 0.3) + 0.38);
            const arrowMesh = createRedDownArrowMesh(arrowHeadGeo, arrowShaftGeo, arrowCapGeo, arrowRedMat, arrowCapMat);
            arrowMesh.position.set(rec.x, baseY, arrowZ);
            searchSliceGroup.add(arrowMesh);
            searchArrowRefs.push({ mesh: arrowMesh, baseY });
        });

        scene.add(searchSliceGroup);
    }

    // Tô ĐỎ trực tiếp đúng tấm thép STT #k (hoặc tầng STT #start..#end) khi click/trỏ chuột — KHÔNG viền xanh/vàng!
    function highlightSheetIn3D(bayId, sttStart, sttEnd, dismissFlash = false) {
        if (dismissFlash && (xrayMatchedBayIds.size > 0 || highlightGroup)) {
            xrayMatchedBayIds.clear();
            clearHighlightPin();
        }
        const prevSliceBay = sheetSliceBayId;
        clearSheetSliceHighlight(true);
        if (!scene || !bayId) return;
        const rec = bayRecords.get(bayId);
        if (!rec || !rec.stackSpec || !rec.stackSpec.tiers || rec.stackSpec.tiers.length === 0) return;

        const tier = rec.stackSpec.tiers.find(t => sttStart >= t.sttStart && sttStart <= t.sttEnd);
        if (!tier || tier.renderYStart === undefined || tier.renderYEnd === undefined) return;

        const tierSpan = Math.max(1, tier.plates);
        const tierRenderH = Math.max(0.008, tier.renderYEnd - tier.renderYStart);
        const relStart = Math.max(0, sttStart - tier.sttStart) / tierSpan;
        const relEnd = Math.min(tierSpan, (sttEnd || sttStart) - tier.sttStart + 1) / tierSpan;

        const y0 = tier.renderYStart + relStart * tierRenderH;
        const y1 = tier.renderYStart + relEnd * tierRenderH;
        const sliceH = Math.max(0.022, y1 - y0);
        const sliceCenterY = (y0 + y1) / 2;
        const sw = (tier.drawW || (rec.w * 0.8)) + 0.014;
        const sl = (tier.drawL || (rec.d * 0.85)) + 0.014;
        const sz = tier.tierZ || 0;

        sheetSliceGroup = new THREE.Group();
        sheetSliceGroup.position.set(rec.x, sliceCenterY, rec.z + sz);

        const glowGeo = new THREE.BoxGeometry(sw, sliceH, sl);
        sheetSliceMat = new THREE.MeshStandardMaterial({
            map: (T && T.plate) ? T.plate.map : null,
            color: 0xdc2626,
            emissive: 0x991b1b,
            emissiveIntensity: 0.32,
            roughness: 0.32,
            metalness: 0.32
        });
        const glowMesh = new THREE.Mesh(glowGeo, sheetSliceMat);
        sheetSliceGroup.add(glowMesh);
        scene.add(sheetSliceGroup);
        sheetSliceBayId = bayId;
        activeHighlightedStt = sttStart;
        if (hasActive3dFilter && prevSliceBay !== bayId) {
            applyXrayStyle();
        }
    }

    function setInspectorTab(tab) {
        inspectorTab = tab === 'layers' ? 'layers' : 'sheets';
        inspectorSheetLimit = 160;
        const rec = selectedBayId ? bayRecords.get(selectedBayId) : null;
        if (rec) renderInspector(rec);
    }

    function toggleSttDirection() {
        inspectorSttAsc = !inspectorSttAsc;
        const rec = selectedBayId ? bayRecords.get(selectedBayId) : null;
        if (rec) renderInspector(rec);
    }

    function setSttJumpFilter(val) {
        inspectorSttFilter = String(val || '').trim();
        const rec = selectedBayId ? bayRecords.get(selectedBayId) : null;
        if (!rec) return;
        const num = parseInt(inspectorSttFilter, 10);
        if (!isNaN(num) && num >= 1 && rec.stackSpec && num <= rec.stackSpec.totalPlates) {
            highlightSheetIn3D(rec.id, num, num, true);
        } else {
            clearSheetSliceHighlight();
        }
        renderInspector(rec, true);
    }

    function showAllInspectorSheets() {
        inspectorSheetLimit = 10000;
        const rec = selectedBayId ? bayRecords.get(selectedBayId) : null;
        if (rec) renderInspector(rec, true);
    }

    function closeInspector() {
        clearSheetSliceHighlight();
        const insp = document.getElementById('warehouse3dInspector');
        if (insp) insp.style.display = 'none';
        if (containerEl) containerEl.classList.remove('insp-open');
    }

    function renderInspector(rec, preserveInputFocus = false) {
        activeInspectorLoc = rec.origLoc || rec.label;
        const insp = document.getElementById('warehouse3dInspector');
        if (insp) insp.style.display = 'flex';
        if (containerEl) containerEl.classList.add('insp-open');
        const zoneEl = document.getElementById('w3dBayZone');
        const titleEl = document.getElementById('w3dBayTitle');
        const totalEl = document.getElementById('w3dBayTotal');
        const bodyEl = document.getElementById('w3dBayBody');
        if (!bodyEl) return;

        const zoneLabels = {
            TAM_LEFT: { txt: 'THÉP TẤM — DÃY TRÁI (B / B2)', cls: 'bg-success' },
            TAM: { txt: 'THÉP TẤM — DÃY PHẢI (A1 / A2)', cls: 'bg-success' },
            REMAIN: { txt: 'KHU HÀNG REMAIN (Ô ĐEN)', cls: 'bg-dark text-warning border border-warning' },
            OTHER: { txt: 'BÃI THÉP TẤM PHỤ', cls: 'bg-secondary' }
        };
        const zInfo = zoneLabels[rec.zone] || zoneLabels.OTHER;
        zoneEl.className = `badge mb-1 ${zInfo.cls}`;
        zoneEl.textContent = zInfo.txt;
        titleEl.textContent = `Vị trí: ${rec.label}`;
        totalEl.textContent = fmt(rec.totalQty || 0);

        const spec = rec.stackSpec || computeRealStackSpec(rec.items || []);
        let html = '';

        // Gom nhóm tổng số lượng theo từng loại thép (Mã VT + Độ dày + Quy cách + Dự án) kể cả khi xếp xen kẽ nhiều tầng
        const typeSummaryMap = new Map();
        const tierColorByIdx = [];
        if (spec && Array.isArray(spec.tiers)) {
            spec.tiers.forEach((t, ti) => {
                const codeStr = String(t.item.code || '').trim();
                const batchStr = String(t.item.batch || '').trim();
                const projStr = String(t.item.project || '').trim();
                const tKey = `${codeStr.toUpperCase()}|${t.thickMm}|${batchStr.toUpperCase()}|${projStr.toUpperCase()}`;
                if (!typeSummaryMap.has(tKey)) {
                    const color = W3D_TIER_COLORS[typeSummaryMap.size % W3D_TIER_COLORS.length];
                    typeSummaryMap.set(tKey, {
                        key: tKey,
                        code: codeStr || '-',
                        name: t.item.name || '',
                        batch: batchStr,
                        project: projStr,
                        thickMm: t.thickMm,
                        plates: 0,
                        tiersCount: 0,
                        firstStt: t.sttStart,
                        lastStt: t.sttEnd,
                        color
                    });
                }
                const entry = typeSummaryMap.get(tKey);
                entry.plates += (t.plates || 0);
                entry.tiersCount += 1;
                entry.lastStt = t.sttEnd;
                tierColorByIdx[ti] = entry.color;
            });
        }
        const typeSummaryList = Array.from(typeSummaryMap.values());

        if ((rec.zone === 'TAM' || rec.zone === 'TAM_LEFT') && spec && spec.totalHeightM > 0) {
            const hInfo = spec.heat || getStackHeatInfo(spec.rawHeightM);
            const rawH = spec.rawHeightM || spec.totalHeightM;
            const perTypeHtml = typeSummaryList.length > 0
                ? `<div class="mt-2 pt-2" style="border-top:1px dashed rgba(148,163,184,0.28);">
                    <div class="text-secondary fw-bold mb-1" style="font-size:0.68rem; text-transform:uppercase; letter-spacing:0.03em;">
                        <i class="fa-solid fa-calculator text-warning me-1"></i>Tổng số lượng mỗi loại (${typeSummaryList.length} loại):
                    </div>
                    <div class="d-flex flex-column gap-1">
                        ${typeSummaryList.map(tp => `
                            <div class="d-flex justify-content-between align-items-center px-2 py-1 rounded-2" style="background:rgba(30,41,59,0.75); border-left:3px solid ${tp.color}; font-size:0.73rem;">
                                <span class="text-light text-truncate me-2" title="${escapeHtml(tp.code)} · ${escapeHtml(tp.name)}${tp.project ? ` [${escapeHtml(tp.project)}]` : ''} (${escapeHtml(tp.batch || '-')})">
                                    <strong class="text-white">${escapeHtml(tp.code)}</strong>
                                    <span class="text-warning fw-bold ms-1">${tp.thickMm}mm</span>
                                    ${tp.project ? `<span class="w3d-proj-tag ms-1">${escapeHtml(tp.project)}</span>` : ''}
                                    ${tp.batch ? `<small class="text-secondary ms-1">(${escapeHtml(tp.batch)})</small>` : ''}
                                    ${tp.tiersCount > 1 ? `<small class="text-info ms-1">· ${tp.tiersCount} tầng</small>` : ''}
                                </span>
                                <span class="badge fw-bold" style="background:rgba(250,204,21,0.16); color:#fde047; border:1px solid rgba(250,204,21,0.38); font-size:0.72rem;">${fmt(tp.plates)} tờ</span>
                            </div>
                        `).join('')}
                    </div>
                </div>`
                : '';

            html += `<div class="px-2 py-2 mb-2 rounded-2" style="background:rgba(15,23,42,0.75); border:1px solid rgba(148,163,184,0.3); font-size:0.75rem;">
                <div class="d-flex justify-content-between align-items-center mb-1">
                    <span class="text-info"><i class="fa-solid fa-ruler-vertical me-1"></i>Cao thực tế: <strong class="text-white">${rawH.toFixed(2)}m</strong> <small class="opacity-75">/ 2.5m</small></span>
                    <span class="badge ${hInfo.badgeCls}">${escapeHtml(hInfo.txt)}</span>
                </div>
                <div class="d-flex justify-content-between align-items-center text-warning">
                    <span><i class="fa-solid fa-layer-group me-1"></i>Độ dày: <strong>${escapeHtml(spec.thicknessSummary)}</strong></span>
                    <span class="text-light">Tổng: <strong>${spec.totalPlates} tờ</strong> <small class="text-secondary">(STT 1→${spec.totalPlates})</small></span>
                </div>
                ${perTypeHtml}
            </div>`;
        }

        if (rec.zone === 'REMAIN') {
            html += `<div class="p-3 rounded-3 small mb-3 text-light" style="background:rgba(15,23,42,0.88); border:1px solid rgba(250,204,21,0.45);">
                <i class="fa-solid fa-boxes-stacked text-warning me-2"></i>Khu vực lưu trữ thép dư / tái sử dụng (<strong class="text-warning">Remain</strong>).
                <div class="mt-2"><a href="https://script.google.com/macros/s/AKfycbyW9fLwEXojWtdJ3foMZiaECAIE9uS_pZjNUHhiEPpUbkUxl2daHvAWaIi-1Ami-moE/exec" target="_blank" rel="noopener" class="btn btn-sm btn-warning fw-bold w-100"><i class="fa-solid fa-arrow-up-right-from-square me-1"></i> Mở Hệ Thống Quản Lý Remain</a></div>
            </div>`;
        }

        if (!rec.items || rec.items.length === 0 || !spec || spec.totalPlates === 0) {
            html += `<div class="text-center text-secondary py-4">
                <i class="fa-regular fa-square fs-2 mb-2 d-block opacity-50"></i>
                <div class="fw-bold text-light">Ô hiện đang trống</div>
                <small class="d-block mb-3">Bạn có thể thêm từng mã hoặc nhập &amp; xếp STT nhanh nhiều loại cùng lúc cho vị trí ${escapeHtml(rec.label)}.</small>
                <button type="button" class="btn btn-sm btn-warning fw-bold w-100" onclick="Warehouse3D.openSeqEditor('${escapeJsStr(rec.id)}')">
                    <i class="fa-solid fa-wand-magic-sparkles me-1"></i>Nhập &amp; Xếp STT nhanh nhiều loại
                </button>
            </div>`;
            bodyEl.innerHTML = html;
            return;
        }

        // MẶT CẮT CHỒNG THÉP (thanh dọc tỷ lệ thật, STT #1 ở dưới cùng) — bấm từng tầng để sáng trên 3D
        const totalH = Math.max(0.001, spec.rawHeightM || spec.totalHeightM);
        const minSegPct = Math.min(6, 100 / Math.max(1, spec.tiers.length));
        html += `<div class="w3d-xsec-wrap">
            <div class="w3d-xsec-ruler"><span>${totalH.toFixed(2)}m</span><span>${(totalH / 2).toFixed(2)}m</span><span>0m</span></div>
            <div class="w3d-xsec-bar">
                ${spec.tiers.map((t, ti) => {
                    const pct = Math.max(minSegPct, (t.heightM / totalH) * 100);
                    const col = tierColorByIdx[ti] || W3D_TIER_COLORS[ti % W3D_TIER_COLORS.length];
                    const rng = t.sttStart === t.sttEnd ? `#${t.sttStart}` : `#${t.sttStart}–${t.sttEnd}`;
                    return `<div class="w3d-xsec-seg" style="flex:0 0 ${pct.toFixed(2)}%; --seg:${col};"
                        title="STT ${rng} · ${escapeHtml(t.item.code)} · ${t.thickMm}mm × ${t.plates} tờ"
                        onmouseenter="Warehouse3D.highlightSheetIn3D('${escapeJsStr(rec.id)}', ${t.sttStart}, ${t.sttEnd})"
                        onclick="Warehouse3D.highlightSheetIn3D('${escapeJsStr(rec.id)}', ${t.sttStart}, ${t.sttEnd}, true)">
                        <span class="w3d-xsec-lbl">${rng} · ${t.thickMm}mm</span>
                    </div>`;
                }).join('')}
            </div>
            <div class="w3d-xsec-legend">
                ${[...spec.tiers].reverse().map((t) => {
                    const ti = spec.tiers.indexOf(t);
                    const col = tierColorByIdx[ti] || W3D_TIER_COLORS[ti % W3D_TIER_COLORS.length];
                    const rng = t.sttStart === t.sttEnd ? `#${t.sttStart}` : `#${t.sttStart}–${t.sttEnd}`;
                    return `<div class="w3d-xsec-leg-row" onmouseenter="Warehouse3D.highlightSheetIn3D('${escapeJsStr(rec.id)}', ${t.sttStart}, ${t.sttEnd})" onclick="Warehouse3D.highlightSheetIn3D('${escapeJsStr(rec.id)}', ${t.sttStart}, ${t.sttEnd}, true)">
                        <i style="background:${col}"></i><b>${rng}</b><span title="${escapeHtml(t.item.name || '')}${t.item.project ? ` [${escapeHtml(t.item.project)}]` : ''}">${escapeHtml(t.item.code)} · ${t.thickMm}mm${t.item.project ? ` · <strong class="text-info fw-semibold">${escapeHtml(t.item.project)}</strong>` : ''}</span><em class="w3d-xsec-qty">${fmt(t.plates)} tờ</em>
                    </div>`;
                }).join('')}
            </div>
        </div>`;

        // Thanh chuyển đổi chế độ: "Từng Tờ (STT 1->N)" vs "Theo Tầng Mã (Đảo tầng)"
        const dirLabel = inspectorSttAsc ? 'STT 1 (Đáy) ↑' : `Đỉnh (#${spec.totalPlates}) ↓`;
        html += `<div class="w3d-stack-toolbar">
            <button type="button" class="w3d-tab-btn ${inspectorTab === 'sheets' ? 'active' : ''}" onclick="Warehouse3D.setInspectorTab('sheets')">
                <i class="fa-solid fa-bars-staggered me-1"></i>Từng tờ (${spec.totalPlates})
            </button>
            <button type="button" class="w3d-tab-btn ${inspectorTab === 'layers' ? 'active' : ''}" onclick="Warehouse3D.setInspectorTab('layers')">
                <i class="fa-solid fa-layer-group me-1"></i>Tầng (${spec.tiers.length})
            </button>
            <button type="button" class="btn btn-sm btn-outline-light py-0 px-2" style="font-size:0.7rem; white-space:nowrap;" onclick="Warehouse3D.toggleSttDirection()" title="Đổi chiều hiển thị Đáy <-> Đỉnh">
                ${dirLabel}
            </button>
        </div>
        <button type="button" class="btn btn-sm btn-warning fw-bold w-100 mb-2" onclick="Warehouse3D.openSeqEditor('${escapeJsStr(rec.id)}')">
            <i class="fa-solid fa-wand-magic-sparkles me-1"></i>Sắp xếp STT nhanh (xếp xen kẽ từng tờ)
        </button>`;

        if (inspectorTab === 'sheets') {
            html += `<div class="mb-2 d-flex gap-1 align-items-center">
                <input type="text" inputmode="numeric" pattern="[0-9]*" id="w3dSttJumpInput" class="form-control form-control-sm bg-dark text-warning border-secondary fw-bold" style="font-size:0.76rem;" min="1" max="${spec.totalPlates}" value="${escapeHtml(inspectorSttFilter)}" placeholder="Nhập số STT tờ cần tìm (1 → ${spec.totalPlates})..." oninput="Warehouse3D.setSttJumpFilter(this.value)">
                ${inspectorSttFilter ? `<button type="button" class="btn btn-sm btn-outline-secondary py-1 px-2" onclick="Warehouse3D.setSttJumpFilter('')"><i class="fa-solid fa-xmark"></i></button>` : ''}
            </div>`;

            // Tạo danh sách từng tờ thép từ STT #1 (Dưới cùng / Đáy chồng) đến STT #N (Trên cùng / Đỉnh chồng)
            const filterNum = inspectorSttFilter ? parseInt(inspectorSttFilter, 10) : null;
            const sheetEntries = [];
            spec.tiers.forEach(tier => {
                const onePlateH = tier.plates > 0 ? (tier.heightM / tier.plates) : 0.012;
                for (let p = 0; p < tier.plates; p++) {
                    const stt = tier.sttStart + p;
                    if (filterNum && !isNaN(filterNum) && stt !== filterNum) continue;
                    sheetEntries.push({
                        stt,
                        tier,
                        it: tier.item,
                        y0: tier.yBottomM + p * onePlateH,
                        y1: tier.yBottomM + (p + 1) * onePlateH,
                        above: spec.totalPlates - stt
                    });
                }
            });

            if (!inspectorSttAsc) sheetEntries.reverse();

            const visibleSheets = sheetEntries.slice(0, inspectorSheetLimit);
            if (visibleSheets.length === 0) {
                html += `<div class="text-center text-secondary small py-3">Không có tờ thép nào ở STT #${escapeHtml(inspectorSttFilter)} (Chồng này có STT 1 → ${spec.totalPlates}).</div>`;
            } else {
                html += visibleSheets.map(sh => {
                    const isBottom = sh.stt === 1;
                    const isTop = sh.stt === spec.totalPlates;
                    const isMatchedCode = focusedCode && String(sh.it.code || '').trim().toUpperCase() === String(focusedCode).trim().toUpperCase();
                    const isMatchedFilter = isSttInFilteredRanges(rec.id, sh.stt);
                    const isActive = activeHighlightedStt === sh.stt || isMatchedCode || isMatchedFilter;
                    const posBadge = isBottom
                        ? `<span class="badge bg-warning text-dark ms-1" style="font-size:0.64rem;">ĐÁY CHỒNG (Dưới cùng)</span>`
                        : (isTop ? `<span class="badge bg-success ms-1" style="font-size:0.64rem;">ĐỈNH (Lấy ngay)</span>` : '');
                    const craneHint = sh.above === 0
                        ? `<span class="text-success fw-bold">Lấy ngay</span>`
                        : `<span class="text-secondary">Đè trên: <strong class="text-light">${sh.above} tờ</strong></span>`;
                    const rowCls = `w3d-sheet-row ${isActive ? 'is-active-stt' : ''}`;
                    const tierIdx = spec.tiers.indexOf(sh.tier);
                    const tierCol = tierColorByIdx[tierIdx] || W3D_TIER_COLORS[tierIdx % W3D_TIER_COLORS.length];
                    return `<div class="${rowCls}" style="--seg:${tierCol};" onmouseenter="Warehouse3D.highlightSheetIn3D('${escapeJsStr(rec.id)}', ${sh.stt}, ${sh.stt})" onclick="Warehouse3D.highlightSheetIn3D('${escapeJsStr(rec.id)}', ${sh.stt}, ${sh.stt}, true)">
                        <div class="d-flex justify-content-between align-items-center mb-1">
                            <div>
                                <span class="badge bg-primary fw-bold">STT #${sh.stt}</span>${posBadge}
                            </div>
                            <span class="badge bg-dark border border-secondary">${escapeHtml(sh.it.code)}</span>
                        </div>
                        <div class="fw-bold text-info d-flex align-items-center flex-wrap gap-1" style="font-size:0.78rem;">
                            <span>${escapeHtml(sh.it.name)}</span>
                            ${sh.it.project ? `<span class="w3d-proj-tag">${escapeHtml(sh.it.project)}</span>` : ''}
                        </div>
                        <div class="d-flex justify-content-between align-items-center mt-1" style="font-size:0.71rem; color:#cbd5e1;">
                            <span>${sh.tier.thickMm}mm × ${sh.tier.widthM}m × ${sh.tier.lengthM}m · <span class="text-warning">${escapeHtml(sh.it.batch || '-')}</span></span>
                            ${craneHint}
                        </div>
                        <div class="d-flex justify-content-between text-secondary mt-1" style="font-size:0.68rem;">
                            <span>Cao độ: ${sh.y0.toFixed(2)}m → ${sh.y1.toFixed(2)}m</span>
                            <span class="text-truncate ms-2" style="max-width:145px;">${escapeHtml(sh.it.project || '-')}</span>
                        </div>
                    </div>`;
                }).join('');

                if (sheetEntries.length > inspectorSheetLimit) {
                    html += `<button type="button" class="btn btn-sm btn-outline-warning w-100 fw-bold mt-1" onclick="Warehouse3D.showAllInspectorSheets()">
                        Xem toàn bộ ${sheetEntries.length} tờ thép (đang hiện ${inspectorSheetLimit} tờ)
                    </button>`;
                }
            }
        } else {
            // Chế độ "Theo Tầng Xếp": hiển thị dải STT #start -> #end của từng lô, cho phép Đảo tầng Lên/Xuống, Sửa, Chuyển, Xóa
            const orderedTiers = inspectorSttAsc ? [...spec.tiers] : [...spec.tiers].reverse();
            html += orderedTiers.map(tier => {
                const it = tier.item;
                const idx = tier.itemIdx;
                const isFound = (focusedCode && String(it.code || '').trim().toUpperCase() === String(focusedCode).trim().toUpperCase()) || isTierInFilteredRanges(rec.id, tier);
                const sttText = tier.sttStart === tier.sttEnd ? `STT #${tier.sttStart}` : `STT #${tier.sttStart} → #${tier.sttEnd}`;
                const posTag = tier.sttStart === 1
                    ? ' <span class="badge bg-warning text-dark" style="font-size:0.64rem;">Đáy</span>'
                    : (tier.sttEnd === spec.totalPlates ? ' <span class="badge bg-success" style="font-size:0.64rem;">Đỉnh</span>' : '');
                const canMoveDown = idx > 0; // Đưa xuống gần STT #1 hơn
                const canMoveUp = idx < rec.items.length - 1; // Đưa lên gần đỉnh chồng hơn
                const tierIdx = spec.tiers.indexOf(tier);
                const tierCol = tierColorByIdx[tierIdx] || W3D_TIER_COLORS[tierIdx % W3D_TIER_COLORS.length];
                return `<div class="w3d-item-card ${isFound ? 'is-found' : ''}" style="border-left-color:${tierCol};" onmouseenter="Warehouse3D.highlightSheetIn3D('${escapeJsStr(rec.id)}', ${tier.sttStart}, ${tier.sttEnd})">
                    <div class="d-flex justify-content-between align-items-center mb-1">
                        <div>
                            <span class="badge bg-primary">${sttText}</span>${posTag}
                            <span class="badge ${isFound ? 'bg-warning text-dark' : 'bg-dark border border-secondary'} ms-1">${escapeHtml(it.code)}</span>
                        </div>
                        <span class="fw-bold text-warning">SL: ${fmt(it.qty)}</span>
                    </div>
                    <div class="fw-bold text-info small mb-1">${escapeHtml(it.name)}</div>
                    <div class="d-flex justify-content-between mb-1" style="font-size: 0.72rem; color: #cbd5e1;">
                        <span><i class="fa-solid fa-layer-group text-warning me-1"></i>${tier.thickMm}mm × ${tier.widthM}m × ${tier.lengthM}m</span>
                        <span>Cao: <strong class="text-white">${tier.yBottomM.toFixed(2)}→${tier.yTopM.toFixed(2)}m</strong> · Đè: <strong>${tier.platesAbove}</strong></span>
                    </div>
                    <div class="d-flex justify-content-between text-secondary mb-2" style="font-size: 0.74rem; color: #94a3b8 !important;">
                        <span><i class="fa-solid fa-tag me-1"></i>${escapeHtml(it.batch || '-')}</span>
                        <span class="text-truncate ms-2" title="${escapeHtml(it.project)}"><i class="fa-solid fa-building me-1"></i>${escapeHtml(it.project || '-')}</span>
                    </div>
                    <div class="d-flex gap-1 pt-1 border-top border-secondary border-opacity-25">
                        <button type="button" class="btn btn-outline-light btn-sm py-0 px-2" style="font-size:0.72rem;" ${canMoveDown ? '' : 'disabled'} title="Hạ tầng này xuống dưới (gần STT #1)" onclick="Warehouse3D.moveStackLayer('${escapeJsStr(rec.id)}', ${idx}, -1)"><i class="fa-solid fa-arrow-down"></i></button>
                        <button type="button" class="btn btn-outline-light btn-sm py-0 px-2" style="font-size:0.72rem;" ${canMoveUp ? '' : 'disabled'} title="Đưa tầng này lên trên (gần đỉnh chồng)" onclick="Warehouse3D.moveStackLayer('${escapeJsStr(rec.id)}', ${idx}, 1)"><i class="fa-solid fa-arrow-up"></i></button>
                        <button type="button" class="btn btn-outline-info btn-sm py-0 px-2 flex-fill" style="font-size:0.73rem;" onclick="Warehouse3D.openEditModal('${escapeJsStr(rec.id)}', ${idx})"><i class="fa-solid fa-pen me-1"></i>Sửa</button>
                        <button type="button" class="btn btn-outline-warning btn-sm py-0 px-2 flex-fill" style="font-size:0.73rem;" onclick="Warehouse3D.openMoveModal('${escapeJsStr(rec.id)}', ${idx})"><i class="fa-solid fa-right-left me-1"></i>Chuyển</button>
                        <button type="button" class="btn btn-outline-danger btn-sm py-0 px-2" style="font-size:0.73rem;" title="Xóa khỏi ô" onclick="Warehouse3D.deleteItemFromBay('${escapeJsStr(rec.id)}', ${idx})"><i class="fa-solid fa-trash"></i></button>
                    </div>
                </div>`;
            }).join('');
        }

        bodyEl.innerHTML = html;
        if (preserveInputFocus) {
            const inp = document.getElementById('w3dSttJumpInput');
            if (inp) {
                inp.focus();
                const len = inp.value.length;
                try { inp.setSelectionRange(len, len); } catch (_) {}
            }
        } else {
            const foundCard = bodyEl.querySelector('.w3d-item-card.is-found, .w3d-sheet-row.is-active-stt');
            if (foundCard) {
                setTimeout(() => foundCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 50);
            }
        }
    }

    // ==================== PHÂN BỔ / SỬA / CHUYỂN Ô / XÓA THÉP TRÊN KHO 3D ====================
    function populateTargetLocSelect(selectedLoc) {
        const sel = document.getElementById('bayAllocTargetLoc');
        if (!sel) return;
        const locs = [];
        for (let i = 1; i <= 13; i++) locs.push(`A1-${i}`);
        for (let i = 1; i <= 13; i++) locs.push(`A2-${i}`);
        for (let i = 1; i <= 10; i++) locs.push(`B-${i}`);
        for (let i = 1; i <= 10; i++) locs.push(`B2-${i}`);
        locs.push('REMAIN');
        otherZonesMap.forEach((_, k) => { if (!locs.includes(k)) locs.push(k); });
        if (selectedLoc && !locs.includes(selectedLoc)) locs.unshift(selectedLoc);

        sel.innerHTML = locs.map(l => `<option value="${escapeHtml(l)}" ${l === selectedLoc ? 'selected' : ''}>${escapeHtml(l)}</option>`).join('');
    }

    function formatMasterSelectOption(state) {
        if (!state.id || !state.element) return state.text;
        const el = state.element;
        const code = el.getAttribute('data-code') || '';
        const name = el.getAttribute('data-name') || '';
        const proj = el.getAttribute('data-proj') || '';
        const batch = el.getAttribute('data-batch') || '-';
        const projHtml = proj ? ` <span class="w3d-opt-proj">${escapeHtml(proj)}</span>` : '';
        const html = `<span class="w3d-opt-row"><strong class="w3d-opt-code">${escapeHtml(code)}</strong> <span class="w3d-opt-sep">|</span> <span class="w3d-opt-name">${escapeHtml(name)}</span>${projHtml} <span class="w3d-opt-batch">(${escapeHtml(batch)})</span></span>`;
        return window.jQuery ? window.jQuery(html) : state.text;
    }

    function buildMasterOptionTag(m, idx) {
        const code = String(m.code || '').trim();
        const name = String(m.name || '').trim();
        const proj = String(m.project || '').trim();
        const batch = String(m.batch || '-').trim() || '-';
        const projPlain = proj ? ` [${escapeHtml(proj)}]` : '';
        return `<option value="${idx}" data-code="${escapeHtml(code)}" data-name="${escapeHtml(name)}" data-proj="${escapeHtml(proj)}" data-batch="${escapeHtml(batch)}">${escapeHtml(code)} | ${escapeHtml(name)}${projPlain} (${escapeHtml(batch)})</option>`;
    }

    function populateMasterSelect() {
        const sel = document.getElementById('bayAllocMasterSelect');
        if (!sel) return;
        const list = (typeof masterItemsData !== 'undefined' && Array.isArray(masterItemsData)) ? masterItemsData : [];
        const seen = new Set();
        let html = '<option value="">-- Gõ tìm Mã VT / Tên thép / Dự án... --</option>';
        list.forEach((m, i) => {
            const k = seqTypeKey(m);
            if (seen.has(k)) return;
            seen.add(k);
            html += buildMasterOptionTag(m, i);
        });
        sel.innerHTML = html;
        if (window.jQuery && $.fn.select2) {
            const $sel = $(sel);
            if ($sel.hasClass('select2-hidden-accessible')) $sel.select2('destroy');
            $sel.select2({
                dropdownParent: $('#bayAllocateModal'),
                width: '100%',
                templateResult: formatMasterSelectOption,
                templateSelection: formatMasterSelectOption
            });
        }
    }

    function onMasterItemPicked(idxStr) {
        const idx = parseInt(idxStr, 10);
        if (isNaN(idx) || !masterItemsData[idx]) return;
        const m = masterItemsData[idx];
        document.getElementById('bayAllocCode').value = m.code || '';
        document.getElementById('bayAllocName').value = m.name || '';
        document.getElementById('bayAllocBatch').value = m.batch || '';
        document.getElementById('bayAllocProject').value = m.project || '';
        document.getElementById('bayAllocQty').focus();
    }

    function getBayItemsByLabel(locLabel) {
        const rec = bayRecords.get(locLabel);
        if (rec) return rec.items;
        return otherZonesMap.get(normalizeLocKey(locLabel)) || [];
    }

    function openAddModal() {
        const targetLoc = activeInspectorLoc || selectedBayId || 'A1-1';
        editingLayerIdx = -1;
        document.getElementById('bayAllocMode').value = 'add';
        document.getElementById('bayAllocFromLoc').value = targetLoc;
        document.getElementById('bayAllocModalTitle').innerHTML = `<i class="fa-solid fa-plus-circle me-2"></i>Phân Bổ Thép Vào Ô ${escapeHtml(targetLoc)}`;
        document.getElementById('bayAllocPickerGroup').style.display = 'block';
        document.getElementById('bayAllocTargetLbl').textContent = 'Vị Trí Phân Bổ:';
        document.getElementById('bayAllocQtyLbl').textContent = 'Số Lượng Thêm:';
        const posGrp = document.getElementById('bayAllocStackPosGroup');
        if (posGrp) posGrp.style.display = 'flex';
        const posSel = document.getElementById('bayAllocStackPos');
        if (posSel) { posSel.value = 'top'; document.getElementById('bayAllocSttCol').style.display = 'none'; }

        ['bayAllocCode', 'bayAllocName', 'bayAllocBatch', 'bayAllocProject', 'bayAllocQty'].forEach(id => {
            const el = document.getElementById(id);
            el.value = '';
            el.readOnly = false;
        });

        populateMasterSelect();
        populateTargetLocSelect(targetLoc);
        bootstrap.Modal.getOrCreateInstance(document.getElementById('bayAllocateModal')).show();
    }

    function resolveOriginalLocation(bayIdOrLabel, item) {
        if (item && item.location) return String(item.location).trim();
        const rec = bayRecords.get(bayIdOrLabel);
        if (rec) return rec.origLoc || rec.label;
        return bayIdOrLabel;
    }

    function openEditModal(locId, itemIdx) {
        const items = getBayItemsByLabel(locId);
        const it = items[itemIdx];
        if (!it) return;
        editingLayerIdx = itemIdx;
        const sheetLoc = resolveOriginalLocation(locId, it);
        document.getElementById('bayAllocMode').value = 'update';
        document.getElementById('bayAllocFromLoc').value = sheetLoc;
        document.getElementById('bayAllocModalTitle').innerHTML = `<i class="fa-solid fa-pen me-2"></i>Sửa Số Lượng Tầng #${itemIdx + 1} Tại ${escapeHtml(sheetLoc)}`;
        document.getElementById('bayAllocPickerGroup').style.display = 'none';
        const posGrp = document.getElementById('bayAllocStackPosGroup');
        if (posGrp) posGrp.style.display = 'none';
        document.getElementById('bayAllocTargetLbl').textContent = 'Vị Trí Hiện Tại:';
        document.getElementById('bayAllocQtyLbl').textContent = 'Số Lượng Mới:';

        document.getElementById('bayAllocCode').value = it.code || '';
        document.getElementById('bayAllocName').value = it.name || '';
        document.getElementById('bayAllocBatch').value = it.batch || '';
        document.getElementById('bayAllocProject').value = it.project || '';
        document.getElementById('bayAllocQty').value = it.qty || 0;
        ['bayAllocCode', 'bayAllocName', 'bayAllocBatch', 'bayAllocProject'].forEach(id => { document.getElementById(id).readOnly = true; });

        populateTargetLocSelect(sheetLoc);
        bootstrap.Modal.getOrCreateInstance(document.getElementById('bayAllocateModal')).show();
    }

    function openMoveModal(locId, itemIdx) {
        const items = getBayItemsByLabel(locId);
        const it = items[itemIdx];
        if (!it) return;
        editingLayerIdx = itemIdx;
        const sheetLoc = resolveOriginalLocation(locId, it);
        document.getElementById('bayAllocMode').value = 'move';
        document.getElementById('bayAllocFromLoc').value = sheetLoc;
        document.getElementById('bayAllocModalTitle').innerHTML = `<i class="fa-solid fa-right-left me-2"></i>Chuyển Thép Từ ${escapeHtml(sheetLoc)}`;
        document.getElementById('bayAllocPickerGroup').style.display = 'none';
        const posGrp = document.getElementById('bayAllocStackPosGroup');
        if (posGrp) posGrp.style.display = 'flex';
        const posSel = document.getElementById('bayAllocStackPos');
        if (posSel) { posSel.value = 'top'; document.getElementById('bayAllocSttCol').style.display = 'none'; }
        document.getElementById('bayAllocTargetLbl').textContent = 'Chuyển Sang Ô:';
        document.getElementById('bayAllocQtyLbl').textContent = `SL Chuyển (Tối đa ${fmt(it.qty)}):`;

        document.getElementById('bayAllocCode').value = it.code || '';
        document.getElementById('bayAllocName').value = it.name || '';
        document.getElementById('bayAllocBatch').value = it.batch || '';
        document.getElementById('bayAllocProject').value = it.project || '';
        document.getElementById('bayAllocQty').value = it.qty || 0;
        ['bayAllocCode', 'bayAllocName', 'bayAllocBatch', 'bayAllocProject'].forEach(id => { document.getElementById(id).readOnly = true; });

        populateTargetLocSelect(sheetLoc);
        bootstrap.Modal.getOrCreateInstance(document.getElementById('bayAllocateModal')).show();
    }

    // Chèn tấm mới vào đúng vị trí vật lý trong chồng (Đỉnh chồng / Đáy STT #1 / Chèn tách đúng STT #k)
    function insertPlateRowAtStt(plateRows, newRow, posMode, targetStt) {
        const list = plateRows.map(r => ({ ...r }));
        if (posMode === 'bottom') {
            list.unshift(newRow);
            return list;
        }
        if (posMode === 'at_stt') {
            const stt = Math.max(1, parseInt(targetStt, 10) || 1);
            if (stt === 1) {
                list.unshift(newRow);
                return list;
            }
            let cur = 0;
            const out = [];
            let inserted = false;
            for (let i = 0; i < list.length; i++) {
                const row = list[i];
                const q = Math.max(1, Math.round(parseFloat(row.qty) || 0));
                const rStart = cur + 1;
                const rEnd = cur + q;
                if (!inserted && stt >= rStart && stt <= rEnd) {
                    const beforeCnt = stt - rStart;
                    const afterCnt = q - beforeCnt;
                    if (beforeCnt > 0) out.push({ ...row, qty: beforeCnt });
                    out.push(newRow);
                    if (afterCnt > 0) out.push({ ...row, qty: afterCnt });
                    inserted = true;
                } else {
                    out.push(row);
                }
                cur = rEnd;
            }
            if (!inserted) out.push(newRow);
            return out;
        }
        // Mặc định: đặt lên Đỉnh chồng
        list.push(newRow);
        return list;
    }

    // Thay thế danh sách thép tấm đã sắp thứ tự (STT 1 -> N) của 1 ô vào rawActualInvData (giữ nguyên thép hình nếu có)
    function replaceLocationPlatesInRaw(locName, orderedPlates) {
        const normLoc = normalizeLocKey(locName);
        const kept = [];
        let insertPos = -1;
        rawActualInvData.forEach((r) => {
            if (normalizeLocKey(r.location) === normLoc && !isStructuralSteelItem(r)) {
                if (insertPos === -1) insertPos = kept.length;
            } else {
                kept.push(r);
            }
        });
        const cleanNew = orderedPlates.filter(r => (parseFloat(r.qty) || 0) > 0).map(r => ({ ...r, location: locName }));
        if (insertPos === -1) kept.push(...cleanNew);
        else kept.splice(insertPos, 0, ...cleanNew);
        rawActualInvData.length = 0;
        rawActualInvData.push(...kept);
    }

    function getLocationAllRowsForSheet(locName) {
        const normLoc = normalizeLocKey(locName);
        return rawActualInvData.filter(r => normalizeLocKey(r.location) === normLoc);
    }

    async function moveStackLayer(bayId, layerIdx, delta) {
        const rec = bayRecords.get(bayId);
        if (!rec || !rec.items) return;
        const targetIdx = layerIdx + delta;
        if (targetIdx < 0 || targetIdx >= rec.items.length) return;
        const ordered = rec.items.map(r => ({ ...r }));
        const tmp = ordered[layerIdx];
        ordered[layerIdx] = ordered[targetIdx];
        ordered[targetIdx] = tmp;

        const locName = rec.origLoc || rec.label;
        replaceLocationPlatesInRaw(locName, ordered);
        clearSheetSliceHighlight();
        rebuildBays();
        selectBay(bayId);

        await persistCurrentDataToCache();
        try {
            await SteelAPI.postAction('saveActualInvAction', {
                payload: { op: 'syncBay', syncLocs: [{ loc: locName, items: getLocationAllRowsForSheet(locName) }] }
            });
            showAppToast(`Đã cập nhật thứ tự xếp chồng tại ${locName}!`, 'success');
        } catch (err) {
            showAppToast('Đã đảo tầng trên 3D (lưu cục bộ): ' + err.message, 'warning');
        }
    }

    async function applyActualInvChange(payload) {
        const qty = parseFloat(payload.qty) || 0;
        const touchedLocs = new Set();

        const getPlatesOf = (loc) => {
            const n = normalizeLocKey(loc);
            return rawActualInvData.filter(r => normalizeLocKey(r.location) === n && !isStructuralSteelItem(r)).map(r => ({ ...r }));
        };

        if (payload.op === 'add') {
            const curPlates = getPlatesOf(payload.toLoc);
            const newRow = { location: payload.toLoc, code: payload.code, name: payload.name, project: payload.project, batch: payload.batch, qty };
            const updated = insertPlateRowAtStt(curPlates, newRow, payload.posMode || 'top', payload.targetStt);
            replaceLocationPlatesInRaw(payload.toLoc, updated);
            touchedLocs.add(payload.toLoc);
        } else if (payload.op === 'update') {
            const curPlates = getPlatesOf(payload.fromLoc);
            const idx = (payload.layerIdx >= 0 && payload.layerIdx < curPlates.length)
                ? payload.layerIdx
                : curPlates.findIndex(r => r.code === payload.code && r.batch === payload.batch);
            if (idx !== -1) {
                if (qty <= 0) curPlates.splice(idx, 1);
                else curPlates[idx].qty = qty;
                replaceLocationPlatesInRaw(payload.fromLoc, curPlates);
                touchedLocs.add(payload.fromLoc);
            }
        } else if (payload.op === 'delete') {
            const curPlates = getPlatesOf(payload.fromLoc);
            const idx = (payload.layerIdx >= 0 && payload.layerIdx < curPlates.length)
                ? payload.layerIdx
                : curPlates.findIndex(r => r.code === payload.code && r.batch === payload.batch);
            if (idx !== -1) {
                curPlates.splice(idx, 1);
                replaceLocationPlatesInRaw(payload.fromLoc, curPlates);
                touchedLocs.add(payload.fromLoc);
            }
        } else if (payload.op === 'move') {
            const srcPlates = getPlatesOf(payload.fromLoc);
            const idx = (payload.layerIdx >= 0 && payload.layerIdx < srcPlates.length)
                ? payload.layerIdx
                : srcPlates.findIndex(r => r.code === payload.code && r.batch === payload.batch);
            if (idx !== -1) {
                const remain = roundQty(Math.max(0, (parseFloat(srcPlates[idx].qty) || 0) - qty), 3);
                if (remain <= 0) srcPlates.splice(idx, 1);
                else srcPlates[idx].qty = remain;
                replaceLocationPlatesInRaw(payload.fromLoc, srcPlates);
                touchedLocs.add(payload.fromLoc);
            }
            const dstPlates = getPlatesOf(payload.toLoc);
            const movedRow = { location: payload.toLoc, code: payload.code, name: payload.name, project: payload.project, batch: payload.batch, qty };
            const updatedDst = insertPlateRowAtStt(dstPlates, movedRow, payload.posMode || 'top', payload.targetStt);
            replaceLocationPlatesInRaw(payload.toLoc, updatedDst);
            touchedLocs.add(payload.toLoc);
        }

        clearSheetSliceHighlight();
        rebuildBays();
        const focusLoc = payload.op === 'move' ? payload.toLoc : (payload.toLoc || payload.fromLoc);
        if (bayRecords.has(focusLoc)) {
            selectBay(focusLoc);
            const rec = bayRecords.get(focusLoc);
            flyTo(rec.x + 14, 12.5, rec.z + 15, rec.x + 3.5, Math.max(0.8, rec.stackHeight * 0.5), rec.z);
        } else if (otherZonesMap.has(normalizeLocKey(focusLoc))) {
            inspectExternalZone(normalizeLocKey(focusLoc), null);
        } else if (bayRecords.has(payload.fromLoc)) {
            selectBay(payload.fromLoc);
        }

        await persistCurrentDataToCache();
        try {
            const syncLocs = Array.from(touchedLocs).map(loc => ({ loc, items: getLocationAllRowsForSheet(loc) }));
            const res = await SteelAPI.postAction('saveActualInvAction', { payload: { op: 'syncBay', syncLocs } });
            showAppToast(res.mode === 'LIVE' ? 'Đã đồng bộ đúng vị trí STT tấm lên Google Sheet!' : 'Đã cập nhật đúng STT tấm trên Kho 3D (lưu cục bộ)!', 'success');
        } catch (err) {
            showAppToast('Đã cập nhật trên 3D nhưng lỗi gửi Sheet: ' + err.message, 'warning');
        }
    }

    async function submitBayAllocation() {
        const mode = document.getElementById('bayAllocMode').value;
        const fromLoc = document.getElementById('bayAllocFromLoc').value;
        const toLoc = document.getElementById('bayAllocTargetLoc').value;
        const code = document.getElementById('bayAllocCode').value.trim();
        const name = document.getElementById('bayAllocName').value.trim();
        const batch = document.getElementById('bayAllocBatch').value.trim();
        const project = document.getElementById('bayAllocProject').value.trim();
        const qty = parseFloat(document.getElementById('bayAllocQty').value) || 0;
        const posMode = document.getElementById('bayAllocStackPos') ? document.getElementById('bayAllocStackPos').value : 'top';
        const targetStt = document.getElementById('bayAllocTargetStt') ? (parseInt(document.getElementById('bayAllocTargetStt').value, 10) || 1) : 1;

        if (!code) { showAppToast('Vui lòng chọn hoặc nhập Mã Vật Tư!', 'warning'); return; }
        if (qty <= 0 && mode !== 'update') { showAppToast('Số lượng phải lớn hơn 0!', 'warning'); return; }
        if (mode === 'move' && normalizeLocKey(fromLoc) === normalizeLocKey(toLoc)) {
            showAppToast('Vị trí đích phải khác vị trí hiện tại!', 'warning'); return;
        }

        bootstrap.Modal.getInstance(document.getElementById('bayAllocateModal')).hide();
        await applyActualInvChange({ op: mode, fromLoc, toLoc, code, name, batch, project, qty, layerIdx: editingLayerIdx, posMode, targetStt });
    }

    async function deleteItemFromBay(locId, itemIdx) {
        const items = getBayItemsByLabel(locId);
        const it = items[itemIdx];
        if (!it) return;
        const sheetLoc = resolveOriginalLocation(locId, it);
        if (!confirm(`Xóa tầng #${itemIdx + 1} — mã ${it.code} (${it.name}) khỏi vị trí ${sheetLoc}?`)) return;
        await applyActualInvChange({ op: 'delete', fromLoc: sheetLoc, code: it.code, name: it.name, batch: it.batch, project: it.project, qty: 0, layerIdx: itemIdx });
    }

    // ==================== X-RAY + FOCUS SEARCH (KHOVTP STYLE) ====================
    function clearHighlightPin() {
        if (highlightGroup && scene) {
            scene.remove(highlightGroup);
        }
        highlightGroup = null;
        locatorPin = null;
    }

    function spawnFocusPinOnBay(rec) {
        clearHighlightPin();
        if (!scene || !rec) return;
        highlightGroup = new THREE.Group();
        highlightGroup.position.set(rec.x, 0, rec.z);

        // Mũi tên 3D màu đỏ chỉ thẳng xuống chồng thép đang focus (KHÔNG vẽ lồng dây viền vàng/xanh)
        locatorPinBaseY = Math.max(0.55, (rec.stackHeight || 0.3) + 0.38);
        const arrowHeadGeo = new THREE.ConeGeometry(0.48, 0.80, 20);
        const arrowShaftGeo = new THREE.CylinderGeometry(0.19, 0.19, 0.72, 20);
        const arrowCapGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.06, 20);
        const arrowRedMat = new THREE.MeshStandardMaterial({
            color: 0xdc2626,
            emissive: 0x991b1b,
            emissiveIntensity: 0.36,
            roughness: 0.28,
            metalness: 0.22
        });
        const arrowCapMat = new THREE.MeshStandardMaterial({
            color: 0xfef2f2,
            emissive: 0xfca5a5,
            emissiveIntensity: 0.18,
            roughness: 0.35,
            metalness: 0.15
        });
        locatorPin = createRedDownArrowMesh(arrowHeadGeo, arrowShaftGeo, arrowCapGeo, arrowRedMat, arrowCapMat);
        locatorPin.position.y = locatorPinBaseY;
        highlightGroup.add(locatorPin);

        scene.add(highlightGroup);
    }

    function applyXrayStyle() {
        highlightedPlateMats = [];
        const isXrayActive = xrayMatchedBayIds.size > 0;

        bayRecords.forEach(rec => {
            const isMatched = xrayMatchedBayIds.has(rec.id);
            const isFilterHit = filterMatchedBayIds.has(rec.id);
            const matchedRanges = filterMatchedRangesByBay.get(rec.id);
            const isSingleSheetInspectingOnThisBay = Boolean(sheetSliceGroup && sheetSliceBayId === rec.id);
            const matchedTierSet = new Set();
            if (hasActive3dFilter && matchedRanges && !isSingleSheetInspectingOnThisBay) {
                matchedRanges.forEach(r => {
                    if (r.tier && r.tier.itemIdx !== undefined && rec.stackSpec && Array.isArray(rec.stackSpec.tiers)) {
                        const tIdx = rec.stackSpec.tiers.indexOf(r.tier);
                        if (tIdx !== -1) matchedTierSet.add(tIdx);
                    }
                });
            }

            const isSel = rec.id === selectedBayId;
            const hasPlates = rec.items && rec.items.length > 0 && (rec.totalQty || 0) > 0;

            if (rec.plateMeshes) {
                rec.plateMeshes.forEach(mesh => {
                    const isPlatePart = (mesh.userData.tierIdx !== undefined) || Boolean(mesh.userData.isRemainPlate);
                    const isTierFilterRed = hasActive3dFilter && !isSingleSheetInspectingOnThisBay && (
                        (mesh.userData.tierIdx !== undefined && matchedTierSet.has(mesh.userData.tierIdx)) ||
                        (mesh.userData.isRemainPlate && isFilterHit)
                    );
                    const isFocusBayRed = isXrayActive && isMatched && isPlatePart;

                    if (isTierFilterRed || isFocusBayRed) {
                        mesh.material = getOrBuildRedPlateMaterial(mesh);
                    } else if (mesh.userData.origMat) {
                        mesh.material = mesh.userData.origMat;
                    }
                });
            }

            // Bỏ toàn bộ khung dây viền vàng/xanh quanh chồng thép; chỉ hiện khung mảnh nhẹ khi chọn một ô đang TRỐNG chưa có thép
            if (!hasPlates && (isSel || isMatched || isFilterHit)) {
                rec.rimMesh.material.color.setHex(0xdc2626);
                rec.rimMesh.material.opacity = 0.5;
            } else {
                rec.rimMesh.material.opacity = 0;
            }
        });
    }

    function selectBay(bayId, clickedStt = null) {
        if (selectedBayId && selectedBayId !== bayId) {
            focusedCode = null;
        }
        selectedBayId = bayId;
        // Khi đã focus xong và bấm trực tiếp vào chồng thép / ô bãi -> tắt nháy vàng X-Ray & kim cương định vị, trả lại màu thép thật
        if (xrayMatchedBayIds.size > 0 || highlightGroup) {
            xrayMatchedBayIds.clear();
            clearHighlightPin();
        }
        const resBox = document.getElementById('hud3dSearchResults');
        if (resBox) resBox.style.display = 'none';

        if (clickedStt !== null && clickedStt !== undefined) {
            highlightSheetIn3D(bayId, clickedStt, clickedStt);
        } else {
            clearSheetSliceHighlight();
        }

        highlightActiveLocationChip(bayId);
        const rec = bayRecords.get(bayId);
        if (!rec) {
            applyXrayStyle();
            return;
        }
        renderInspector(rec);
        applyXrayStyle();
    }

    function focusBayEntry(bayId, matchCode = null, scrollStage = false) {
        if (scrollStage && containerEl) {
            containerEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
        autoRotate = false;
        const rotBtn = document.getElementById('btn3dAutoRotate');
        if (rotBtn) rotBtn.classList.remove('active');

        const resBox = document.getElementById('hud3dSearchResults');
        if (resBox) resBox.style.display = 'none';

        focusedCode = matchCode;
        highlightActiveLocationChip(bayId);

        const rec = bayRecords.get(bayId);
        if (rec) {
            selectedBayId = bayId;
            xrayMatchedBayIds = new Set([bayId]);
            applyXrayStyle();
            spawnFocusPinOnBay(rec);
            renderInspector(rec);
            flyTo(rec.x + 14, 12.5, rec.z + 15, rec.x + 3.5, Math.max(0.8, rec.stackHeight * 0.5), rec.z);
        } else if (otherZonesMap.has(normalizeLocKey(bayId))) {
            inspectExternalZone(normalizeLocKey(bayId), null);
        }
    }

    function buildCodeCategoryMap() {
        const map = new Map();
        if (typeof rawInvData !== 'undefined' && Array.isArray(rawInvData)) {
            rawInvData.forEach(r => {
                if (r.code && r.category) {
                    const c = String(r.code).trim().toUpperCase();
                    if (!map.has(c)) map.set(c, String(r.category).trim());
                }
            });
        }
        return map;
    }

    function getBayRowGroupLabel(bayId) {
        const id = String(bayId || '').toUpperCase();
        if (id === 'REMAIN') return 'Khu Remain';
        if (id.startsWith('A1-')) return 'Dãy A1 (Phải)';
        if (id.startsWith('A2-')) return 'Dãy A2 (Phải)';
        if (id.startsWith('B2-')) return 'Dãy B2 (Trái)';
        if (id.startsWith('B-')) return 'Dãy B (Trái)';
        return 'Bãi Phụ';
    }

    function getItemThickLabel(it) {
        if (!it || !it.name) return '';
        if (typeof extractThickness === 'function') {
            const ex = extractThickness(it.name);
            if (ex) return ex;
        }
        const mm = parsePlateThicknessMm(it.name);
        return mm > 0 ? `${mm}mm` : '';
    }

    function update3dThickDropdownLabel() {
        const btn = document.getElementById('btn3dThick');
        if (!btn) return;
        btn.innerHTML = selected3dThick.size === 0 ? '-- Tất cả --' : `Đã chọn (${selected3dThick.size})`;
    }

    function toggleThickFilter(cb) {
        if (!cb) return;
        if (cb.checked) selected3dThick.add(cb.value);
        else selected3dThick.delete(cb.value);
        update3dThickDropdownLabel();
        applyFilters('THICK', true);
    }

    function toggleAllThickFilter(source) {
        const isChecked = Boolean(source && source.checked);
        document.querySelectorAll('.chk-thick-3d').forEach(cb => {
            cb.checked = isChecked;
            if (isChecked) selected3dThick.add(cb.value);
            else selected3dThick.delete(cb.value);
        });
        update3dThickDropdownLabel();
        applyFilters('THICK', true);
    }

    function focusFilteredBay(bayId) {
        const rec = bayRecords.get(bayId);
        if (!rec) {
            if (otherZonesMap.has(normalizeLocKey(bayId))) {
                inspectExternalZone(normalizeLocKey(bayId), null);
            }
            return;
        }
        autoRotate = false;
        const rotBtn = document.getElementById('btn3dAutoRotate');
        if (rotBtn) rotBtn.classList.remove('active');

        xrayMatchedBayIds.clear();
        clearHighlightPin();
        clearSheetSliceHighlight(true);
        selectedBayId = bayId;
        highlightActiveLocationChip(bayId);
        document.querySelectorAll('#w3dFilterSummary .w3d-match-chip').forEach(btn => {
            btn.classList.toggle('is-active', btn.getAttribute('data-bay') === bayId);
        });
        renderSearchSlicesIn3D();
        renderInspector(rec);
        applyXrayStyle();

        const ranges = filterMatchedRangesByBay.get(bayId) || [];
        let targetY = Math.max(0.8, rec.stackHeight * 0.5);
        if (ranges.length > 0 && ranges[0].tier && ranges[0].tier.renderYStart !== undefined) {
            const minY = Math.min(...ranges.map(r => r.tier.renderYStart || 0));
            const maxY = Math.max(...ranges.map(r => r.tier.renderYEnd || rec.stackHeight));
            targetY = Math.max(0.5, (minY + maxY) / 2);
        }
        flyTo(rec.x + 14, 12.5, rec.z + 15, rec.x + 3.5, targetY, rec.z);
    }

    function applyFilters(source = 'OTHER', shouldAutoFly = true) {
        if (window._updatingSelect2) return;
        const searchEl = document.getElementById('search3D');
        const catEl = document.getElementById('filter3dCategory');
        const batchEl = document.getElementById('filter3dBatch');
        const projEl = document.getElementById('filter3dProject');
        const clearBtn = document.getElementById('hud3dSearchClear');
        const summaryEl = document.getElementById('w3dFilterSummary');

        searchQuery = searchEl ? searchEl.value : (searchQuery || '');
        const normQ = stripAccents(searchQuery).trim();
        const catVal = catEl ? (catEl.value || 'ALL') : 'ALL';
        const batchVal = batchEl ? (batchEl.value || 'ALL') : 'ALL';
        const projVal = projEl ? (projEl.value || 'ALL') : 'ALL';

        const codeCatMap = buildCodeCategoryMap();
        const allYardEntries = [];
        bayRecords.forEach(rec => {
            const rowGroup = getBayRowGroupLabel(rec.id);
            (rec.items || []).forEach(it => {
                const q = parseFloat(it.qty) || 0;
                if (q <= 0) return;
                const codeUp = String(it.code || '').trim().toUpperCase();
                const zmmCat = String(it.category || codeCatMap.get(codeUp) || '10000-Thép tấm').trim();
                const thick = getItemThickLabel(it);
                const batch = String(it.batch || '').trim();
                const project = String(it.project || '').trim();
                allYardEntries.push({ bayId: rec.id, label: rec.label, rowGroup, zmmCat, thick, batch, project, it });
            });
        });
        otherZonesMap.forEach((items, zoneKey) => {
            (items || []).forEach(it => {
                const q = parseFloat(it.qty) || 0;
                if (q <= 0) return;
                const codeUp = String(it.code || '').trim().toUpperCase();
                const zmmCat = String(it.category || codeCatMap.get(codeUp) || '10000-Thép tấm').trim();
                const thick = getItemThickLabel(it);
                const batch = String(it.batch || '').trim();
                const project = String(it.project || '').trim();
                allYardEntries.push({ bayId: zoneKey, label: zoneKey, rowGroup: 'Bãi Phụ', zmmCat, thick, batch, project, it });
            });
        });

        const matchTextFn = (label, it) => {
            if (!normQ) return true;
            const hay = stripAccents(`${label} ${it.code || ''} ${it.name || ''} ${it.batch || ''} ${it.project || ''}`);
            return hay.includes(normQ);
        };
        const matchCatFn = (rowGroup, zmmCat, cVal) => cVal === 'ALL' || zmmCat === cVal || rowGroup === cVal;
        const matchThickFn = (thick) => selected3dThick.size === 0 || (thick && selected3dThick.has(thick));
        const matchBatchFn = (batch, bVal) => bVal === 'ALL' || batch === bVal;
        const matchProjFn = (proj, pVal) => pVal === 'ALL' || proj === pVal;

        const catOpts = new Set();
        const batchOpts = new Set();
        const projOpts = new Set();
        const thickOpts = new Set();
        if (catVal !== 'ALL') catOpts.add(catVal);
        if (batchVal !== 'ALL') batchOpts.add(batchVal);
        if (projVal !== 'ALL') projOpts.add(projVal);
        selected3dThick.forEach(t => thickOpts.add(t));

        allYardEntries.forEach(e => {
            if (!matchTextFn(e.label, e.it)) return;
            if (matchBatchFn(e.batch, batchVal) && matchProjFn(e.project, projVal) && matchThickFn(e.thick)) {
                if (e.zmmCat) catOpts.add(e.zmmCat);
                if (e.rowGroup) catOpts.add(e.rowGroup);
            }
            if (matchCatFn(e.rowGroup, e.zmmCat, catVal) && matchProjFn(e.project, projVal) && matchThickFn(e.thick)) {
                if (e.batch) batchOpts.add(e.batch);
            }
            if (matchCatFn(e.rowGroup, e.zmmCat, catVal) && matchBatchFn(e.batch, batchVal) && matchThickFn(e.thick)) {
                if (e.project) projOpts.add(e.project);
            }
            if (matchCatFn(e.rowGroup, e.zmmCat, catVal) && matchBatchFn(e.batch, batchVal) && matchProjFn(e.project, projVal)) {
                if (e.thick) thickOpts.add(e.thick);
            }
        });

        if (typeof updateSelect2Options === 'function') {
            if (catEl) updateSelect2Options('filter3dCategory', catOpts, catVal);
            if (batchEl) updateSelect2Options('filter3dBatch', batchOpts, batchVal);
            if (projEl) updateSelect2Options('filter3dProject', projOpts, projVal);
        }

        const effCat = catEl ? (catEl.value || 'ALL') : 'ALL';
        const effBatch = batchEl ? (batchEl.value || 'ALL') : 'ALL';
        const effProj = projEl ? (projEl.value || 'ALL') : 'ALL';

        if (source !== 'THICK') {
            const menuEl = document.getElementById('menu3dThick');
            if (menuEl) {
                const thickArr = Array.from(thickOpts).sort((a, b) => parseFloat(a) - parseFloat(b));
                let thickHtml = `<li><div class="form-check custom-check px-3 py-2 border-bottom bg-light"><input class="form-check-input border-secondary shadow-sm" type="checkbox" id="chk-thick-3d-all" onchange="Warehouse3D.toggleAllThickFilter(this)"><label class="form-check-label w-100 fw-bold text-danger" style="cursor:pointer;" for="chk-thick-3d-all"><i class="fa-solid fa-check-double me-1"></i>Chọn / Bỏ chọn Tất cả</label></div></li>`;
                thickArr.forEach(t => {
                    const safeId = t.replace(/[^a-zA-Z0-9_-]/g, '_');
                    const isChecked = selected3dThick.has(t) ? 'checked' : '';
                    thickHtml += `<li><div class="form-check custom-check px-4 py-2 border-bottom"><input class="form-check-input shadow-sm chk-thick-3d border-warning" type="checkbox" value="${escapeHtml(t)}" id="chk-thick-3d-${safeId}" onchange="Warehouse3D.toggleThickFilter(this)" ${isChecked}><label class="form-check-label w-100 text-dark fw-bold" style="cursor:pointer;" for="chk-thick-3d-${safeId}">${escapeHtml(t)}</label></div></li>`;
                });
                menuEl.innerHTML = thickHtml;
                update3dThickDropdownLabel();
            }
        }

        hasActive3dFilter = Boolean(normQ) || effCat !== 'ALL' || selected3dThick.size > 0 || effBatch !== 'ALL' || effProj !== 'ALL';
        if (clearBtn) clearBtn.style.display = hasActive3dFilter ? 'flex' : 'none';

        // Khi tìm kiếm/lọc -> KHÔNG nháy vàng nguyên cả chồng thép, mà chỉ làm sáng đúng tấm/tầng thép khớp điều kiện như khi click vào!
        xrayMatchedBayIds.clear();
        clearHighlightPin();
        if (source !== 'REBUILD') {
            clearSheetSliceHighlight(true);
        }

        filterMatchedBayIds.clear();
        filterMatchedRangesByBay.clear();

        if (!hasActive3dFilter) {
            focusedCode = null;
            clearSearchSliceHighlights();
            if (summaryEl) summaryEl.style.display = 'none';
            if (selectedBayId && bayRecords.has(selectedBayId) && source !== 'REBUILD') {
                renderInspector(bayRecords.get(selectedBayId));
            }
            applyXrayStyle();
            return;
        }

        let totalMatchedPlates = 0;
        const bayChipSummaries = [];

        bayRecords.forEach(rec => {
            const rowGroup = getBayRowGroupLabel(rec.id);
            const matchedRanges = [];
            let bayMatchedPlates = 0;

            if (rec.stackSpec && Array.isArray(rec.stackSpec.tiers) && rec.stackSpec.tiers.length > 0) {
                rec.stackSpec.tiers.forEach(tier => {
                    const it = tier.item || {};
                    const codeUp = String(it.code || '').trim().toUpperCase();
                    const zmmCat = String(it.category || codeCatMap.get(codeUp) || '10000-Thép tấm').trim();
                    const thick = getItemThickLabel(it);
                    const batch = String(it.batch || '').trim();
                    const proj = String(it.project || '').trim();

                    if (
                        matchTextFn(rec.label, it) &&
                        matchCatFn(rowGroup, zmmCat, effCat) &&
                        matchThickFn(thick) &&
                        matchBatchFn(batch, effBatch) &&
                        matchProjFn(proj, effProj)
                    ) {
                        matchedRanges.push({ sttStart: tier.sttStart, sttEnd: tier.sttEnd, plates: tier.plates, tier });
                        bayMatchedPlates += (tier.plates || 0);
                    }
                });
            }

            if (matchedRanges.length > 0) {
                filterMatchedBayIds.add(rec.id);
                filterMatchedRangesByBay.set(rec.id, matchedRanges);
                totalMatchedPlates += bayMatchedPlates;
                const rngTxt = matchedRanges.slice(0, 3).map(r => r.sttStart === r.sttEnd ? `#${r.sttStart}` : `#${r.sttStart}–${r.sttEnd}`).join(', ') + (matchedRanges.length > 3 ? '…' : '');
                bayChipSummaries.push({ bayId: rec.id, label: rec.label, rngTxt, plates: bayMatchedPlates, isEmpty: false });
            } else if (
                normQ &&
                stripAccents(rec.label).includes(normQ) &&
                matchCatFn(rowGroup, '', effCat) &&
                selected3dThick.size === 0 &&
                effBatch === 'ALL' &&
                effProj === 'ALL'
            ) {
                filterMatchedBayIds.add(rec.id);
                bayChipSummaries.push({ bayId: rec.id, label: rec.label, rngTxt: 'Ô trống', plates: 0, isEmpty: true });
            }
        });

        renderSearchSlicesIn3D();
        applyXrayStyle();

        if (summaryEl) {
            if (bayChipSummaries.length === 0) {
                summaryEl.innerHTML = `<div class="d-flex justify-content-between align-items-center flex-wrap gap-2">
                    <span class="text-danger fw-bold small"><i class="fa-solid fa-circle-exclamation me-1"></i>Không tìm thấy tấm thép nào trên bãi 3D khớp bộ lọc hiện tại.</span>
                    <button type="button" class="os-btn os-btn-ghost os-btn-xs" onclick="Warehouse3D.clearSearch()"><i class="fa-solid fa-rotate-left me-1"></i>Xóa lọc</button>
                </div>`;
            } else {
                const chipsHtml = bayChipSummaries.map(c => `
                    <button type="button" class="w3d-match-chip ${selectedBayId === c.bayId ? 'is-active' : ''}" data-bay="${escapeHtml(c.bayId)}" onclick="Warehouse3D.focusFilteredBay('${escapeJsStr(c.bayId)}')">
                        <strong>${escapeHtml(c.label)}</strong>
                        <span class="w3d-match-stt">${escapeHtml(c.rngTxt)}</span>
                        ${!c.isEmpty ? `<span class="w3d-match-qty">${fmt(c.plates)} tờ</span>` : ''}
                    </button>
                `).join('');
                summaryEl.innerHTML = `<div class="d-flex align-items-center justify-content-between flex-wrap gap-2">
                    <div class="d-flex align-items-center flex-wrap gap-1">
                        <span class="w3d-match-headline"><i class="fa-solid fa-wand-magic-sparkles text-amber me-1"></i>Đang sáng <strong>${fmt(totalMatchedPlates)} tờ</strong> tại <strong>${bayChipSummaries.length} vị trí</strong>:</span>
                        ${chipsHtml}
                    </div>
                    <button type="button" class="os-btn os-btn-ghost os-btn-xs" onclick="Warehouse3D.clearSearch()"><i class="fa-solid fa-rotate-left me-1"></i>Xóa lọc</button>
                </div>`;
            }
            summaryEl.style.display = 'block';
        }

        if (shouldAutoFly) {
            if (bayChipSummaries.length === 1) {
                focusFilteredBay(bayChipSummaries[0].bayId);
            } else if (selectedBayId && bayRecords.has(selectedBayId)) {
                renderInspector(bayRecords.get(selectedBayId));
            }
        }
    }

    function setSearch(q) {
        searchQuery = q || '';
        const input = document.getElementById('search3D');
        if (input && input.value !== searchQuery) input.value = searchQuery;
        applyFilters('SEARCH', true);
    }

    function clearSearch() {
        searchQuery = '';
        const input = document.getElementById('search3D');
        if (input) input.value = '';

        selected3dThick.clear();
        update3dThickDropdownLabel();
        document.querySelectorAll('.chk-thick-3d, #chk-thick-3d-all').forEach(cb => { cb.checked = false; });

        window._updatingSelect2 = true;
        try {
            ['filter3dCategory', 'filter3dBatch', 'filter3dProject'].forEach(id => {
                const el = document.getElementById(id);
                if (el) {
                    el.value = 'ALL';
                    if (window.jQuery && $.fn.select2 && $(el).hasClass('select2-hidden-accessible')) {
                        $(el).trigger('change.select2');
                    }
                }
            });
        } finally {
            window._updatingSelect2 = false;
        }

        selectedBayId = null;
        focusedCode = null;
        xrayMatchedBayIds.clear();
        clearHighlightPin();
        clearSheetSliceHighlight(true);
        clearSearchSliceHighlights();
        highlightActiveLocationChip('');
        closeInspector();
        applyFilters('CLEAR', false);
        setCamera('iso');
    }

    function flyTo(cx, cy, cz, tx, ty, tz) {
        camLerp = { toPos: new THREE.Vector3(cx, cy, cz), toTarget: new THREE.Vector3(tx, ty, tz), t: 0 };
    }

    function setCamera(preset, btnEl) {
        if (!camera || !controls) return;
        if (btnEl) {
            document.querySelectorAll('#hud3dPresets .hud3d-btn').forEach(b => b.classList.remove('active'));
            btnEl.classList.add('active');
        }
        if (preset === 'iso') flyTo(0, 35, 112, 0, 1.8, 16);
        else if (preset === 'top') flyTo(0, 215, 0.01, 0, 0, -4);
        else if (preset === 'left') flyTo(-42, 34, 58, (COL_X[0] + COL_X[1]) / 2, 1, 0);
        else if (preset === 'right') flyTo(42, 34, 58, (COL_X[2] + COL_X[3]) / 2, 1, 0);
        else if (preset === 'warehouse') {
            flyTo(WH_CENTER_X + 18, 12.5, WH_CENTER_Z + 20, WH_CENTER_X, 2.4, WH_CENTER_Z);
        }
        else if (preset === 'remain') {
            const rx = (COL_X[0] + COL_X[1]) / 2;
            const rz = rowToZ(0);
            flyTo(rx + 14, 15, rz + 18, rx, 0.8, rz);
            selectBay('REMAIN');
        }
    }

    function toggleAutoRotate(btnEl) {
        autoRotate = !autoRotate;
        if (btnEl) btnEl.classList.toggle('active', autoRotate);
    }

    function toggleHeatmap(btnEl) {
        colorMode = (colorMode === 'heat') ? 'zone' : 'heat';
        if (btnEl) btnEl.classList.toggle('active', colorMode === 'heat');
        const legend = document.getElementById('hud3dHeatLegend');
        if (legend) legend.style.display = (colorMode === 'heat') ? 'flex' : 'none';
        rebuildBays();
    }

    function toggleFullscreen() {
        if (!containerEl) return;
        if (!document.fullscreenElement) {
            if (containerEl.requestFullscreen) containerEl.requestFullscreen();
        } else {
            if (document.exitFullscreen) document.exitFullscreen();
        }
        setTimeout(() => resize(), 200);
    }

    function setColorMode(mode) { colorMode = mode || 'zone'; rebuildBays(); }

    // ==================== SẮP XẾP STT NHANH (XẾP XEN KẼ TỪNG TỜ) ====================
    let seqBayId = null;
    let seqTypes = [];
    let seqRuns = []; // [{ t: typeIdx, n: số tờ }] thứ tự từ DƯỚI (STT 1) lên TRÊN

    function ensureSeqModal() {
        if (document.getElementById('seqEditorModal')) return;
        const wrap = document.createElement('div');
        wrap.innerHTML = `
        <div class="modal fade" id="seqEditorModal" tabindex="-1" aria-hidden="true">
          <div class="modal-dialog modal-dialog-centered modal-xl">
            <div class="modal-content border-0 shadow-lg seq-modal">
              <div class="modal-header py-2 px-3" style="background:linear-gradient(135deg,#1e293b,#0f172a); border-bottom:1px solid rgba(250,204,21,0.35);">
                <h6 class="modal-title fw-bold text-warning m-0" id="seqEditorTitle"><i class="fa-solid fa-wand-magic-sparkles me-2"></i>Sắp xếp STT nhanh</h6>
                <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal"></button>
              </div>
              <div class="modal-body p-3" id="seqEditorBody"></div>
              <div class="modal-footer py-2 px-3 justify-content-between" style="background:#0f172a; border-top:1px solid rgba(148,163,184,0.2);">
                <div class="small text-secondary" id="seqEditorStatus"></div>
                <div class="d-flex gap-2">
                  <button type="button" class="btn btn-sm btn-outline-secondary fw-bold" data-bs-dismiss="modal">Hủy</button>
                  <button type="button" class="btn btn-sm btn-success fw-bold px-3" onclick="Warehouse3D.seqSave()"><i class="fa-solid fa-check me-1"></i>Lưu thứ tự STT</button>
                </div>
              </div>
            </div>
          </div>
        </div>`;
        document.body.appendChild(wrap.firstElementChild);
    }

    function seqTypeKey(it) {
        return [it.code, it.batch, it.name, it.project].map(v => String(v || '').trim().toUpperCase()).join('|');
    }

    function seqUnitsOf(it) {
        const q = parseFloat(it.qty) || 0;
        return Number.isInteger(q) ? q : 1; // Dòng lẻ (kg/lỡ cỡ) coi là 1 khối không tách
    }

    function seqMerge() {
        const out = [];
        seqRuns.forEach(r => {
            if (r.n <= 0) return;
            const last = out[out.length - 1];
            if (last && last.t === r.t) last.n += r.n;
            else out.push({ t: r.t, n: r.n });
        });
        seqRuns = out;
    }

    function seqUsed(t) {
        return seqRuns.reduce((s, r) => s + (r.t === t ? r.n : 0), 0);
    }

    function openSeqEditor(bayId) {
        const rec = bayRecords.get(bayId);
        if (!rec) return;
        ensureSeqModal();
        seqBayId = bayId;
        seqTypes = [];
        seqRuns = [];
        const keyIdx = new Map();
        (rec.items || []).forEach(it => {
            const q = parseFloat(it.qty) || 0;
            if (q <= 0) return;
            const k = seqTypeKey(it);
            const units = seqUnitsOf(it);
            if (!keyIdx.has(k)) {
                keyIdx.set(k, seqTypes.length);
                seqTypes.push({
                    letter: String.fromCharCode(65 + (seqTypes.length % 26)),
                    tpl: { code: it.code, name: it.name, batch: it.batch, project: it.project },
                    thick: parsePlateThicknessMm(it.name),
                    total: 0,
                    isFreeAdd: false,
                    isBlock: !Number.isInteger(q),
                    blockQty: Number.isInteger(q) ? 0 : q,
                    color: W3D_TIER_COLORS[seqTypes.length % W3D_TIER_COLORS.length]
                });
            }
            const t = keyIdx.get(k);
            seqTypes[t].total += units;
            if (seqTypes[t].isBlock && !Number.isInteger(q)) seqTypes[t].blockQty = q;
            seqRuns.push({ t, n: units });
        });
        seqMerge();
        document.getElementById('seqEditorTitle').innerHTML = `<i class="fa-solid fa-wand-magic-sparkles me-2"></i>Nhập &amp; Sắp xếp STT nhanh — Ô ${escapeHtml(rec.label)}`;
        renderSeqEditor();
        bootstrap.Modal.getOrCreateInstance(document.getElementById('seqEditorModal')).show();
    }

    function seqPickMaster(idxStr) {
        const idx = parseInt(idxStr, 10);
        if (isNaN(idx) || !masterItemsData || !masterItemsData[idx]) return;
        const m = masterItemsData[idx];
        const k = seqTypeKey(m);
        const existingIdx = seqTypes.findIndex(t => seqTypeKey(t.tpl) === k);
        if (existingIdx !== -1) {
            // Nếu loại này đã có sẵn trong danh sách -> mở chế độ thêm tự do để có thể xếp thêm tờ mới
            seqTypes[existingIdx].isFreeAdd = true;
        } else {
            seqTypes.push({
                letter: String.fromCharCode(65 + (seqTypes.length % 26)),
                tpl: { code: m.code || '', name: m.name || '', batch: m.batch || '', project: m.project || '' },
                thick: parsePlateThicknessMm(m.name),
                total: 0,
                isFreeAdd: true,
                isBlock: false,
                blockQty: 0,
                color: W3D_TIER_COLORS[seqTypes.length % W3D_TIER_COLORS.length]
            });
        }
        renderSeqEditor();
    }

    function renderSeqEditor() {
        const body = document.getElementById('seqEditorBody');
        if (!body) return;
        const fixedTotal = seqTypes.reduce((s, t) => s + (t.isFreeAdd ? 0 : t.total), 0);
        const fixedMissing = seqTypes.reduce((s, t, i) => s + (t.isFreeAdd ? 0 : Math.max(0, t.total - seqUsed(i))), 0);
        const placed = seqRuns.reduce((s, r) => s + r.n, 0);

        const palette = seqTypes.length === 0
            ? `<div class="text-center text-secondary py-3 small border border-secondary border-opacity-25 rounded-3">Ô đang trống. Chọn 1 hoặc nhiều loại thép tấm ở ô <b>Thêm loại thép (ZMM07)</b> bên trên để tạo các mã <b>A, B, C...</b> rồi bấm <b>+1 / +5 / +10</b> hoặc gõ nhanh <b>A1 B1 A5</b>!</div>`
            : seqTypes.map((t, i) => {
                const used = seqUsed(i);
                const rem = t.isFreeAdd ? Infinity : (t.total - used);
                const dis = !t.isFreeAdd && rem <= 0 ? 'disabled' : '';
                const badgeHtml = t.isFreeAdd
                    ? `<span class="badge bg-info text-dark">Đã xếp ${used} tờ</span>`
                    : `<span class="badge ${rem > 0 ? 'bg-warning text-dark' : 'bg-success'}">${rem > 0 ? `Còn ${rem}` : 'Đủ'}/${t.total}</span>`;
                const btn3 = t.isFreeAdd
                    ? `<button type="button" class="btn btn-sm btn-outline-warning flex-fill" onclick="Warehouse3D.seqAdd(${i},10)">+10</button>`
                    : `<button type="button" class="btn btn-sm btn-outline-warning flex-fill" ${dis} onclick="Warehouse3D.seqAdd(${i},-1)">+ Hết</button>`;
                return `<div class="seq-type ${!t.isFreeAdd && rem <= 0 ? 'is-done' : ''}" style="--seg:${t.color}">
                    <div class="d-flex align-items-center gap-2">
                        <span class="seq-letter">${t.letter}</span>
                        <div class="flex-grow-1 min-w-0">
                            <div class="fw-bold text-white text-truncate d-flex align-items-center gap-1" style="font-size:0.8rem;">
                                <span>${t.thick}mm · ${escapeHtml(t.tpl.code)}</span>
                                ${t.tpl.project ? `<span class="w3d-proj-tag text-truncate" style="max-width:145px;" title="${escapeHtml(t.tpl.project)}">${escapeHtml(t.tpl.project)}</span>` : ''}
                            </div>
                            <div class="text-secondary text-truncate" style="font-size:0.7rem;" title="${escapeHtml(t.tpl.name)}${t.tpl.project ? ` [${escapeHtml(t.tpl.project)}]` : ''} (${escapeHtml(t.tpl.batch || '-')})">${escapeHtml(t.tpl.name)} · (${escapeHtml(t.tpl.batch || '-')})</div>
                        </div>
                        ${badgeHtml}
                    </div>
                    <div class="d-flex gap-1 mt-2">
                        <button type="button" class="btn btn-sm btn-outline-light flex-fill" ${dis} onclick="Warehouse3D.seqAdd(${i},1)">+1</button>
                        <button type="button" class="btn btn-sm btn-outline-light flex-fill" ${dis} onclick="Warehouse3D.seqAdd(${i},5)">+5</button>
                        ${btn3}
                    </div>
                </div>`;
            }).join('');

        // Danh sách chồng hiển thị từ ĐỈNH xuống ĐÁY như nhìn ngang chồng thật
        let stt = 0;
        const runsWithStt = seqRuns.map((r, idx) => {
            const a = stt + 1; stt += r.n;
            return { r, idx, a, b: stt };
        });
        const stackHtml = runsWithStt.length === 0
            ? `<div class="text-center text-secondary py-4 small">Chưa xếp tờ nào. Chọn loại thép ở bên trái rồi bấm <b>+1 / +5 / +10</b> để xếp từ ĐÁY lên, hoặc gõ nhanh <b>A1 B1 A5</b> bên dưới.</div>`
            : [...runsWithStt].reverse().map(({ r, idx, a, b }) => {
                const t = seqTypes[r.t];
                const rng = a === b ? `STT #${a}` : `STT #${a} → #${b}`;
                const tag = a === 1 ? '<span class="badge bg-warning text-dark ms-1">ĐÁY</span>' : (b === placed ? '<span class="badge bg-success ms-1">ĐỈNH</span>' : '');
                const plusDis = (!t.isFreeAdd && seqUsed(r.t) >= t.total) ? 'disabled' : '';
                return `<div class="seq-run" style="--seg:${t.color}">
                    <span class="seq-letter sm">${t.letter}</span>
                    <div class="flex-grow-1 min-w-0">
                        <div class="text-white fw-bold d-flex align-items-center flex-wrap gap-1" style="font-size:0.78rem;">
                            <span>${rng}${tag}</span>
                            ${t.tpl.project ? `<span class="w3d-proj-tag text-truncate" style="max-width:165px;" title="${escapeHtml(t.tpl.project)}">${escapeHtml(t.tpl.project)}</span>` : ''}
                        </div>
                        <div class="text-secondary text-truncate" style="font-size:0.7rem;" title="${escapeHtml(t.tpl.name)} (${escapeHtml(t.tpl.batch || '-')})">${t.thick}mm · ${escapeHtml(t.tpl.code)} · ${escapeHtml(t.tpl.name)} (${escapeHtml(t.tpl.batch || '-')})</div>
                    </div>
                    <div class="d-flex align-items-center gap-1">
                        <button type="button" class="btn btn-sm btn-dark py-0 px-2" onclick="Warehouse3D.seqRunAdjust(${idx},-1)">−</button>
                        <span class="fw-bold text-warning" style="min-width:30px; text-align:center;">${r.n}</span>
                        <button type="button" class="btn btn-sm btn-dark py-0 px-2" ${plusDis} onclick="Warehouse3D.seqRunAdjust(${idx},1)">+</button>
                        <button type="button" class="btn btn-sm btn-outline-light py-0 px-1" title="Đưa lên" ${idx >= seqRuns.length - 1 ? 'disabled' : ''} onclick="Warehouse3D.seqRunMove(${idx},1)"><i class="fa-solid fa-arrow-up"></i></button>
                        <button type="button" class="btn btn-sm btn-outline-light py-0 px-1" title="Hạ xuống" ${idx <= 0 ? 'disabled' : ''} onclick="Warehouse3D.seqRunMove(${idx},-1)"><i class="fa-solid fa-arrow-down"></i></button>
                        <button type="button" class="btn btn-sm btn-outline-danger py-0 px-1" onclick="Warehouse3D.seqRunRemove(${idx})"><i class="fa-solid fa-xmark"></i></button>
                    </div>
                </div>`;
            }).join('');

        const bar = seqRuns.map(r => `<div style="flex:${r.n}; background:${seqTypes[r.t].color};" title="${seqTypes[r.t].letter} × ${r.n}"></div>`).join('');
        const letters = seqTypes.map(t => `${t.letter}=${t.thick}mm`).join(', ');

        // Tạo options chọn nhanh thép tấm từ danh mục ZMM07 (kèm Dự án ngay cạnh tên thép)
        const masterList = (typeof masterItemsData !== 'undefined' && Array.isArray(masterItemsData)) ? masterItemsData : [];
        const seenPlateMasters = new Set();
        let masterOpts = '<option value="">+ Chọn thêm loại thép tấm từ danh mục (ZMM07)...</option>';
        masterList.forEach((m, i) => {
            if (!isStructuralSteelItem(m)) {
                const k = seqTypeKey(m);
                if (seenPlateMasters.has(k)) return;
                seenPlateMasters.add(k);
                masterOpts += buildMasterOptionTag(m, i);
            }
        });

        body.innerHTML = `<div class="row g-3">
            <div class="col-lg-5">
                <div class="seq-panel-title"><i class="fa-solid fa-plus-circle text-success me-1"></i>Thêm loại thép vào ô (chọn nhiều loại)</div>
                <div class="mb-2">
                    <select id="seqMasterPicker" class="form-select form-select-sm bg-dark text-light border-secondary" onchange="Warehouse3D.seqPickMaster(this.value)">${masterOpts}</select>
                </div>
                <div class="seq-panel-title"><i class="fa-solid fa-boxes-stacked me-1"></i>Các loại thép đang dùng (bấm để xếp lên trên)</div>
                <div class="seq-palette">${palette}</div>
                <div class="seq-panel-title mt-3"><i class="fa-solid fa-keyboard me-1"></i>Gõ nhanh thứ tự (từ ĐÁY lên)</div>
                <div class="input-group input-group-sm">
                    <input type="text" id="seqQuickText" class="form-control bg-dark text-warning border-secondary fw-bold" placeholder="VD: A1 B1 A1  hoặc  12mm 30mm 12mm*5" onkeydown="if(event.key==='Enter'){Warehouse3D.seqApplyText();}">
                    <button type="button" class="btn btn-warning fw-bold" onclick="Warehouse3D.seqApplyText()">Áp dụng</button>
                </div>
                <div class="text-secondary mt-1" style="font-size:0.7rem;">${letters ? `Ký hiệu: ${escapeHtml(letters)}. ` : ''}Số sau chữ = số tờ (A3 = 3 tờ A). Không ghi số = 1 tờ.</div>
            </div>
            <div class="col-lg-7">
                <div class="d-flex justify-content-between align-items-center mb-2">
                    <div class="seq-panel-title m-0"><i class="fa-solid fa-layer-group me-1"></i>Chồng thép (ĐỈNH ở trên — ĐÁY STT #1 ở dưới)</div>
                    <div class="d-flex gap-1">
                        ${fixedMissing > 0 ? `<button type="button" class="btn btn-sm btn-outline-info py-0" onclick="Warehouse3D.seqFillRest()">Xếp còn lại lên đỉnh</button>` : ''}
                        <button type="button" class="btn btn-sm btn-outline-danger py-0" onclick="Warehouse3D.seqClear()">Xóa hết</button>
                    </div>
                </div>
                <div class="seq-bar">${bar}</div>
                <div class="seq-stack">${stackHtml}</div>
            </div>
        </div>`;

        if (window.jQuery && $.fn.select2) {
            const $sel = $('#seqMasterPicker');
            $sel.select2({
                dropdownParent: $('#seqEditorModal'),
                width: '100%',
                templateResult: formatMasterSelectOption,
                templateSelection: formatMasterSelectOption
            });
        }

        const status = document.getElementById('seqEditorStatus');
        if (status) {
            if (fixedMissing > 0) {
                status.innerHTML = `<span class="text-warning fw-bold"><i class="fa-solid fa-triangle-exclamation me-1"></i>Đã xếp ${placed} tờ — còn ${fixedMissing} tờ tồn cũ chưa xếp</span>`;
            } else {
                status.innerHTML = `<span class="text-success fw-bold"><i class="fa-solid fa-circle-check me-1"></i>Tổng đang xếp: ${placed} tờ (${seqRuns.length} tầng)</span>`;
            }
        }
    }

    function seqAdd(t, n) {
        const tp = seqTypes[t];
        if (!tp) return;
        const add = tp.isFreeAdd
            ? (n < 0 ? 10 : n)
            : (n < 0 ? (tp.total - seqUsed(t)) : Math.min(n, tp.total - seqUsed(t)));
        if (add <= 0) return;
        seqRuns.push({ t, n: add });
        seqMerge();
        renderSeqEditor();
    }

    function seqRunAdjust(idx, d) {
        const r = seqRuns[idx];
        if (!r) return;
        const tp = seqTypes[r.t];
        if (d > 0 && !tp.isFreeAdd && seqUsed(r.t) >= tp.total) return;
        r.n += d;
        seqMerge();
        renderSeqEditor();
    }

    function seqRunRemove(idx) {
        seqRuns.splice(idx, 1);
        seqMerge();
        renderSeqEditor();
    }

    function seqRunMove(idx, dir) {
        const j = idx + dir;
        if (j < 0 || j >= seqRuns.length) return;
        const tmp = seqRuns[idx]; seqRuns[idx] = seqRuns[j]; seqRuns[j] = tmp;
        seqMerge();
        renderSeqEditor();
    }

    function seqClear() { seqRuns = []; renderSeqEditor(); }

    function seqFillRest() {
        seqTypes.forEach((t, i) => {
            if (t.isFreeAdd) return;
            const rem = t.total - seqUsed(i);
            if (rem > 0) seqRuns.push({ t: i, n: rem });
        });
        seqMerge();
        renderSeqEditor();
    }

    function seqApplyText() {
        const inp = document.getElementById('seqQuickText');
        const txt = String(inp ? inp.value : '').trim();
        if (!txt) return;
        const newRuns = [];
        const used = seqTypes.map(() => 0);
        const errors = [];
        txt.split(/[\s,;>]+/).filter(Boolean).forEach(tok => {
            let t = -1, n = 1;
            const mL = tok.match(/^([A-Za-z])(?:[x×*]?(\d+))?$/);
            const mT = tok.match(/^(\d+(?:\.\d+)?)\s*mm(?:[x×*](\d+))?$/i);
            if (mL) {
                t = seqTypes.findIndex(s => s.letter === mL[1].toUpperCase());
                n = mL[2] ? parseInt(mL[2], 10) : 1;
            } else if (mT) {
                const th = parseFloat(mT[1]);
                n = mT[2] ? parseInt(mT[2], 10) : 1;
                t = seqTypes.findIndex((s, i) => s.thick === th && (s.isFreeAdd || used[i] < s.total));
                if (t === -1) t = seqTypes.findIndex(s => s.thick === th);
            }
            if (t === -1) { errors.push(tok); return; }
            const can = seqTypes[t].isFreeAdd ? n : Math.min(n, seqTypes[t].total - used[t]);
            if (can <= 0) { errors.push(`${tok} (vượt số lượng)`); return; }
            used[t] += can;
            newRuns.push({ t, n: can });
        });
        seqRuns = newRuns;
        seqMerge();
        renderSeqEditor();
        if (errors.length) showAppToast('Không hiểu / vượt SL: ' + errors.join(', '), 'warning');
    }

    async function seqSave() {
        const rec = bayRecords.get(seqBayId);
        if (!rec) return;
        const fixedMissing = seqTypes.reduce((s, t, i) => s + (t.isFreeAdd ? 0 : Math.max(0, t.total - seqUsed(i))), 0);
        if (fixedMissing > 0) {
            if (!confirm(`Còn ${fixedMissing} tờ tồn cũ chưa xếp. Tự động đưa phần còn lại lên ĐỈNH chồng?`)) return;
            seqFillRest();
        }
        const ordered = seqRuns.map(r => {
            const t = seqTypes[r.t];
            return { ...t.tpl, qty: t.isBlock ? t.blockQty : r.n };
        });
        const locName = rec.origLoc || rec.label;
        replaceLocationPlatesInRaw(locName, ordered);
        bootstrap.Modal.getInstance(document.getElementById('seqEditorModal')).hide();
        clearSheetSliceHighlight();
        rebuildBays();
        inspectorTab = 'sheets';
        selectBay(seqBayId);

        await persistCurrentDataToCache();
        try {
            const res = await SteelAPI.postAction('saveActualInvAction', {
                payload: { op: 'syncBay', syncLocs: [{ loc: locName, items: getLocationAllRowsForSheet(locName) }] }
            });
            showAppToast(res && res.mode === 'LIVE' ? `Đã lưu thứ tự STT ô ${locName} lên Google Sheet!` : `Đã lưu thứ tự STT ô ${locName} (cục bộ)!`, 'success');
        } catch (err) {
            showAppToast('Đã lưu trên 3D nhưng lỗi gửi Sheet: ' + err.message, 'warning');
        }
    }

    function pickHitAt(clientX, clientY) {
        if (!renderer || !camera || !raycaster) return null;
        const rect = renderer.domElement.getBoundingClientRect();
        pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
        pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(pointer, camera);
        const hits = raycaster.intersectObjects(bayMeshes, false);
        return hits.length > 0 ? hits[0] : null;
    }

    function pickBayAt(clientX, clientY) {
        const h = pickHitAt(clientX, clientY);
        return h ? (h.object.userData.bayId || null) : null;
    }

    // Xác định chính xác tờ thép STT #k đang nằm dưới con trỏ chuột trên chồng 3D
    function resolveHoveredSheetFromHit(rec, hit) {
        if (!rec || !hit || !rec.stackSpec || !rec.stackSpec.tiers || rec.stackSpec.tiers.length === 0) return null;
        const ud = hit.object.userData || {};
        if (ud.exactStt) {
            const tier = rec.stackSpec.tiers[ud.tierIdx] || rec.stackSpec.tiers.find(t => ud.exactStt >= t.sttStart && ud.exactStt <= t.sttEnd);
            return tier ? { stt: ud.exactStt, tier } : null;
        }
        if (ud.tierIdx !== undefined && rec.stackSpec.tiers[ud.tierIdx]) {
            const tier = rec.stackSpec.tiers[ud.tierIdx];
            const spanH = Math.max(0.005, (tier.renderYEnd || 0) - (tier.renderYStart || 0));
            const ratio = Math.min(0.999, Math.max(0, (hit.point.y - (tier.renderYStart || 0)) / spanH));
            const stt = tier.sttStart + Math.floor(ratio * tier.plates);
            return { stt, tier };
        }
        return null;
    }

    function bindEvents() {
        const dom = renderer.domElement;
        const tooltip = document.getElementById('warehouse3dTooltip');

        dom.addEventListener('pointerdown', (e) => { pointerDownPos = { x: e.clientX, y: e.clientY }; camLerp = null; });
        dom.addEventListener('pointerup', (e) => {
            if (Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y) < 6) {
                const hit = pickHitAt(e.clientX, e.clientY);
                const hitId = hit ? (hit.object.userData.bayId || null) : null;
                if (hitId) {
                    const rec = bayRecords.get(hitId);
                    const shInfo = resolveHoveredSheetFromHit(rec, hit);
                    selectBay(hitId, shInfo ? shInfo.stt : null);
                }
            }
        });
        dom.addEventListener('pointermove', (e) => {
            if (e.pointerType === 'touch') return;
            const hit = pickHitAt(e.clientX, e.clientY);
            const hitId = hit ? (hit.object.userData.bayId || null) : null;
            if (hitId !== hoveredBayId) { hoveredBayId = hitId; applyXrayStyle(); }
            if (hitId && tooltip) {
                const rec = bayRecords.get(hitId);
                const rect = containerEl.getBoundingClientRect();
                tooltip.style.display = 'block';
                tooltip.style.left = Math.min(rect.width - 245, Math.max(8, e.clientX - rect.left + 14)) + 'px';
                tooltip.style.top = Math.max(8, e.clientY - rect.top - 12) + 'px';
                const isPlateZ = rec.zone === 'TAM' || rec.zone === 'TAM_LEFT';
                const rawH = rec.stackSpec ? (rec.stackSpec.rawHeightM || rec.stackSpec.totalHeightM) : 0;
                const hBadge = (isPlateZ && rawH > 0 && rec.stackSpec.heat)
                    ? ` <span class="badge ${rec.stackSpec.heat.badgeCls}" style="font-size:0.65rem;">${escapeHtml(rec.stackSpec.heat.txt)}</span>`
                    : '';
                const shInfo = resolveHoveredSheetFromHit(rec, hit);
                const sttTooltipHtml = (shInfo && shInfo.tier && shInfo.tier.item)
                    ? `<div class="mt-1 pt-1 border-top border-secondary border-opacity-50" style="font-size:0.74rem;">
                        <span class="badge bg-primary me-1">Tờ STT #${shInfo.stt}/${rec.stackSpec.totalPlates}</span>
                        <strong class="text-warning">${escapeHtml(shInfo.tier.item.code)}</strong>
                        <div class="text-info text-truncate">${escapeHtml(shInfo.tier.item.name)}${shInfo.tier.item.project ? ` · <span class="text-warning">${escapeHtml(shInfo.tier.item.project)}</span>` : ''}</div>
                        <div class="text-light opacity-75">${shInfo.stt === 1 ? 'Đáy chồng (dưới cùng)' : (shInfo.stt === rec.stackSpec.totalPlates ? 'Đỉnh chồng (cẩu lấy ngay)' : `Đè phía trên: ${rec.stackSpec.totalPlates - shInfo.stt} tờ`)}</div>
                       </div>`
                    : '';
                const specTxt = (isPlateZ && rawH > 0)
                    ? `<div class="text-warning" style="font-size:0.74rem;">Cao: <strong>${rawH.toFixed(2)}m</strong> · Tổng: <strong>${rec.stackSpec.totalPlates} tờ</strong></div>`
                    : '';
                const zoneTitle = rec.zone === 'REMAIN'
                    ? 'Khu Remain'
                    : (rec.zone === 'TAM' ? 'Thép Tấm — Dãy Phải' : 'Thép Tấm — Dãy Trái');
                tooltip.innerHTML = `<div class="fw-bold text-warning">${escapeHtml(rec.label)}${hBadge}</div>
                    <div>${zoneTitle}</div>
                    ${specTxt}
                    ${sttTooltipHtml}`;
                dom.style.cursor = 'pointer';
            } else if (tooltip) {
                tooltip.style.display = 'none';
                dom.style.cursor = 'grab';
            }
        });
        dom.addEventListener('pointerleave', () => {
            hoveredBayId = null;
            if (tooltip) tooltip.style.display = 'none';
            applyXrayStyle();
        });
        window.addEventListener('resize', resize);
    }

    function resize() {
        if (!renderer || !camera || !containerEl) return;
        const w = containerEl.clientWidth, h = containerEl.clientHeight;
        if (w <= 0 || h <= 0) return;
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
    }

    function animate() {
        if (!isRunning) return;
        animFrameId = requestAnimationFrame(animate);
        const elapsed = clock ? clock.getElapsedTime() : 0;

        animatedTrolleys.forEach(tr => {
            tr.group.position.x = Math.sin(elapsed * 0.2 + tr.phase) * tr.range;
        });

        // Mũi tên đỏ nhấp nhô nhẹ & tấm thép đỏ giữ màu PBR đậm rõ, không chớp chói mắt
        const arrowBob = (1 + Math.sin(elapsed * 3.0)) * 0.15;
        if (locatorPin) {
            locatorPin.position.y = locatorPinBaseY + arrowBob;
        }
        if (sheetSliceGroup && sheetSliceMat) {
            sheetSliceMat.emissiveIntensity = 0.28 + Math.sin(elapsed * 2.0) * 0.05;
        }
        if (searchArrowRefs.length > 0) {
            for (let i = 0; i < searchArrowRefs.length; i++) {
                searchArrowRefs[i].mesh.position.y = searchArrowRefs[i].baseY + arrowBob;
            }
        }
        if (highlightedPlateMats.length > 0) {
            const pulse = 0.20 + Math.sin(elapsed * 2.0) * 0.07;
            for (let i = 0; i < highlightedPlateMats.length; i++) {
                highlightedPlateMats[i].emissiveIntensity = pulse;
            }
        }
        if (autoRotate && !camLerp) {
            const angle = 0.004;
            const x = camera.position.x - controls.target.x;
            const z = camera.position.z - controls.target.z;
            camera.position.x = controls.target.x + x * Math.cos(angle) - z * Math.sin(angle);
            camera.position.z = controls.target.z + x * Math.sin(angle) + z * Math.cos(angle);
        }

        if (camLerp) {
            camLerp.t += 0.08;
            camera.position.lerp(camLerp.toPos, 0.14);
            controls.target.lerp(camLerp.toTarget, 0.14);
            if (camLerp.t >= 1 || camera.position.distanceTo(camLerp.toPos) < 0.15) {
                camera.position.copy(camLerp.toPos);
                controls.target.copy(camLerp.toTarget);
                camLerp = null;
            }
        }

        controls.target.x = Math.max(-75, Math.min(75, controls.target.x));
        controls.target.y = Math.max(0.3, Math.min(16, controls.target.y));
        controls.target.z = Math.max(-115, Math.min(115, controls.target.z));
        controls.update();
        if (camera.position.y < 0.9) {
            camera.position.y = 0.9;
        }
        renderer.render(scene, camera);
    }

    function startLoop() { if (isRunning) return; isRunning = true; animate(); }
    function pause() { isRunning = false; if (animFrameId) { cancelAnimationFrame(animFrameId); animFrameId = null; } }

    return {
        open() { init(); setTimeout(() => resize(), 60); },
        refresh() { if (isInitialized) rebuildBays(); },
        pause, setCamera, setColorMode, setSearch, clearSearch, applyFilters, toggleThickFilter, toggleAllThickFilter, focusFilteredBay,
        focusBayEntry, selectBay, inspectExternalZone,
        closeInspector, toggleAutoRotate, toggleHeatmap, toggleFullscreen,
        highlightSheetIn3D, setInspectorTab, toggleSttDirection, setSttJumpFilter, showAllInspectorSheets, moveStackLayer,
        openSeqEditor, seqPickMaster, seqAdd, seqRunAdjust, seqRunRemove, seqRunMove, seqClear, seqFillRest, seqApplyText, seqSave,
        openAddModal, openEditModal, openMoveModal, onMasterItemPicked, submitBayAllocation, deleteItemFromBay
    };
})();
