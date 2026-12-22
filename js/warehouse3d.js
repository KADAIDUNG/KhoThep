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
        -(AISLE_W / 2) - BAY_W * 1.5 - GAP_X, // -6.6m (B2: -8.0m .. -5.2m)
        -(AISLE_W / 2) - BAY_W * 0.5,          // -3.4m (B: -4.8m .. -2.0m)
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
        const s = String(str || '').trim().toUpperCase().replace(/\s+/g, ' ');
        return s.replace(/^B-(\d+)$/, 'B1-$1');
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

    const DDC_COLOR_BOARD_URI = "data:image/jpeg;base64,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";

    let sharedColorBoardMat = null;
    function getColorCodeBoardMaterial() {
        if (sharedColorBoardMat) return sharedColorBoardMat;
        const tex = new THREE.TextureLoader().load(DDC_COLOR_BOARD_URI);
        tex.anisotropy = 8;
        tex.encoding = THREE.sRGBEncoding;
        sharedColorBoardMat = new THREE.MeshStandardMaterial({
            map: tex,
            roughness: 0.78,
            metalness: 0.04
        });
        return sharedColorBoardMat;
    }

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
        if (m1) return Math.min(300, Math.max(1, parseFloat(m1[1])));
        const m2 = s.match(/t[ấa]m\s*(\d+(?:\.\d+)?)\s*[x×]/i);
        if (m2) return Math.min(300, Math.max(1, parseFloat(m2[1])));
        const m3 = s.match(/[x×]\s*(\d+(?:\.\d+)?)(?:\s|$)/i);
        if (m3) {
            const v = parseFloat(m3[1]);
            if (v >= 1 && v <= 300) return v;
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

            // Thanh ngang bắt nối 2 cột đầu ô (+Z) & gắn Bảng Quy Ước Mã Màu Mác Thép DDC (cỡ giấy A3: 0.30m x 0.42m)
            const crossBarW = cx * 2 + 0.14;
            const crossBarY = 0.96;
            const crossBar = new THREE.Mesh(new THREE.BoxGeometry(crossBarW, 0.065, 0.065), bMat);
            crossBar.position.set(0, crossBarY, cz);
            crossBar.castShadow = true;
            group.add(crossBar);

            // Pat kẹp thanh ngang vào 2 cột trước
            [-cx, cx].forEach(px => {
                const clamp = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.11, 0.16), yMat);
                clamp.position.set(px, crossBarY, cz);
                group.add(clamp);
            });

            // Bảng mã màu cỡ giấy A3 (0.30m x 0.42m) dán lên thanh ngang — bấm vào để phóng to ảnh gốc
            const boardW = 0.30;
            const boardH = 0.42;
            const boardY = crossBarY;
            const boardBack = new THREE.Mesh(new THREE.BoxGeometry(boardW + 0.03, boardH + 0.03, 0.022), bMat);
            boardBack.position.set(0, boardY, cz + 0.048);
            boardBack.castShadow = true;
            boardBack.userData.isColorCodeBoard = true;
            boardBack.userData.boardBayLabel = label;
            group.add(boardBack);
            bayMeshes.push(boardBack);

            const boardFace = new THREE.Mesh(new THREE.PlaneGeometry(boardW, boardH), getColorCodeBoardMaterial());
            boardFace.position.set(0, boardY, cz + 0.061);
            boardFace.userData.isColorCodeBoard = true;
            boardFace.userData.boardBayLabel = label;
            group.add(boardFace);
            bayMeshes.push(boardFace);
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

        // 2. BÊN TRÁI (B2 ngoài & B1 sát lối đi giữa): Dồn B1-1..B1-10 & B2-1..B2-10 lên r=1..10 (bỏ B1-11, B2-11, B1-12, B2-12)
        for (let r = 1; r <= 10; r++) {
            const num = 11 - r;
            addBay({ id: `B2-${num}`, zone: 'TAM_LEFT', label: `B2-${num}`, x: COL_X[0], z: rowToZ(r), w: BAY_W, d: BAY_D, items: takePlateItems(`B2-${num}`) });
            addBay({ id: `B1-${num}`, zone: 'TAM_LEFT', label: `B1-${num}`, x: COL_X[1], z: rowToZ(r), w: BAY_W, d: BAY_D, items: takePlateItems(`B1-${num}`) });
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

        updateZmmDiffHudBadge();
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
        for (let i = 1; i <= 10; i++) { bIds.push(`B1-${i}`); b2Ids.push(`B2-${i}`); }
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
            { label: 'Tấm B1:', html: bIds.map(makeBayChip).join('') },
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
                            <div class="d-flex justify-content-between align-items-center gap-2 px-2 py-1 rounded-2" style="background:rgba(30,41,59,0.78); border-left:3px solid ${tp.color}; font-size:0.75rem;" title="${escapeHtml(tp.code)} · ${escapeHtml(tp.name)}${tp.project ? ` [${escapeHtml(tp.project)}]` : ''} (${escapeHtml(tp.batch || '-')})">
                                <div class="flex-grow-1 min-w-0">
                                    <div class="d-flex align-items-center flex-wrap gap-1">
                                        <strong class="text-white">${escapeHtml(tp.code)}</strong>
                                        <span class="text-warning fw-bold">${tp.thickMm}mm</span>
                                        <span class="badge bg-dark text-info border border-secondary border-opacity-50" style="font-size:0.68rem;">Lô: ${escapeHtml(tp.batch || '-')}</span>
                                        ${tp.tiersCount > 1 ? `<small class="text-secondary">· ${tp.tiersCount} tầng</small>` : ''}
                                    </div>
                                    ${tp.project ? `<div class="mt-1"><span class="w3d-proj-tag" style="max-width:100%; white-space:normal; word-break:break-word;">${escapeHtml(tp.project)}</span></div>` : ''}
                                </div>
                                <span class="badge fw-bold flex-shrink-0" style="background:rgba(250,204,21,0.16); color:#fde047; border:1px solid rgba(250,204,21,0.38); font-size:0.75rem;">${fmt(tp.plates)} tờ</span>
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
        for (let i = 1; i <= 10; i++) locs.push(`B1-${i}`);
        for (let i = 1; i <= 10; i++) locs.push(`B2-${i}`);
        locs.push('REMAIN');
        otherZonesMap.forEach((_, k) => { if (!locs.includes(k)) locs.push(k); });
        if (selectedLoc && !locs.includes(selectedLoc)) locs.unshift(selectedLoc);

        sel.innerHTML = locs.map(l => `<option value="${escapeHtml(l)}" ${l === selectedLoc ? 'selected' : ''}>${escapeHtml(l)}</option>`).join('');
    }

    // ==================== ĐỐI CHIẾU & RÀNG BUỘC TỒN KHO ZMM07 ====================
    function normProjKey(p) {
        const s = (typeof normalizeProjectName === 'function') ? normalizeProjectName(p || '') : String(p || '');
        return s.trim().toUpperCase();
    }

    function zmmItemMatches(row, target, matchProject = true) {
        if (!row || !target) return false;
        const c1 = String(row.code || '').trim().toUpperCase();
        const c2 = String(target.code || '').trim().toUpperCase();
        if (!c1 || c1 !== c2) return false;
        const b1 = String(row.batch || '').trim().toUpperCase();
        const b2 = String(target.batch || '').trim().toUpperCase();
        if (b1 !== b2) return false;
        if (!matchProject) return true;
        const p1 = normProjKey(row.project);
        const p2 = normProjKey(target.project);
        return (!p1 || !p2) ? true : (p1 === p2);
    }

    function getZmm07StockStatus(item, excludeBayLoc = null, excludeQtyInLoc = 0) {
        const invList = (typeof rawInvData !== 'undefined' && Array.isArray(rawInvData)) ? rawInvData : [];
        const actualList = (typeof rawActualInvData !== 'undefined' && Array.isArray(rawActualInvData)) ? rawActualInvData : [];
        const enforced = invList.length > 0;
        if (!enforced || !item || !item.code) {
            return { enforced: false, found: true, zmmTotal: Infinity, allocatedAll: 0, allocatedOtherBays: 0, available: Infinity, maxForBay: Infinity, unit: 'Tấm' };
        }

        // Gộp tổng ZMM07 & Tồn Bãi theo (Mã VT + Lô) trên TẤT CẢ các dự án dùng chung
        const zmmRows = invList.filter(r => zmmItemMatches(r, item, false));

        let zmmTotal = 0;
        let unit = 'Tấm';
        zmmRows.forEach(r => {
            const altQ = parseFloat(r.altQty) || 0;
            const kgQ = parseFloat(r.qty) || 0;
            zmmTotal += (altQ > 0 ? altQ : kgQ);
            if (r.altUnit) unit = r.altUnit;
        });
        zmmTotal = roundQty(zmmTotal, 3);

        const normExcl = excludeBayLoc ? normalizeLocKey(excludeBayLoc) : null;
        let allocatedAll = 0;
        let allocatedOtherBays = 0;
        actualList.forEach(r => {
            if (!zmmItemMatches(r, item, false)) return;
            const q = parseFloat(r.qty) || 0;
            if (q <= 0) return;
            allocatedAll += q;
            if (!normExcl || normalizeLocKey(r.location) !== normExcl) {
                allocatedOtherBays += q;
            }
        });
        allocatedAll = roundQty(allocatedAll, 3);
        allocatedOtherBays = roundQty(allocatedOtherBays, 3);

        const allocatedWithoutCurrent = roundQty(Math.max(0, allocatedAll - (parseFloat(excludeQtyInLoc) || 0)), 3);
        const available = roundQty(Math.max(0, zmmTotal - allocatedWithoutCurrent), 3);
        const maxForBay = roundQty(Math.max(0, zmmTotal - allocatedOtherBays), 3);

        return {
            enforced: true,
            found: zmmRows.length > 0,
            zmmTotal,
            allocatedAll,
            allocatedOtherBays,
            available,
            maxForBay,
            unit
        };
    }

    function updateBayAllocZmmBanner(item, mode = 'add', excludeQty = 0, enteredQty = null) {
        const banner = document.getElementById('bayAllocZmmBanner');
        const qtyInp = document.getElementById('bayAllocQty');
        if (!banner) return;
        if (!item || !item.code || mode === 'move') {
            banner.style.display = 'none';
            if (qtyInp && mode !== 'move') qtyInp.removeAttribute('max');
            return;
        }
        const st = getZmm07StockStatus(item, null, excludeQty);
        if (!st.enforced) { banner.style.display = 'none'; return; }

        const inputVal = enteredQty !== null ? (parseFloat(enteredQty) || 0) : (parseFloat(qtyInp ? qtyInp.value : 0) || 0);
        const steelLabel = `${escapeHtml(item.code)}${item.name ? ` · ${escapeHtml(item.name)}` : ''}${item.batch ? ` (${escapeHtml(item.batch)})` : ''}${item.project ? ` [${escapeHtml(item.project)}]` : ''}`;

        banner.style.display = 'block';
        if (!st.found || st.zmmTotal <= 0) {
            const diff = roundQty(Math.max(0, inputVal), 3);
            banner.className = 'mt-2 p-2 rounded-3 small fw-semibold bg-danger bg-opacity-10 text-danger border border-danger';
            banner.innerHTML = `<div class="fw-bold mb-1"><i class="fa-solid fa-triangle-exclamation me-1"></i>CẢNH BÁO VƯỢT TỒN KHO ZMM07</div>
                <div>• Thép: <b>${steelLabel}</b></div>
                <div>• Tồn ZMM07: <b>0</b>${diff > 0 ? ` · Đang nhập: <b>${fmt(diff)}</b> · <span class="badge bg-danger">Lệch vượt: +${fmt(diff)} ${escapeHtml(st.unit)}</span>` : ' (Không có tồn trên ZMM07)'}</div>`;
            if (qtyInp) qtyInp.max = '0';
            return;
        }

        const canAdd = st.available;
        if (qtyInp) qtyInp.max = String(canAdd);

        if (inputVal > canAdd + 0.001) {
            const diff = roundQty(inputVal - canAdd, 3);
            const projectedTotal = roundQty((st.allocatedAll - (parseFloat(excludeQty) || 0)) + inputVal, 3);
            banner.className = 'mt-2 p-2 rounded-3 small fw-semibold bg-danger bg-opacity-10 text-danger border border-danger';
            banner.innerHTML = `<div class="fw-bold mb-1"><i class="fa-solid fa-triangle-exclamation me-1"></i>CẢNH BÁO NHẬP VƯỢT TỒN ZMM07!</div>
                <div>• Thép: <b>${steelLabel}</b></div>
                <div>• Tồn ZMM07: <b>${fmt(st.zmmTotal)}</b> · Tổng bãi sau nhập: <b>${fmt(projectedTotal)}</b></div>
                <div class="mt-1"><span class="badge bg-danger fs-6">Số lượng lệch (vượt): +${fmt(diff)} ${escapeHtml(st.unit)}</span> <span class="ms-1 text-dark">(Tối đa chỉ được ${mode === 'update' ? 'đặt' : 'nhập'} <b>${fmt(canAdd)}</b>)</span></div>`;
            return;
        }

        if (canAdd <= 0) {
            banner.className = 'mt-2 p-2 rounded-3 small fw-semibold bg-warning bg-opacity-10 text-warning border border-warning';
            banner.innerHTML = `<i class="fa-solid fa-triangle-exclamation me-1"></i>Tồn ZMM07: <b>${fmt(st.zmmTotal)}</b> · Đã xếp bãi: <b>${fmt(st.allocatedAll)}</b> · <b>Đã xếp đủ (còn 0)</b>`;
        } else {
            banner.className = 'mt-2 p-2 rounded-3 small fw-semibold bg-success bg-opacity-10 text-success border border-success border-opacity-25';
            banner.innerHTML = `<i class="fa-solid fa-shield-check me-1"></i>Tồn ZMM07: <b>${fmt(st.zmmTotal)}</b> · Đã xếp bãi: <b>${fmt(st.allocatedAll)}</b> · Tối đa ${mode === 'update' ? 'tầng này' : 'được thêm'}: <b>${fmt(canAdd)} ${escapeHtml(st.unit)}</b>`;
        }
    }

    function onBayAllocQtyInput() {
        const mode = document.getElementById('bayAllocMode')?.value || 'add';
        if (mode === 'move') return;
        const fromLoc = document.getElementById('bayAllocFromLoc')?.value || '';
        const code = (document.getElementById('bayAllocCode')?.value || '').trim();
        const name = (document.getElementById('bayAllocName')?.value || '').trim();
        const batch = (document.getElementById('bayAllocBatch')?.value || '').trim();
        const project = (document.getElementById('bayAllocProject')?.value || '').trim();
        const qtyVal = parseFloat(document.getElementById('bayAllocQty')?.value) || 0;
        const oldLayerQty = (mode === 'update' && editingLayerIdx >= 0)
            ? (parseFloat((getBayItemsByLabel(fromLoc)[editingLayerIdx] || {}).qty) || 0)
            : 0;
        updateBayAllocZmmBanner({ code, name, batch, project }, mode, oldLayerQty, qtyVal);
    }

    function computeYardZmmDiscrepancies() {
        const invList = (typeof rawInvData !== 'undefined' && Array.isArray(rawInvData)) ? rawInvData : [];
        const actualList = (typeof rawActualInvData !== 'undefined' && Array.isArray(rawActualInvData)) ? rawActualInvData : [];
        if (invList.length === 0 || actualList.length === 0) return [];

        const grouped = new Map();
        actualList.forEach(r => {
            if (isStructuralSteelItem(r)) return;
            const q = parseFloat(r.qty) || 0;
            if (q <= 0 || !r.code) return;
            // Gộp tổng theo (Mã VT + Lô) trên tất cả các dự án dùng chung
            const k = `${String(r.code).trim().toUpperCase()}|${String(r.batch || '').trim().toUpperCase()}`;
            if (!grouped.has(k)) {
                grouped.set(k, { code: r.code, name: r.name || '', batch: r.batch || '', projects: new Set(), bayQty: 0, bays: new Map() });
            }
            const g = grouped.get(k);
            if (r.project && String(r.project).trim()) g.projects.add(String(r.project).trim());
            g.bayQty = roundQty(g.bayQty + q, 3);
            const loc = String(r.location || 'Khác').trim();
            g.bays.set(loc, roundQty((g.bays.get(loc) || 0) + q, 3));
        });

        const diffs = [];
        grouped.forEach(g => {
            const st = getZmm07StockStatus(g);
            if (!st.enforced) return;
            const over = roundQty(g.bayQty - st.zmmTotal, 3);
            if (over > 0.001) {
                diffs.push({
                    code: g.code,
                    name: g.name,
                    batch: g.batch,
                    project: Array.from(g.projects).sort().join(' · '),
                    zmmTotal: st.zmmTotal,
                    bayQty: g.bayQty,
                    diff: over,
                    unit: st.unit,
                    bays: Array.from(g.bays.entries())
                });
            }
        });
        diffs.sort((a, b) => b.diff - a.diff);
        return diffs;
    }

    function updateZmmDiffHudBadge() {
        const btn = document.getElementById('w3dZmmDiffBtn');
        const txt = document.getElementById('w3dZmmDiffTxt');
        if (!btn) return;
        const diffs = computeYardZmmDiscrepancies();
        if (diffs.length > 0) {
            btn.style.display = 'inline-flex';
            if (txt) txt.textContent = `Lệch ZMM07 (${diffs.length} loại)`;
        } else {
            btn.style.display = 'none';
        }
    }

    function openZmmDiffModal() {
        const diffs = computeYardZmmDiscrepancies();
        let modalEl = document.getElementById('w3dZmmDiffModal');
        if (!modalEl) {
            modalEl = document.createElement('div');
            modalEl.className = 'modal fade';
            modalEl.id = 'w3dZmmDiffModal';
            modalEl.tabIndex = -1;
            modalEl.innerHTML = `<div class="modal-dialog modal-lg modal-dialog-centered modal-dialog-scrollable">
                <div class="modal-content bg-dark text-light border border-danger">
                    <div class="modal-header border-danger border-opacity-50 py-2">
                        <h6 class="modal-title fw-bold text-danger m-0"><i class="fa-solid fa-triangle-exclamation me-2"></i>Cảnh Báo Thép Đang Lệch Vượt Tồn Kho ZMM07</h6>
                        <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal"></button>
                    </div>
                    <div class="modal-body" id="w3dZmmDiffBody"></div>
                    <div class="modal-footer border-secondary border-opacity-25 py-2">
                        <button type="button" class="btn btn-sm btn-secondary" data-bs-dismiss="modal">Đóng</button>
                    </div>
                </div>
            </div>`;
            document.body.appendChild(modalEl);
        }
        const body = document.getElementById('w3dZmmDiffBody');
        if (diffs.length === 0) {
            body.innerHTML = `<div class="alert alert-success mb-0"><i class="fa-solid fa-circle-check me-2"></i>Toàn bộ các ô thép trên bãi 3D đang khớp 100% với tồn kho ZMM07!</div>`;
        } else {
            body.innerHTML = `<div class="alert alert-danger py-2 small mb-3">
                    <i class="fa-solid fa-circle-exclamation me-1"></i>Phát hiện <b>${diffs.length} loại thép</b> có tổng số lượng xếp trên bãi 3D <b>vượt quá tồn kho ZMM07</b>. Bấm vào tên ô để mở và điều chỉnh lại:
                </div>
                <div class="table-responsive">
                    <table class="table table-dark table-sm table-hover align-middle mb-0" style="font-size:0.8rem;">
                        <thead>
                            <tr class="text-secondary">
                                <th>Mã VT · Tên Thép / Dự Án</th>
                                <th class="text-end">Tồn ZMM07</th>
                                <th class="text-end">Tổng Bãi 3D</th>
                                <th class="text-end text-danger">SL Lệch</th>
                                <th>Đang Ở Ô</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${diffs.map(d => `<tr>
                                <td>
                                    <div class="fw-bold text-warning">${escapeHtml(d.code)} <span class="text-light">${escapeHtml(d.name)}</span></div>
                                    <div class="text-secondary" style="font-size:0.72rem;">Batch: ${escapeHtml(d.batch || '-')}${d.project ? ` · <span class="text-info">${escapeHtml(d.project)}</span>` : ''}</div>
                                </td>
                                <td class="text-end fw-bold text-success">${fmt(d.zmmTotal)}</td>
                                <td class="text-end fw-bold">${fmt(d.bayQty)}</td>
                                <td class="text-end"><span class="badge bg-danger">+${fmt(d.diff)}</span></td>
                                <td>${d.bays.map(([loc, q]) => `<button type="button" class="btn btn-xs btn-outline-warning py-0 px-1 me-1 mb-1" style="font-size:0.7rem;" onclick="bootstrap.Modal.getInstance(document.getElementById('w3dZmmDiffModal')).hide(); Warehouse3D.focusBayEntry('${escapeJsStr(loc)}', null, true);">${escapeHtml(loc)} (${fmt(q)})</button>`).join('')}</td>
                            </tr>`).join('')}
                        </tbody>
                    </table>
                </div>`;
        }
        bootstrap.Modal.getOrCreateInstance(modalEl).show();
    }

    function formatMasterSelectOption(state) {
        if (!state.id || !state.element) return state.text;
        const el = state.element;
        const code = el.getAttribute('data-code') || '';
        const name = el.getAttribute('data-name') || '';
        const proj = el.getAttribute('data-proj') || '';
        const batch = el.getAttribute('data-batch') || '-';
        const zmm = el.getAttribute('data-zmm') || '';
        const rem = el.getAttribute('data-rem') || '';
        const projHtml = proj ? ` <span class="w3d-opt-proj">${escapeHtml(proj)}</span>` : '';
        const stockHtml = zmm !== ''
            ? ` <span class="badge ${parseFloat(rem) > 0 ? 'bg-success' : 'bg-secondary'} ms-1" style="font-size:0.65rem;">ZMM07: ${escapeHtml(zmm)} · Còn: ${escapeHtml(rem)}</span>`
            : '';
        const html = `<span class="w3d-opt-row"><strong class="w3d-opt-code">${escapeHtml(code)}</strong> <span class="w3d-opt-sep">|</span> <span class="w3d-opt-name">${escapeHtml(name)}</span>${projHtml} <span class="w3d-opt-batch">(${escapeHtml(batch)})</span>${stockHtml}</span>`;
        return window.jQuery ? window.jQuery(html) : state.text;
    }

    function buildMasterOptionTag(m, idx) {
        const code = String(m.code || '').trim();
        const name = String(m.name || '').trim();
        const proj = String(m.project || '').trim();
        const batch = String(m.batch || '-').trim() || '-';
        const projPlain = proj ? ` [${escapeHtml(proj)}]` : '';
        const st = getZmm07StockStatus(m);
        const zmmStr = st.enforced ? String(fmt(st.zmmTotal)) : '';
        const remStr = st.enforced ? String(fmt(st.available)) : '';
        const stockPlain = st.enforced ? ` [ZMM07: ${zmmStr} | Còn: ${remStr}]` : '';
        return `<option value="${idx}" data-code="${escapeHtml(code)}" data-name="${escapeHtml(name)}" data-proj="${escapeHtml(proj)}" data-batch="${escapeHtml(batch)}" data-zmm="${escapeHtml(zmmStr)}" data-rem="${escapeHtml(remStr)}">${escapeHtml(code)} | ${escapeHtml(name)}${projPlain} (${escapeHtml(batch)})${stockPlain}</option>`;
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
        updateBayAllocZmmBanner(m, 'add', 0);
        const st = getZmm07StockStatus(m);
        if (st.enforced && st.available > 0) {
            document.getElementById('bayAllocQty').placeholder = `Tối đa ${fmt(st.available)}`;
        }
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
        updateBayAllocZmmBanner(null, 'add', 0);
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
        updateBayAllocZmmBanner(it, 'update', parseFloat(it.qty) || 0);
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
        updateBayAllocZmmBanner(null, 'move', 0);
        document.getElementById('bayAllocQty').max = String(parseFloat(it.qty) || 0);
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
        if (mode === 'move') {
            if (normalizeLocKey(fromLoc) === normalizeLocKey(toLoc)) {
                showAppToast('Vị trí đích phải khác vị trí hiện tại!', 'warning'); return;
            }
            const srcItems = getBayItemsByLabel(fromLoc);
            const srcIt = (editingLayerIdx >= 0 && srcItems[editingLayerIdx]) ? srcItems[editingLayerIdx] : null;
            const maxMove = srcIt ? (parseFloat(srcIt.qty) || 0) : Infinity;
            if (qty > maxMove + 0.001) {
                showAppToast(`Không thể chuyển vượt số lượng hiện có tại ${fromLoc} (tối đa ${fmt(maxMove)})!`, 'danger');
                return;
            }
        } else {
            // Ràng buộc cứng theo số lượng tồn ZMM07 + hiện ô cảnh báo chi tiết thép & số lượng lệch
            const oldLayerQty = (mode === 'update' && editingLayerIdx >= 0)
                ? (parseFloat((getBayItemsByLabel(fromLoc)[editingLayerIdx] || {}).qty) || 0)
                : 0;
            const st = getZmm07StockStatus({ code, batch, project }, null, oldLayerQty);
            if (st.enforced) {
                updateBayAllocZmmBanner({ code, name, batch, project }, mode, oldLayerQty, qty);
                if (!st.found || st.zmmTotal <= 0) {
                    showAppToast(`Cảnh báo lệch ZMM07: ${code} (${name || batch || '-'}) không có tồn ZMM07 (lệch +${fmt(qty)})!`, 'danger');
                    return;
                }
                if (qty > st.available + 0.001) {
                    const diff = roundQty(qty - st.available, 3);
                    showAppToast(`Cảnh báo lệch ZMM07: ${code} vượt +${fmt(diff)} ${st.unit} so với tồn ZMM07 (${fmt(st.zmmTotal)})!`, 'danger');
                    return;
                }
            }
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
        if (id.startsWith('B1-') || id.startsWith('B-')) return 'Dãy B1 (Trái)';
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
        seqSearchQuery = '';
        seqBatchQuery = '';
        seqOnlyAvail = true;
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
                const st = getZmm07StockStatus(it, rec.origLoc || rec.label);
                seqTypes.push({
                    letter: String.fromCharCode(65 + (seqTypes.length % 26)),
                    tpl: { code: it.code, name: it.name, batch: it.batch, project: it.project },
                    thick: parsePlateThicknessMm(it.name),
                    total: 0,
                    zmmEnforced: st.enforced,
                    zmmTotal: st.zmmTotal,
                    otherBaysQty: st.allocatedOtherBays,
                    maxAllowed: st.enforced ? Math.max(0, Math.floor(st.maxForBay + 1e-6)) : Infinity,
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

    let seqSearchQuery = '';
    let seqBatchQuery = '';
    let seqOnlyAvail = true;
    function seqSteelGroupKey(m) {
        return `${String(m.code || '').trim().toUpperCase()}|${String(m.name || '').trim().toUpperCase()}|${normProjKey(m.project)}`;
    }

    function seqOnSearchInput(val) {
        seqSearchQuery = String(val || '');
        renderSeqSearchResults();
    }

    function seqOnBatchSearchInput(val) {
        seqBatchQuery = String(val || '');
        renderSeqSearchResults();
    }

    function seqToggleOnlyAvail(checked) {
        seqOnlyAvail = !!checked;
        renderSeqSearchResults();
    }

    function seqAddCustom(t) {
        const inp = document.getElementById(`seqCustomQty_${t}`);
        if (!inp) return;
        const n = parseInt(inp.value, 10) || 0;
        if (n <= 0) { inp.focus(); return; }
        seqAdd(t, n);
    }

    function renderSeqSearchResults() {
        const box = document.getElementById('seqSearchResults');
        if (!box) return;
        const masterList = (typeof masterItemsData !== 'undefined' && Array.isArray(masterItemsData)) ? masterItemsData : [];
        const curRec = bayRecords.get(seqBayId);
        const curLocName = curRec ? (curRec.origLoc || curRec.label) : null;

        const q = String(seqSearchQuery || '').trim().toLowerCase();
        const terms = q ? q.split(/\s+/).filter(Boolean) : [];
        const bq = String(seqBatchQuery || '').trim().toLowerCase();
        const bTerms = bq ? bq.split(/\s+/).filter(Boolean) : [];

        const steelGroups = new Map();
        const seenKeys = new Set();
        masterList.forEach((m, i) => {
            if (isStructuralSteelItem(m)) return;
            const fullKey = seqTypeKey(m);
            if (seenKeys.has(fullKey)) return;
            seenKeys.add(fullKey);

            const st = getZmm07StockStatus(m, curLocName);
            const maxBay = st.enforced ? Math.max(0, Math.floor(st.maxForBay + 1e-6)) : Infinity;
            if (seqOnlyAvail && st.enforced && maxBay <= 0) return;

            if (terms.length > 0) {
                const hay = `${m.code || ''} ${m.name || ''} ${m.batch || ''} ${m.project || ''}`.toLowerCase();
                if (!terms.every(tm => hay.includes(tm))) return;
            }
            if (bTerms.length > 0) {
                const bHay = String(m.batch || '').toLowerCase();
                if (!bTerms.every(tm => bHay.includes(tm))) return;
            }

            const gKey = seqSteelGroupKey(m);
            if (!steelGroups.has(gKey)) {
                steelGroups.set(gKey, {
                    code: String(m.code || '').trim(),
                    name: String(m.name || '').trim(),
                    project: String(m.project || '').trim(),
                    thick: parsePlateThicknessMm(m.name),
                    entries: []
                });
            }
            steelGroups.get(gKey).entries.push({ m, idx: i, st, maxBay });
        });

        const groupsArr = Array.from(steelGroups.values());
        if (groupsArr.length === 0) {
            box.innerHTML = `<div class="text-center text-secondary py-2 small">Không tìm thấy mã thép tấm nào khớp${seqOnlyAvail ? ' (đang ẩn mã đã xếp hết tồn ZMM07)' : ''}.</div>`;
            return;
        }

        const existingKeys = new Set(seqTypes.map(t => seqTypeKey(t.tpl)));
        const shown = groupsArr.slice(0, 18);
        box.innerHTML = shown.map(g => `
            <div class="p-2 rounded-2 mb-2 shadow-sm" style="background:#f8fafc; color:#0f172a; border:1px solid #cbd5e1; border-left:4px solid #f97316;">
                <div class="d-flex align-items-center flex-wrap gap-1 mb-1" style="font-size:0.78rem;">
                    <strong style="color:#b91c1c; font-family:'JetBrains Mono',monospace;">${escapeHtml(g.code)}</strong>
                    <span class="badge" style="background:#f97316; color:#ffffff; font-size:0.68rem;">${g.thick}mm</span>
                    <span class="fw-bold text-truncate" style="max-width:210px; color:#0f172a;" title="${escapeHtml(g.name)}">${escapeHtml(g.name)}</span>
                    ${g.project ? `<span class="badge" style="background:#e0f2fe; color:#0369a1; border:1px solid #7dd3fc; font-size:0.66rem; font-weight:700;">${escapeHtml(g.project)}</span>` : ''}
                </div>
                <div class="d-flex flex-wrap gap-1">
                    ${g.entries.map(({ m, idx, st, maxBay }) => {
                        const b = String(m.batch || '-').trim() || '-';
                        const already = existingKeys.has(seqTypeKey(m));
                        const remTxt = st.enforced ? `Còn ${maxBay}` : 'Thêm';
                        const isDis = st.enforced && maxBay <= 0;
                        const btnStyle = isDis
                            ? 'background:#f1f5f9; color:#94a3b8; border:1px solid #cbd5e1;'
                            : (already
                                ? 'background:#eff6ff; color:#1d4ed8; border:1.5px solid #3b82f6;'
                                : 'background:#ecfdf5; color:#065f46; border:1.5px solid #10b981;');
                        const badgeStyle = isDis
                            ? 'background:#cbd5e1; color:#475569;'
                            : (already ? 'background:#2563eb; color:#ffffff;' : 'background:#059669; color:#ffffff;');
                        return `<button type="button" class="btn btn-sm py-1 px-2 d-inline-flex align-items-center gap-1" style="font-size:0.72rem; font-weight:700; border-radius:8px; ${btnStyle}" ${isDis ? 'disabled' : ''} onclick="Warehouse3D.seqPickMaster(${idx})" title="Bấm 1 chạm để thêm lô ${escapeHtml(b)} (ZMM07: ${fmt(st.zmmTotal)})">
                            <i class="fa-solid ${already ? 'fa-check' : 'fa-plus'}"></i><span>Lô ${escapeHtml(b)}</span><span class="badge rounded-pill" style="font-size:0.65rem; ${badgeStyle}">${remTxt}</span>
                        </button>`;
                    }).join('')}
                </div>
            </div>
        `).join('') + (groupsArr.length > shown.length ? `<div class="text-center small py-1 fw-semibold" style="color:#cbd5e1;">Còn ${groupsArr.length - shown.length} loại thép khác — gõ thêm Mã VT / độ dày / lô để lọc nhanh...</div>` : '');
    }

    function seqPickMaster(idxStr) {
        const idx = parseInt(idxStr, 10);
        if (isNaN(idx) || !masterItemsData || !masterItemsData[idx]) return;
        const m = masterItemsData[idx];
        const rec = bayRecords.get(seqBayId);
        const locName = rec ? (rec.origLoc || rec.label) : null;
        const st = getZmm07StockStatus(m, locName);
        const maxAllowed = st.enforced ? Math.max(0, Math.floor(st.maxForBay + 1e-6)) : Infinity;

        if (st.enforced && (!st.found || maxAllowed <= 0)) {
            showAppToast(`Mã ${m.code} (${m.batch || '-'}) đã xếp hết tồn ZMM07 (${fmt(st.zmmTotal)}) ở các ô khác!`, 'danger');
            return;
        }

        const k = seqTypeKey(m);
        const existingIdx = seqTypes.findIndex(t => seqTypeKey(t.tpl) === k);
        if (existingIdx !== -1) {
            seqTypes[existingIdx].isFreeAdd = true;
            seqTypes[existingIdx].zmmEnforced = st.enforced;
            seqTypes[existingIdx].zmmTotal = st.zmmTotal;
            seqTypes[existingIdx].otherBaysQty = st.allocatedOtherBays;
            seqTypes[existingIdx].maxAllowed = maxAllowed;
        } else {
            seqTypes.push({
                letter: String.fromCharCode(65 + (seqTypes.length % 26)),
                tpl: { code: m.code || '', name: m.name || '', batch: m.batch || '', project: m.project || '' },
                thick: parsePlateThicknessMm(m.name),
                total: 0,
                zmmEnforced: st.enforced,
                zmmTotal: st.zmmTotal,
                otherBaysQty: st.allocatedOtherBays,
                maxAllowed,
                isFreeAdd: true,
                isBlock: false,
                blockQty: 0,
                color: W3D_TIER_COLORS[seqTypes.length % W3D_TIER_COLORS.length]
            });
        }
        renderSeqEditor();
    }

    function seqMaxForType(tp) {
        if (!tp) return 0;
        if (tp.zmmEnforced) return tp.maxAllowed;
        return tp.isFreeAdd ? Infinity : tp.total;
    }

    function renderSeqEditor() {
        const body = document.getElementById('seqEditorBody');
        if (!body) return;
        const fixedMissing = seqTypes.reduce((s, t, i) => {
            if (t.isFreeAdd) return s;
            const target = t.zmmEnforced ? Math.min(t.total, t.maxAllowed) : t.total;
            return s + Math.max(0, target - seqUsed(i));
        }, 0);
        const placed = seqRuns.reduce((s, r) => s + r.n, 0);

        const palette = seqTypes.length === 0
            ? `<div class="text-center text-secondary py-3 small border border-secondary border-opacity-25 rounded-3">Ô đang trống. Chọn 1 hoặc nhiều loại thép tấm ở ô <b>Thêm loại thép (ZMM07)</b> bên trên để tạo các mã <b>A, B, C...</b> rồi bấm <b>+1 / +5 / + Hết</b> hoặc gõ nhanh <b>A1 B1 A5</b>!</div>`
            : seqTypes.map((t, i) => {
                const used = seqUsed(i);
                const cap = seqMaxForType(t);
                const rem = cap === Infinity ? Infinity : (cap - used);
                const isOverZmm = t.zmmEnforced && used > t.maxAllowed;
                const dis = rem <= 0 ? 'disabled' : '';
                const badgeHtml = isOverZmm
                    ? `<span class="badge bg-danger">Vượt ZMM07 (${used}/${t.maxAllowed})</span>`
                    : (t.zmmEnforced
                        ? `<span class="badge ${rem > 0 ? 'bg-warning text-dark' : 'bg-success'}">${used}/${t.maxAllowed} · Còn ${Math.max(0, rem)}</span>`
                        : `<span class="badge bg-info text-dark">Đã xếp ${used} tờ</span>`);
                const zmmSub = t.zmmEnforced
                    ? `<div style="font-size:0.71rem; color:#7dd3fc; font-weight:600;">ZMM07: <b class="text-white">${fmt(t.zmmTotal)}</b> · Ô khác: <b class="text-white">${fmt(t.otherBaysQty)}</b> · Tối đa ô này: <b style="color:#fde047;">${t.maxAllowed}</b></div>`
                    : '';
                const btn3 = cap === Infinity
                    ? `<button type="button" class="btn btn-sm btn-warning text-dark fw-bold flex-fill" onclick="Warehouse3D.seqAdd(${i},10)">+10</button>`
                    : `<button type="button" class="btn btn-sm btn-warning text-dark fw-bold flex-fill" ${dis} onclick="Warehouse3D.seqAdd(${i},-1)">+ Hết (${Math.max(0, rem)})</button>`;
                return `<div class="seq-type ${rem <= 0 && !isOverZmm ? 'is-done' : ''}" style="--seg:${t.color}; background:#1e293b; border-color:rgba(148,163,184,0.38);">
                    <div class="d-flex align-items-center gap-2">
                        <span class="seq-letter">${t.letter}</span>
                        <div class="flex-grow-1 min-w-0">
                            <div class="fw-bold text-white text-truncate d-flex align-items-center gap-1" style="font-size:0.84rem;">
                                <span>${t.thick}mm · ${escapeHtml(t.tpl.code)}</span>
                                ${t.tpl.project ? `<span class="w3d-proj-tag text-truncate" style="max-width:145px;" title="${escapeHtml(t.tpl.project)}">${escapeHtml(t.tpl.project)}</span>` : ''}
                            </div>
                            <div class="text-truncate" style="font-size:0.74rem; color:#e2e8f0; font-weight:600;" title="${escapeHtml(t.tpl.name)}${t.tpl.project ? ` [${escapeHtml(t.tpl.project)}]` : ''} (${escapeHtml(t.tpl.batch || '-')})">${escapeHtml(t.tpl.name)} · <span style="color:#fde047;">Lô ${escapeHtml(t.tpl.batch || '-')}</span></div>
                            ${zmmSub}
                        </div>
                        ${badgeHtml}
                    </div>
                    <div class="d-flex align-items-center gap-1 mt-2">
                        <button type="button" class="btn btn-sm btn-light text-dark fw-bold px-2" ${dis} onclick="Warehouse3D.seqAdd(${i},1)">+1</button>
                        <button type="button" class="btn btn-sm btn-light text-dark fw-bold px-2" ${dis} onclick="Warehouse3D.seqAdd(${i},5)">+5</button>
                        ${btn3}
                        <input type="number" id="seqCustomQty_${i}" class="form-control form-control-sm text-center fw-bold px-1" style="width:58px; background:#ffffff; color:#0f172a; border:1.5px solid #94a3b8;" min="1" ${cap !== Infinity ? `max="${Math.max(1, rem)}"` : ''} placeholder="SL" ${dis} onkeydown="if(event.key==='Enter'){Warehouse3D.seqAddCustom(${i});}">
                        <button type="button" class="btn btn-sm btn-success px-2 fw-bold" ${dis} onclick="Warehouse3D.seqAddCustom(${i})" title="Xếp đúng số lượng vừa gõ">Xếp</button>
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
            ? `<div class="text-center text-secondary py-4 small">Chưa xếp tờ nào. Chọn loại thép ở bên trái rồi bấm <b>+1 / +5 / + Hết</b> để xếp từ ĐÁY lên, hoặc gõ nhanh <b>A1 B1 A5</b> bên dưới.</div>`
            : [...runsWithStt].reverse().map(({ r, idx, a, b }) => {
                const t = seqTypes[r.t];
                const rng = a === b ? `STT #${a}` : `STT #${a} → #${b}`;
                const tag = a === 1 ? '<span class="badge bg-warning text-dark ms-1">ĐÁY</span>' : (b === placed ? '<span class="badge bg-success ms-1">ĐỈNH</span>' : '');
                const plusDis = seqUsed(r.t) >= seqMaxForType(t) ? 'disabled' : '';
                return `<div class="seq-run" style="--seg:${t.color}">
                    <span class="seq-letter sm">${t.letter}</span>
                    <div class="flex-grow-1 min-w-0">
                        <div class="text-white fw-bold d-flex align-items-center flex-wrap gap-1" style="font-size:0.78rem;">
                            <span>${rng}${tag}</span>
                            ${t.tpl.project ? `<span class="w3d-proj-tag text-truncate" style="max-width:165px;" title="${escapeHtml(t.tpl.project)}">${escapeHtml(t.tpl.project)}</span>` : ''}
                        </div>
                        <div class="text-truncate" style="font-size:0.73rem; color:#e2e8f0;" title="${escapeHtml(t.tpl.name)} (${escapeHtml(t.tpl.batch || '-')})">${t.thick}mm · ${escapeHtml(t.tpl.code)} · ${escapeHtml(t.tpl.name)} <span style="color:#fde047;">(${escapeHtml(t.tpl.batch || '-')})</span></div>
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

        // Ô cảnh báo chi tiết các loại thép đang nhập vượt tồn ZMM07 trong modal STT nhanh
        const overItems = seqTypes.map((t, i) => {
            const used = seqUsed(i);
            const over = (t.zmmEnforced && used > t.maxAllowed) ? (used - t.maxAllowed) : 0;
            return { t, used, over };
        }).filter(x => x.over > 0);
        const seqOverAlertHtml = overItems.length > 0
            ? `<div id="seqZmmOverAlert" class="alert alert-danger py-2 px-3 mb-3 small">
                <div class="fw-bold mb-1"><i class="fa-solid fa-triangle-exclamation me-1"></i>CẢNH BÁO VƯỢT SỐ LƯỢNG TỒN ZMM07 (${overItems.length} loại thép):</div>
                ${overItems.map(({ t, used, over }) => `<div class="d-flex justify-content-between align-items-center flex-wrap gap-1 border-top border-danger border-opacity-25 pt-1 mt-1">
                    <span><b>${escapeHtml(t.tpl.code)}</b> · ${escapeHtml(t.tpl.name)} <small>(${escapeHtml(t.tpl.batch || '-')}${t.tpl.project ? ` · ${escapeHtml(t.tpl.project)}` : ''})</small></span>
                    <span>ZMM07: <b>${fmt(t.zmmTotal)}</b> · Đang xếp ô này: <b>${used}</b> (Ô khác: ${fmt(t.otherBaysQty)}) · <span class="badge bg-danger">Lệch vượt: +${over} tờ</span></span>
                </div>`).join('')}
               </div>`
            : '';

        body.innerHTML = `${seqOverAlertHtml}<div class="row g-3">
            <div class="col-lg-5">
                <div class="d-flex justify-content-between align-items-center mb-1">
                    <div class="seq-panel-title m-0"><i class="fa-solid fa-magnifying-glass text-warning me-1"></i>Tìm thép &amp; bấm 1 chạm chọn Lô</div>
                    <label class="form-check-label small text-info d-flex align-items-center gap-1" style="font-size:0.7rem;cursor:pointer;">
                        <input type="checkbox" class="form-check-input m-0" ${seqOnlyAvail ? 'checked' : ''} onchange="Warehouse3D.seqToggleOnlyAvail(this.checked)"> Còn tồn ZMM07
                    </label>
                </div>
                <div class="row g-1 mb-2">
                    <div class="col-7">
                        <div class="input-group input-group-sm">
                            <span class="input-group-text px-2" style="background:#fff7ed; border-color:#fdba74; color:#ea580c;"><i class="fa-solid fa-search"></i></span>
                            <input type="text" id="seqSmartSearch" class="form-control fw-bold" style="background:#ffffff; color:#0f172a; border-color:#fdba74;" value="${escapeHtml(seqSearchQuery)}" placeholder="Mã VT, 12mm, dự án..." oninput="Warehouse3D.seqOnSearchInput(this.value)">
                        </div>
                    </div>
                    <div class="col-5">
                        <div class="input-group input-group-sm">
                            <span class="input-group-text px-2" style="background:#eff6ff; border-color:#93c5fd; color:#2563eb;"><i class="fa-solid fa-tag"></i></span>
                            <input type="text" id="seqBatchSearch" class="form-control fw-bold" style="background:#ffffff; color:#1d4ed8; border-color:#93c5fd;" value="${escapeHtml(seqBatchQuery)}" placeholder="Tìm lô (2X12)..." oninput="Warehouse3D.seqOnBatchSearchInput(this.value)">
                        </div>
                    </div>
                </div>
                <div id="seqSearchResults" class="mb-3 p-1 rounded-2" style="max-height:225px; overflow-y:auto; background:rgba(255,255,255,0.06);"></div>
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

        renderSeqSearchResults();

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
        const cap = seqMaxForType(tp);
        const rem = cap === Infinity ? Infinity : Math.max(0, cap - seqUsed(t));
        const add = cap === Infinity
            ? (n < 0 ? 10 : n)
            : (n < 0 ? rem : Math.min(n, rem));
        if (add <= 0) {
            if (tp.zmmEnforced) showAppToast(`Đã đạt trần tồn ZMM07 (${tp.maxAllowed} tờ) cho mã ${tp.tpl.code}!`, 'warning');
            return;
        }
        seqRuns.push({ t, n: add });
        seqMerge();
        renderSeqEditor();
    }

    function seqRunAdjust(idx, d) {
        const r = seqRuns[idx];
        if (!r) return;
        const tp = seqTypes[r.t];
        if (d > 0 && seqUsed(r.t) >= seqMaxForType(tp)) {
            if (tp.zmmEnforced) showAppToast(`Không thể tăng thêm — đã đạt trần tồn ZMM07 (${tp.maxAllowed} tờ)!`, 'warning');
            return;
        }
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
            const target = t.zmmEnforced ? Math.min(t.total, t.maxAllowed) : t.total;
            const rem = target - seqUsed(i);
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
                t = seqTypes.findIndex((s, i) => s.thick === th && used[i] < seqMaxForType(s));
                if (t === -1) t = seqTypes.findIndex(s => s.thick === th);
            }
            if (t === -1) { errors.push(tok); return; }
            const cap = seqMaxForType(seqTypes[t]);
            const can = cap === Infinity ? n : Math.min(n, Math.max(0, cap - used[t]));
            if (can <= 0) { errors.push(`${tok} (vượt tồn ZMM07)`); return; }
            used[t] += can;
            newRuns.push({ t, n: can });
        });
        seqRuns = newRuns;
        seqMerge();
        renderSeqEditor();
        if (errors.length) showAppToast('Không hiểu / vượt tồn ZMM07: ' + errors.join(', '), 'warning');
    }

    async function seqSave() {
        const rec = bayRecords.get(seqBayId);
        if (!rec) return;
        // Kiểm tra cứng lần cuối: không cho lưu nếu bất kỳ loại thép nào vượt tồn kho ZMM07
        for (let i = 0; i < seqTypes.length; i++) {
            const t = seqTypes[i];
            const used = seqUsed(i);
            if (t.zmmEnforced && used > t.maxAllowed) {
                showAppToast(`Vượt tồn ZMM07! Mã ${t.tpl.code} (${t.tpl.batch || '-'}) chỉ được xếp tối đa ${t.maxAllowed} tờ tại ô này (đang xếp ${used} tờ).`, 'danger');
                return;
            }
        }
        const fixedMissing = seqTypes.reduce((s, t, i) => {
            if (t.isFreeAdd) return s;
            const target = t.zmmEnforced ? Math.min(t.total, t.maxAllowed) : t.total;
            return s + Math.max(0, target - seqUsed(i));
        }, 0);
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

    function openColorCodeModal() {
        let overlay = document.getElementById('w3dColorCodeLightbox');
        if (!overlay) {
            overlay = document.createElement('div');
            overlay.id = 'w3dColorCodeLightbox';
            overlay.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(15,23,42,0.88);backdrop-filter:blur(6px);display:flex;flex-direction:column;align-items:center;justify-content:center;padding:18px;cursor:zoom-out;';
            overlay.innerHTML = `
                <div style="display:flex;align-items:center;justify-content:space-between;width:min(92vw,760px);margin-bottom:10px;color:#fff;" onclick="event.stopPropagation()">
                    <div style="font-weight:800;font-size:0.98rem;display:flex;align-items:center;gap:8px;">
                        <i class="fa-solid fa-palette text-warning"></i>
                        <span>QUY ƯỚC MÃ MÀU MÁC THÉP THEO DDC</span>
                    </div>
                    <button type="button" id="w3dCloseColorBoardBtn" style="border:none;background:rgba(255,255,255,0.16);color:#fff;width:36px;height:36px;border-radius:10px;font-size:1.1rem;cursor:pointer;" title="Đóng (ESC)">
                        <i class="fa-solid fa-xmark"></i>
                    </button>
                </div>
                <div style="max-width:94vw;max-height:86vh;overflow:auto;border-radius:12px;box-shadow:0 24px 60px rgba(0,0,0,0.55);background:#fff;padding:6px;cursor:default;" onclick="event.stopPropagation()">
                    <img id="w3dColorBoardFullImg" src="image/BangMaMau01.png" alt="Quy ước mã màu mác thép theo DDC" style="display:block;max-width:100%;max-height:83vh;width:auto;height:auto;border-radius:8px;object-fit:contain;">
                </div>
            `;
            overlay.addEventListener('click', () => { overlay.style.display = 'none'; });
            document.body.appendChild(overlay);
            const closeBtn = document.getElementById('w3dCloseColorBoardBtn');
            if (closeBtn) closeBtn.addEventListener('click', () => { overlay.style.display = 'none'; });
            document.addEventListener('keydown', (ev) => {
                if (ev.key === 'Escape' && overlay.style.display !== 'none') overlay.style.display = 'none';
            });
        }
        overlay.style.display = 'flex';
    }

    function bindEvents() {
        const dom = renderer.domElement;
        const tooltip = document.getElementById('warehouse3dTooltip');

        dom.addEventListener('pointerdown', (e) => { pointerDownPos = { x: e.clientX, y: e.clientY }; camLerp = null; });
        dom.addEventListener('pointerup', (e) => {
            if (Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y) < 6) {
                const hit = pickHitAt(e.clientX, e.clientY);
                if (hit && hit.object && hit.object.userData && hit.object.userData.isColorCodeBoard) {
                    openColorCodeModal();
                    return;
                }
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
            if (hit && hit.object && hit.object.userData && hit.object.userData.isColorCodeBoard) {
                if (hoveredBayId !== null) { hoveredBayId = null; applyXrayStyle(); }
                dom.style.cursor = 'pointer';
                if (tooltip) {
                    const rect = containerEl.getBoundingClientRect();
                    tooltip.style.display = 'block';
                    tooltip.style.left = Math.min(rect.width - 245, Math.max(8, e.clientX - rect.left + 14)) + 'px';
                    tooltip.style.top = Math.max(8, e.clientY - rect.top - 12) + 'px';
                    tooltip.innerHTML = `<div class="fw-bold text-warning"><i class="fa-solid fa-palette me-1"></i>Bảng Quy Ước Mã Màu DDC</div><div style="font-size:0.75rem;color:#e2e8f0;">Bấm vào để xem ảnh chi tiết (A3)</div>`;
                }
                return;
            }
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
        openSeqEditor, seqOnSearchInput, seqOnBatchSearchInput, seqToggleOnlyAvail, seqAddCustom, seqPickMaster, seqAdd, seqRunAdjust, seqRunRemove, seqRunMove, seqClear, seqFillRest, seqApplyText, seqSave,
        openAddModal, openEditModal, openMoveModal, onMasterItemPicked, onBayAllocQtyInput, openZmmDiffModal, submitBayAllocation, deleteItemFromBay
    };
})();
