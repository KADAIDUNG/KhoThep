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

    const BAY_W = 2.15;
    const BAY_D = 3.45;
    const GAP_X = 0.72;
    const GAP_Z = 0.55;
    const AISLE_W = 4.9;
    const ROWS = 13;

    const COL_X = [
        -(AISLE_W / 2) - BAY_W * 1.5 - GAP_X,
        -(AISLE_W / 2) - BAY_W * 0.5,
        +(AISLE_W / 2) + BAY_W * 0.5,
        +(AISLE_W / 2) + BAY_W * 1.5 + GAP_X
    ];

    function rowToZ(rowIdx) {
        const totalDepth = ROWS * BAY_D + (ROWS - 1) * GAP_Z;
        return -totalDepth / 2 + BAY_D / 2 + rowIdx * (BAY_D + GAP_Z);
    }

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
        tex.repeat.set(28, 28);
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
        tex.repeat.set(1, 10);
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

    function makeCorrugatedRoofMaps(hexColor) {
        const c = document.createElement('canvas'); c.width = 256; c.height = 256;
        const b = document.createElement('canvas'); b.width = 256; b.height = 256;
        const ctx = c.getContext('2d'), bctx = b.getContext('2d');
        ctx.fillStyle = hexColor; ctx.fillRect(0, 0, 256, 256);
        for (let x = 0; x < 256; x += 8) {
            ctx.fillStyle = 'rgba(0,0,0,0.22)'; ctx.fillRect(x, 0, 3, 256);
            ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(x + 3, 0, 2, 256);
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
            new THREE.SphereGeometry(165, 28, 18),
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

    function makeSignboardTexture(line1, line2) {
        const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 192;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#e7e5e4'; ctx.fillRect(0, 0, 512, 192);
        ctx.fillStyle = '#881b1b'; ctx.fillRect(0, 152, 512, 40);
        ctx.strokeStyle = '#991b1b'; ctx.lineWidth = 8; ctx.strokeRect(4, 4, 504, 184);
        ctx.fillStyle = '#881b1b'; ctx.font = 'bold 34px Segoe UI, Arial, sans-serif'; ctx.textAlign = 'center';
        ctx.fillText(line1, 256, 66);
        ctx.fillStyle = '#5c1414'; ctx.font = 'bold 29px Segoe UI, Arial, sans-serif';
        ctx.fillText(line2, 256, 116);
        const tex = new THREE.CanvasTexture(canvas); tex.encoding = THREE.sRGBEncoding;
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
        ctx.fillStyle = '#3b1106'; ctx.font = 'bold 42px Segoe UI, Arial, sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(text, 512, 66);
        const tex = new THREE.CanvasTexture(canvas); tex.encoding = THREE.sRGBEncoding;
        return tex;
    }

    // ==================== CẨU TRỤC 30T CHI TIẾT CÔNG NGHIỆP ====================
    function buildGantryCrane(zPos, railLeftX, railRightX, labelText, trolleyPhase) {
        const crane = new THREE.Group();
        crane.position.set(0, 0, zPos);

        const span = railRightX - railLeftX;
        const height = 10.6;
        const orangeMat = new THREE.MeshStandardMaterial({ color: 0xb84617, metalness: 0.55, roughness: 0.42 });
        const darkMat = new THREE.MeshStandardMaterial({ color: 0x22272e, metalness: 0.8, roughness: 0.35 });
        const hazardMat = new THREE.MeshStandardMaterial({ map: T.hazard, roughness: 0.55 });

        const beamSide = new THREE.MeshStandardMaterial({ map: makeCraneBeamTexture(labelText), metalness: 0.45, roughness: 0.46 });
        const mainBeam = new THREE.Mesh(
            new THREE.BoxGeometry(span + 2.8, 1.48, 1.15),
            [orangeMat, orangeMat, orangeMat, orangeMat, beamSide, beamSide]
        );
        mainBeam.position.set(0, height, 0);
        mainBeam.castShadow = true;
        crane.add(mainBeam);

        // Lan can đỉnh dầm
        const topRail = new THREE.Mesh(new THREE.BoxGeometry(span + 2.6, 0.07, 0.07), orangeMat);
        topRail.position.set(0, height + 1.32, -0.48);
        crane.add(topRail);

        // Chân chữ A + thanh giằng chéo X-bracing thật
        [railLeftX, railRightX].forEach(rx => {
            const bogie = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.56, 5.8), orangeMat);
            bogie.position.set(rx, 0.44, 0); bogie.castShadow = true; crane.add(bogie);

            const bumper = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.24, 5.88), hazardMat);
            bumper.position.set(rx, 0.22, 0); crane.add(bumper);

            [-1.9, 1.9].forEach(dz => {
                const legLen = Math.hypot(height - 0.5, dz);
                const leg = new THREE.Mesh(new THREE.BoxGeometry(0.4, legLen, 0.4), orangeMat);
                leg.position.set(rx, height / 2 + 0.2, dz / 2);
                leg.rotation.x = Math.atan2(dz, height - 0.5);
                leg.castShadow = true; crane.add(leg);
            });

            [0.28, 0.54, 0.78].forEach(ratio => {
                const wCross = (1 - ratio) * 3.6;
                const cross = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, wCross), orangeMat);
                cross.position.set(rx, height * ratio, 0); crane.add(cross);
            });
        });

        // Cabin điều khiển + mái dốc + kính phản chiếu
        const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.65, 1.75), darkMat);
        cabin.position.set(railLeftX + 1.35, height + 1.48, 0.2); cabin.castShadow = true; crane.add(cabin);

        const glass = new THREE.Mesh(
            new THREE.PlaneGeometry(1.45, 0.85),
            new THREE.MeshStandardMaterial({ color: 0x3b5266, metalness: 0.95, roughness: 0.08 })
        );
        glass.position.set(railLeftX + 1.35, height + 1.58, 1.09); crane.add(glass);

        const roof = new THREE.Mesh(new THREE.ConeGeometry(1.65, 0.72, 4), orangeMat);
        roof.rotation.y = Math.PI / 4;
        roof.position.set(railLeftX + 1.35, height + 2.58, 0.2); crane.add(roof);

        // Xe con + cáp + móc cẩu
        const trolleyGroup = new THREE.Group();
        trolleyGroup.position.set(0, height - 0.94, 0);
        const trolley = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.68, 1.5), darkMat);
        trolley.castShadow = true; trolleyGroup.add(trolley);

        [-0.22, 0.22].forEach(dx => {
            const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 4.2, 6), darkMat);
            cable.position.set(dx, -2.2, 0); trolleyGroup.add(cable);
        });
        const hookBlock = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.58, 0.34), hazardMat);
        hookBlock.position.set(0, -4.4, 0); hookBlock.castShadow = true; trolleyGroup.add(hookBlock);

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

    function buildLocationStockMap() {
        const map = new Map();
        const list = (typeof rawActualInvData !== 'undefined' && Array.isArray(rawActualInvData)) ? rawActualInvData : [];
        const pSelected = document.getElementById('projectFilter') ? document.getElementById('projectFilter').value : 'ALL';
        list.forEach(item => {
            if (pSelected !== 'ALL' && item.project !== pSelected) return;
            const locKey = normalizeLocKey(item.location);
            if (!locKey) return;
            if (!map.has(locKey)) map.set(locKey, []);
            map.get(locKey).push(item);
        });
        return map;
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

            scene = new THREE.Scene();
            scene.background = new THREE.Color(0x0b0f19);
            scene.fog = new THREE.FogExp2(0x0b0f19, 0.0055);

            const w = containerEl.clientWidth || 800;
            const h = containerEl.clientHeight || 540;
            camera = new THREE.PerspectiveCamera(42, w / h, 0.2, 340);
            camera.position.set(0, 15.2, 36.5);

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
            controls.maxPolarAngle = Math.PI / 2 - 0.04;
            controls.minDistance = 7;
            controls.maxDistance = 95;
            controls.target.set(0, 1.4, 0);

            const skyDome = createRealisticSkyDome();
            applySkyEnvReflections(skyDome);

            const hemi = new THREE.HemisphereLight(0xffffff, 0x334155, 1.05);
            scene.add(hemi);

            const sunLight = new THREE.DirectionalLight(0xffffff, 1.65);
            sunLight.position.set(28, 46, 26);
            sunLight.castShadow = true;
            sunLight.shadow.mapSize.width = 2048;
            sunLight.shadow.mapSize.height = 2048;
            sunLight.shadow.bias = -0.0004;
            sunLight.shadow.camera.near = 5;
            sunLight.shadow.camera.far = 140;
            sunLight.shadow.camera.left = -40;
            sunLight.shadow.camera.right = 40;
            sunLight.shadow.camera.top = 40;
            sunLight.shadow.camera.bottom = -40;
            scene.add(sunLight);

            // Đèn viền xanh lạnh hắt ngược làm nổi bật cạnh kim loại các chồng thép
            const rimLight = new THREE.DirectionalLight(0x7dd3fc, 0.75);
            rimLight.position.set(-28, 20, -24);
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
        const floorD = ROWS * BAY_D + (ROWS - 1) * GAP_Z + 11;
        const railLeftX = COL_X[0] - BAY_W / 2 - 1.15;
        const railRightX = COL_X[3] + BAY_W / 2 + 1.15;

        // Nền caro đen sang trọng
        const checkerFloor = new THREE.Mesh(
            new THREE.PlaneGeometry(240, 240),
            new THREE.MeshStandardMaterial({ map: T.checker, roughness: 0.82, metalness: 0.12 })
        );
        checkerFloor.rotation.x = -Math.PI / 2;
        checkerFloor.position.y = -0.02;
        checkerFloor.receiveShadow = true;
        scene.add(checkerFloor);

        // Đường đi nhựa xám ở giữa có vạch biên vàng + vạch tim đường đứt nét trắng
        const roadStrip = new THREE.Mesh(
            new THREE.PlaneGeometry(AISLE_W - 0.1, floorD + 2),
            new THREE.MeshStandardMaterial({ map: T.road, roughness: 0.9, metalness: 0.05 })
        );
        roadStrip.rotation.x = -Math.PI / 2;
        roadStrip.position.set(0, 0.01, 0);
        roadStrip.receiveShadow = true;
        scene.add(roadStrip);

        // Đường ray cẩu trục thép đen 2 bên bãi
        const railMat = new THREE.MeshStandardMaterial({ color: 0x2c3238, metalness: 0.9, roughness: 0.25 });
        [railLeftX, railRightX].forEach(rx => {
            const rail = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, floorD), railMat);
            rail.position.set(rx, 0.08, 0); rail.castShadow = true; scene.add(rail);
        });

        // 2 Cẩu trục 30T màu cam
        animatedTrolleys = [];
        scene.add(buildGantryCrane(8, railLeftX, railRightX, 'S A F E T Y   F I R S T   3 0 T', 0));
        scene.add(buildGantryCrane(-16, railLeftX, railRightX, 'S A F E T Y   F I R S T   3 0 T', 2.4));

        // Biển hiệu đầu bãi bên trái
        const signZ = floorD / 2 - 1.8;
        const signX = (COL_X[0] + COL_X[1]) / 2;
        const signBoard = new THREE.Mesh(
            new THREE.BoxGeometry(5.6, 2.15, 0.24),
            new THREE.MeshStandardMaterial({ map: makeSignboardTexture('TẬP ĐOÀN ĐẠI DŨNG', 'BÃI THÉP DDC SHIPYARD'), roughness: 0.35 })
        );
        signBoard.position.set(signX, 1.28, signZ); signBoard.castShadow = true; scene.add(signBoard);
    }

    function clearExistingBays() {
        bayRecords.forEach(rec => { if (rec.group) scene.remove(rec.group); });
        bayRecords.clear();
        bayMeshes = [];
    }

    function getHeatColor(totalQty) {
        if (totalQty >= 1000) return 0xdc2626;
        if (totalQty >= 200) return 0xd97706;
        return 0x059669;
    }

    function createSteelStackMesh(zone, totalQty, w, d) {
        const group = new THREE.Group();
        const heightNorm = Math.min(3.2, Math.max(0.45, Math.log10(totalQty + 1) * 0.92));

        // Thanh gỗ kê (dunnage) dưới chân kiện thép
        if (totalQty > 0 || zone === 'REMAIN') {
            const woodMat = new THREE.MeshStandardMaterial({ map: T.wood, roughness: 0.9 });
            [-d * 0.33, 0, d * 0.33].forEach(dz => {
                const sleeper = new THREE.Mesh(new THREE.BoxGeometry(w * 0.9, 0.14, 0.22), woodMat);
                sleeper.position.set(0, 0.1, dz); sleeper.castShadow = true; group.add(sleeper);
            });
        }

        if (zone === 'REMAIN') {
            const mat = new THREE.MeshStandardMaterial({ map: T.plate.map, bumpMap: T.plate.bump, bumpScale: 0.04, color: 0x4b5563, metalness: 0.85, roughness: 0.38 });
            const p1 = new THREE.Mesh(new THREE.BoxGeometry(w * 0.42, 0.68, d * 0.65), mat);
            p1.position.set(-w * 0.22, 0.52, 0); p1.castShadow = true; group.add(p1);
            const p2 = new THREE.Mesh(new THREE.BoxGeometry(w * 0.34, 0.44, d * 0.52), mat);
            p2.position.set(w * 0.22, 0.40, 0.12); p2.rotation.y = 0.14; p2.castShadow = true; group.add(p2);
            return group;
        }

        if (zone === 'TAM' || zone === 'HINH') {
            // Cả 4 dãy đều hiển thị chồng thép tấm ánh kim nổi bật + viền cạnh sắc nét
            const hasStock = totalQty > 0;
            const layers = hasStock ? Math.max(3, Math.min(9, Math.round(heightNorm * 2.8))) : 2;
            const stackH = hasStock ? heightNorm : 0.22;
            const plateH = stackH / layers;
            const accentHex = colorMode === 'heat'
                ? getHeatColor(totalQty)
                : (zone === 'HINH' ? 0x38bdf8 : 0x10b981);

            const plateMat = hasStock
                ? new THREE.MeshStandardMaterial({
                    map: colorMode === 'heat' ? null : T.plate.map,
                    bumpMap: colorMode === 'heat' ? null : T.plate.bump,
                    bumpScale: 0.03,
                    color: colorMode === 'heat' ? getHeatColor(totalQty) : 0xe2e8f0,
                    emissive: colorMode === 'heat' ? getHeatColor(totalQty) : 0x1e293b,
                    emissiveIntensity: colorMode === 'heat' ? 0.35 : 0.08,
                    metalness: colorMode === 'heat' ? 0.25 : 0.72,
                    roughness: colorMode === 'heat' ? 0.35 : 0.24,
                    transparent: colorMode === 'heat',
                    opacity: colorMode === 'heat' ? 0.78 : 1
                })
                : new THREE.MeshStandardMaterial({
                    color: 0x475569,
                    metalness: 0.35,
                    roughness: 0.65,
                    transparent: true,
                    opacity: 0.26
                });

            const edgeMat = new THREE.LineBasicMaterial({
                color: hasStock ? accentHex : 0x64748b,
                transparent: true,
                opacity: hasStock ? 0.72 : 0.28
            });

            for (let i = 0; i < layers; i++) {
                const shrink = 1 - (i % 2) * 0.02;
                const pw = w * 0.86 * shrink;
                const ph = plateH * 0.74; // Tạo khe hở tối nhẹ giữa từng tấm để nhìn rõ từng lớp thép
                const pd = d * 0.9 * shrink;
                const pGeo = new THREE.BoxGeometry(pw, ph, pd);
                const plate = new THREE.Mesh(pGeo, plateMat);
                plate.position.y = (hasStock ? 0.2 : 0.08) + plateH * (i + 0.5);
                plate.castShadow = hasStock;
                plate.receiveShadow = true;
                group.add(plate);

                // Viền sáng sắc nét ở tấm trên cùng & tấm đáy để kiện thép cực kỳ nổi bật trên nền đen
                if (hasStock && (i === layers - 1 || i === 0)) {
                    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(pGeo), edgeMat);
                    edges.position.copy(plate.position);
                    group.add(edges);
                }
            }

            // Thanh LED viền đế phát sáng nhẹ dưới chân ô có hàng
            if (hasStock) {
                const glowFrame = new THREE.Mesh(
                    new THREE.BoxGeometry(w + 0.06, 0.04, d + 0.06),
                    new THREE.MeshBasicMaterial({ color: accentHex, transparent: true, opacity: 0.75 })
                );
                glowFrame.position.y = 0.03;
                group.add(glowFrame);
            }
        }
        return group;
    }

    function addBay({ id, zone, label, x, z, w, d, items }) {
        const totalQty = items.reduce((s, it) => s + (parseFloat(it.qty) || 0), 0);
        const hasItems = items.length > 0 && totalQty > 0;
        const group = new THREE.Group();
        group.position.set(x, 0, z);

        // Nền ô tinh tế (khử màu nhựa hoạt hình: dùng tấm nền bê tông mỏng + viền phân khu)
        const baseH = zone === 'REMAIN' ? 0.12 : 0.05;
        const baseColor = zone === 'REMAIN' ? 0x14161a : 0x52565c;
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

        // Nhãn vị trí sắc nét ở mép trước ô
        const lblBg = zone === 'REMAIN' ? '#111827' : (hasItems ? '#1e293b' : '#475569');
        const lblFg = zone === 'REMAIN' ? '#facc15' : (hasItems ? '#f8fafc' : '#cbd5e1');
        const lblW = Math.min(w * 0.76, 2.2);
        const lblH = lblW * 0.44;
        const lblPlane = new THREE.Mesh(
            new THREE.PlaneGeometry(lblW, lblH),
            new THREE.MeshBasicMaterial({ map: makeLabelTexture(label, lblBg, lblFg) })
        );
        lblPlane.rotation.x = -Math.PI / 2;
        lblPlane.position.set(0, baseH + 0.015, d * 0.38);
        group.add(lblPlane);

        let stackGroup = null;
        let plateMeshes = [];
        if (hasItems || zone === 'REMAIN' || zone === 'TAM' || zone === 'HINH') {
            stackGroup = createSteelStackMesh(zone, hasItems ? totalQty : 0, w, d);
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

        // 4 cọc chặn thép hình khối vuông sơn vàng-đen, cao bằng nhau ở 4 góc mỗi ô
        if (zone === 'TAM' || zone === 'HINH') {
            const postH = 1.65;
            const pGeo = new THREE.BoxGeometry(0.14, postH, 0.14);
            const bandGeo = new THREE.BoxGeometry(0.155, 0.24, 0.155);
            const footGeo = new THREE.BoxGeometry(0.26, 0.06, 0.26);
            const yMat = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.35, metalness: 0.3 });
            const bMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.5, metalness: 0.4 });

            const cx = w / 2 - 0.09;
            const cz = d / 2 - 0.09;
            [[-cx, -cz], [cx, -cz], [-cx, cz], [cx, cz]].forEach(([px, pz]) => {
                const post = new THREE.Mesh(pGeo, yMat);
                post.position.set(px, postH / 2 + 0.04, pz);
                post.castShadow = true;
                group.add(post);

                const band = new THREE.Mesh(bandGeo, bMat);
                band.position.set(px, postH - 0.18, pz);
                group.add(band);

                const foot = new THREE.Mesh(footGeo, bMat);
                foot.position.set(px, 0.05, pz);
                group.add(foot);
            });
        }

        const rimGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(w + 0.14, (hasItems ? 2.4 : 0.5), d + 0.14));
        const rimMat = new THREE.LineBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0 });
        const rimMesh = new THREE.LineSegments(rimGeo, rimMat);
        rimMesh.position.y = (hasItems ? 1.2 : 0.25);
        group.add(rimMesh);

        const stackHeight = hasItems ? Math.min(3.2, Math.max(0.6, Math.log10(totalQty + 1) * 0.92)) + 0.3 : 0.6;
        scene.add(group);
        bayRecords.set(id, { id, zone, label, x, z, w, d, items, totalQty, stackHeight, group, baseMesh, stackGroup, plateMeshes, rimMesh });
    }

    function rebuildBays() {
        if (!scene) return;
        clearExistingBays();
        const stockMap = buildLocationStockMap();
        const usedKeys = new Set();
        const takeItems = (key) => { const k = normalizeLocKey(key); usedKeys.add(k); return stockMap.get(k) || []; };

        // 1. Ô ĐEN REMAIN ở hàng trên cùng bên trái (row 0)
        addBay({ id: 'REMAIN', zone: 'REMAIN', label: 'REMAIN', x: (COL_X[0] + COL_X[1]) / 2, z: rowToZ(0), w: BAY_W * 2 + GAP_X, d: BAY_D, items: [...takeItems('REMAIN')] });

        // 2. Đánh số TỪ DƯỚI LÊN (hàng dưới cùng đầu bãi = 1, tăng dần lên phía trên)
        for (let r = 1; r <= 12; r++) {
            const num = 13 - r; // r=12 -> 1 (dưới cùng), r=1 -> 12 (sát REMAIN)
            addBay({ id: `B-${num}`, zone: 'HINH', label: `B-${num}`, x: COL_X[0], z: rowToZ(r), w: BAY_W, d: BAY_D, items: takeItems(`B-${num}`) });
            addBay({ id: `B2-${num}`, zone: 'HINH', label: `B2-${num}`, x: COL_X[1], z: rowToZ(r), w: BAY_W, d: BAY_D, items: takeItems(`B2-${num}`) });
        }

        for (let r = 0; r < 13; r++) {
            const num = 13 - r; // r=12 -> 1 (dưới cùng), r=0 -> 13 (trên cùng ngang REMAIN)
            addBay({ id: `A1-${num}`, zone: 'TAM', label: `A1-${num}`, x: COL_X[2], z: rowToZ(r), w: BAY_W, d: BAY_D, items: takeItems(`A1-${num}`) });
            addBay({ id: `A2-${num}`, zone: 'TAM', label: `A2-${num}`, x: COL_X[3], z: rowToZ(r), w: BAY_W, d: BAY_D, items: takeItems(`A2-${num}`) });
        }

        otherZonesMap.clear();
        stockMap.forEach((items, key) => { if (!usedKeys.has(key)) otherZonesMap.set(key, items); });
        renderOtherZonesChips();

        let occupied = 0, totalLines = 0;
        bayRecords.forEach(rec => { if (rec.items.length > 0 && rec.totalQty > 0) occupied++; totalLines += rec.items.length; });
        otherZonesMap.forEach(items => { totalLines += items.length; });
        const badge = document.getElementById('w3dStatsBadge');
        if (badge) badge.textContent = `${occupied} / ${bayRecords.size - 1} ô có hàng`;
        const tel = document.getElementById('w3dTotalItemsTelemetry');
        if (tel) tel.textContent = `${totalLines} dòng tồn thực tế`;
        applyXrayStyle();
    }

    function renderOtherZonesChips() {
        const container = document.getElementById('w3dOtherZones');
        if (!container) return;
        if (otherZonesMap.size === 0) { container.innerHTML = '<span class="text-muted small">Không có bãi phụ nào khác.</span>'; return; }
        container.innerHTML = Array.from(otherZonesMap.keys()).sort().map(k => {
            const items = otherZonesMap.get(k);
            const sum = items.reduce((s, it) => s + (parseFloat(it.qty) || 0), 0);
            return `<button type="button" class="w3d-zone-chip" onclick="Warehouse3D.inspectExternalZone('${escapeJsStr(k)}', this)">${escapeHtml(k)} <span class="badge bg-secondary ms-1">${items.length}</span> <small class="opacity-75">(${fmt(sum)})</small></button>`;
        }).join('');
    }

    function inspectExternalZone(zoneKey, btnEl) {
        selectedBayId = null;
        document.querySelectorAll('.w3d-zone-chip').forEach(c => c.classList.remove('active'));
        if (btnEl) btnEl.classList.add('active');
        const items = otherZonesMap.get(zoneKey) || [];
        renderInspector({ id: zoneKey, zone: 'OTHER', label: zoneKey, items, totalQty: items.reduce((s, it) => s + (parseFloat(it.qty) || 0), 0) });
    }

    function closeInspector() {
        const insp = document.getElementById('warehouse3dInspector');
        if (insp) insp.style.display = 'none';
    }

    function renderInspector(rec) {
        activeInspectorLoc = rec.label;
        const insp = document.getElementById('warehouse3dInspector');
        if (insp) insp.style.display = 'flex';
        const zoneEl = document.getElementById('w3dBayZone');
        const titleEl = document.getElementById('w3dBayTitle');
        const totalEl = document.getElementById('w3dBayTotal');
        const bodyEl = document.getElementById('w3dBayBody');
        if (!bodyEl) return;

        const zoneLabels = {
            HINH: { txt: 'DÃY TRÁI (B / B2)', cls: 'bg-primary' },
            TAM: { txt: 'DÃY PHẢI (A1 / A2)', cls: 'bg-success' },
            REMAIN: { txt: 'KHU HÀNG REMAIN (Ô ĐEN)', cls: 'bg-dark text-warning border border-warning' },
            OTHER: { txt: 'BÃI / KHU VỰC PHỤ', cls: 'bg-secondary' }
        };
        const zInfo = zoneLabels[rec.zone] || zoneLabels.OTHER;
        zoneEl.className = `badge mb-1 ${zInfo.cls}`;
        zoneEl.textContent = zInfo.txt;
        titleEl.textContent = `Vị trí: ${rec.label}`;
        totalEl.textContent = fmt(rec.totalQty || 0);

        let html = '';
        if (rec.zone === 'REMAIN') {
            html += `<div class="alert alert-dark border border-warning border-opacity-50 rounded-3 small mb-3 text-light">
                <i class="fa-solid fa-boxes-stacked text-warning me-2"></i>Khu vực lưu trữ thép dư / tái sử dụng (<strong>Remain</strong>).
                <div class="mt-2"><a href="https://script.google.com/macros/s/AKfycbyW9fLwEXojWtdJ3foMZiaECAIE9uS_pZjNUHhiEPpUbkUxl2daHvAWaIi-1Ami-moE/exec" target="_blank" rel="noopener" class="btn btn-sm btn-warning fw-bold w-100"><i class="fa-solid fa-arrow-up-right-from-square me-1"></i> Mở Hệ Thống Quản Lý Remain</a></div>
            </div>`;
        }
        if (!rec.items || rec.items.length === 0) {
            html += `<div class="text-center text-secondary py-4"><i class="fa-regular fa-square fs-2 mb-2 d-block opacity-50"></i><div class="fw-bold text-light">Ô hiện đang trống</div><small>Bấm <strong>"+ Phân Bổ Thép Vào Ô Này"</strong> phía trên để xếp thép vào vị trí ${escapeHtml(rec.label)}.</small></div>`;
        } else {
            html += rec.items.map((it, idx) => {
                const isFound = focusedCode && String(it.code || '').trim().toUpperCase() === String(focusedCode).trim().toUpperCase();
                return `<div class="w3d-item-card ${isFound ? 'is-found' : ''}">
                    <div class="d-flex justify-content-between align-items-center mb-1">
                        <span class="badge ${isFound ? 'bg-warning text-dark' : 'bg-dark border border-secondary'}">${escapeHtml(it.code)}</span>
                        <span class="fw-bold text-warning fs-6">SL: ${fmt(it.qty)}</span>
                    </div>
                    <div class="fw-bold text-info small mb-1">${escapeHtml(it.name)}</div>
                    <div class="d-flex justify-content-between text-secondary mb-2" style="font-size: 0.76rem; color: #94a3b8 !important;">
                        <span><i class="fa-solid fa-tag me-1"></i>${escapeHtml(it.batch || '-')}</span>
                        <span class="text-truncate ms-2" title="${escapeHtml(it.project)}"><i class="fa-solid fa-building me-1"></i>${escapeHtml(it.project || '-')}</span>
                    </div>
                    <div class="d-flex gap-1 pt-1 border-top border-secondary border-opacity-25">
                        <button type="button" class="btn btn-outline-info btn-sm py-0 px-2 flex-fill" style="font-size:0.74rem;" onclick="Warehouse3D.openEditModal('${escapeJsStr(rec.label)}', ${idx})"><i class="fa-solid fa-pen me-1"></i>Sửa SL</button>
                        <button type="button" class="btn btn-outline-warning btn-sm py-0 px-2 flex-fill" style="font-size:0.74rem;" onclick="Warehouse3D.openMoveModal('${escapeJsStr(rec.label)}', ${idx})"><i class="fa-solid fa-right-left me-1"></i>Chuyển Ô</button>
                        <button type="button" class="btn btn-outline-danger btn-sm py-0 px-2" style="font-size:0.74rem;" title="Xóa khỏi ô" onclick="Warehouse3D.deleteItemFromBay('${escapeJsStr(rec.label)}', ${idx})"><i class="fa-solid fa-trash"></i></button>
                    </div>
                </div>`;
            }).join('');
        }
        bodyEl.innerHTML = html;
        const foundCard = bodyEl.querySelector('.w3d-item-card.is-found');
        if (foundCard) {
            setTimeout(() => foundCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 50);
        }
    }

    // ==================== PHÂN BỔ / SỬA / CHUYỂN Ô / XÓA THÉP TRÊN KHO 3D ====================
    function populateTargetLocSelect(selectedLoc) {
        const sel = document.getElementById('bayAllocTargetLoc');
        if (!sel) return;
        const locs = [];
        for (let i = 1; i <= 13; i++) locs.push(`A1-${i}`);
        for (let i = 1; i <= 13; i++) locs.push(`A2-${i}`);
        for (let i = 1; i <= 12; i++) locs.push(`B-${i}`);
        for (let i = 1; i <= 12; i++) locs.push(`B2-${i}`);
        locs.push('REMAIN');
        otherZonesMap.forEach((_, k) => { if (!locs.includes(k)) locs.push(k); });
        if (selectedLoc && !locs.includes(selectedLoc)) locs.unshift(selectedLoc);

        sel.innerHTML = locs.map(l => `<option value="${escapeHtml(l)}" ${l === selectedLoc ? 'selected' : ''}>${escapeHtml(l)}</option>`).join('');
    }

    function populateMasterSelect() {
        const sel = document.getElementById('bayAllocMasterSelect');
        if (!sel) return;
        const list = (typeof masterItemsData !== 'undefined' && Array.isArray(masterItemsData)) ? masterItemsData : [];
        let html = '<option value="">-- Gõ tìm Mã VT / Tên thép... --</option>';
        list.forEach((m, i) => {
            html += `<option value="${i}">${escapeHtml(m.code)} | ${escapeHtml(m.name)} (${escapeHtml(m.batch || '-')})</option>`;
        });
        sel.innerHTML = html;
        if (window.jQuery && $.fn.select2) {
            const $sel = $(sel);
            if ($sel.hasClass('select2-hidden-accessible')) $sel.select2('destroy');
            $sel.select2({ dropdownParent: $('#bayAllocateModal'), width: '100%' })
                .on('select2:select', function () { Warehouse3D.onMasterItemPicked(this.value); });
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
        document.getElementById('bayAllocMode').value = 'add';
        document.getElementById('bayAllocFromLoc').value = targetLoc;
        document.getElementById('bayAllocModalTitle').innerHTML = `<i class="fa-solid fa-plus-circle me-2"></i>Phân Bổ Thép Vào Ô ${escapeHtml(targetLoc)}`;
        document.getElementById('bayAllocPickerGroup').style.display = 'block';
        document.getElementById('bayAllocTargetLbl').textContent = 'Vị Trí Phân Bổ:';
        document.getElementById('bayAllocQtyLbl').textContent = 'Số Lượng Thêm:';

        ['bayAllocCode', 'bayAllocName', 'bayAllocBatch', 'bayAllocProject', 'bayAllocQty'].forEach(id => {
            const el = document.getElementById(id);
            el.value = '';
            el.readOnly = false;
        });

        populateMasterSelect();
        populateTargetLocSelect(targetLoc);
        bootstrap.Modal.getOrCreateInstance(document.getElementById('bayAllocateModal')).show();
    }

    function openEditModal(locLabel, itemIdx) {
        const items = getBayItemsByLabel(locLabel);
        const it = items[itemIdx];
        if (!it) return;
        document.getElementById('bayAllocMode').value = 'update';
        document.getElementById('bayAllocFromLoc').value = locLabel;
        document.getElementById('bayAllocModalTitle').innerHTML = `<i class="fa-solid fa-pen me-2"></i>Sửa Số Lượng Tại ${escapeHtml(locLabel)}`;
        document.getElementById('bayAllocPickerGroup').style.display = 'none';
        document.getElementById('bayAllocTargetLbl').textContent = 'Vị Trí Hiện Tại:';
        document.getElementById('bayAllocQtyLbl').textContent = 'Số Lượng Mới:';

        document.getElementById('bayAllocCode').value = it.code || '';
        document.getElementById('bayAllocName').value = it.name || '';
        document.getElementById('bayAllocBatch').value = it.batch || '';
        document.getElementById('bayAllocProject').value = it.project || '';
        document.getElementById('bayAllocQty').value = it.qty || 0;
        ['bayAllocCode', 'bayAllocName', 'bayAllocBatch', 'bayAllocProject'].forEach(id => { document.getElementById(id).readOnly = true; });

        populateTargetLocSelect(locLabel);
        bootstrap.Modal.getOrCreateInstance(document.getElementById('bayAllocateModal')).show();
    }

    function openMoveModal(locLabel, itemIdx) {
        const items = getBayItemsByLabel(locLabel);
        const it = items[itemIdx];
        if (!it) return;
        document.getElementById('bayAllocMode').value = 'move';
        document.getElementById('bayAllocFromLoc').value = locLabel;
        document.getElementById('bayAllocModalTitle').innerHTML = `<i class="fa-solid fa-right-left me-2"></i>Chuyển Thép Từ ${escapeHtml(locLabel)}`;
        document.getElementById('bayAllocPickerGroup').style.display = 'none';
        document.getElementById('bayAllocTargetLbl').textContent = 'Chuyển Sang Ô:';
        document.getElementById('bayAllocQtyLbl').textContent = `SL Chuyển (Tối đa ${fmt(it.qty)}):`;

        document.getElementById('bayAllocCode').value = it.code || '';
        document.getElementById('bayAllocName').value = it.name || '';
        document.getElementById('bayAllocBatch').value = it.batch || '';
        document.getElementById('bayAllocProject').value = it.project || '';
        document.getElementById('bayAllocQty').value = it.qty || 0;
        ['bayAllocCode', 'bayAllocName', 'bayAllocBatch', 'bayAllocProject'].forEach(id => { document.getElementById(id).readOnly = true; });

        populateTargetLocSelect(locLabel);
        bootstrap.Modal.getOrCreateInstance(document.getElementById('bayAllocateModal')).show();
    }

    async function applyActualInvChange(payload) {
        const norm = (v) => String(v || '').trim().toUpperCase();
        const findLocal = (loc, code, batch) => rawActualInvData.findIndex(r =>
            norm(r.location) === norm(loc) && norm(r.code) === norm(code) && norm(r.batch) === norm(batch)
        );

        const qty = parseFloat(payload.qty) || 0;
        if (payload.op === 'add') {
            const idx = findLocal(payload.toLoc, payload.code, payload.batch);
            if (idx !== -1) rawActualInvData[idx].qty = roundQty((parseFloat(rawActualInvData[idx].qty) || 0) + qty, 3);
            else rawActualInvData.push({ location: payload.toLoc, code: payload.code, name: payload.name, project: payload.project, batch: payload.batch, qty });
        } else if (payload.op === 'update') {
            const idx = findLocal(payload.fromLoc, payload.code, payload.batch);
            if (idx !== -1) rawActualInvData[idx].qty = qty;
        } else if (payload.op === 'delete') {
            const idx = findLocal(payload.fromLoc, payload.code, payload.batch);
            if (idx !== -1) rawActualInvData.splice(idx, 1);
        } else if (payload.op === 'move') {
            const srcIdx = findLocal(payload.fromLoc, payload.code, payload.batch);
            if (srcIdx !== -1) {
                const remain = roundQty(Math.max(0, (parseFloat(rawActualInvData[srcIdx].qty) || 0) - qty), 3);
                if (remain <= 0) rawActualInvData.splice(srcIdx, 1);
                else rawActualInvData[srcIdx].qty = remain;
            }
            const dstIdx = findLocal(payload.toLoc, payload.code, payload.batch);
            if (dstIdx !== -1) rawActualInvData[dstIdx].qty = roundQty((parseFloat(rawActualInvData[dstIdx].qty) || 0) + qty, 3);
            else rawActualInvData.push({ location: payload.toLoc, code: payload.code, name: payload.name, project: payload.project, batch: payload.batch, qty });
        }

        // Cập nhật ngay trên sơ đồ 3D + Inspector + Cache
        rebuildBays();
        const focusLoc = payload.op === 'move' ? payload.toLoc : (payload.toLoc || payload.fromLoc);
        if (bayRecords.has(focusLoc)) {
            selectBay(focusLoc);
            const rec = bayRecords.get(focusLoc);
            flyTo(rec.x + 7, 10, rec.z + 9, rec.x, 0.6, rec.z);
        } else if (otherZonesMap.has(normalizeLocKey(focusLoc))) {
            inspectExternalZone(normalizeLocKey(focusLoc), null);
        } else if (bayRecords.has(payload.fromLoc)) {
            selectBay(payload.fromLoc);
        }

        await persistCurrentDataToCache();
        try {
            const res = await SteelAPI.postAction('saveActualInvAction', { payload });
            showAppToast(res.mode === 'LIVE' ? 'Đã đồng bộ phân bổ lên Google Sheet!' : 'Đã cập nhật trên Kho 3D (lưu cục bộ)!', 'success');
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

        if (!code) { showAppToast('Vui lòng chọn hoặc nhập Mã Vật Tư!', 'warning'); return; }
        if (qty <= 0 && mode !== 'update') { showAppToast('Số lượng phải lớn hơn 0!', 'warning'); return; }
        if (mode === 'move' && normalizeLocKey(fromLoc) === normalizeLocKey(toLoc)) {
            showAppToast('Vị trí đích phải khác vị trí hiện tại!', 'warning'); return;
        }

        bootstrap.Modal.getInstance(document.getElementById('bayAllocateModal')).hide();
        await applyActualInvChange({ op: mode, fromLoc, toLoc, code, name, batch, project, qty });
    }

    async function deleteItemFromBay(locLabel, itemIdx) {
        const items = getBayItemsByLabel(locLabel);
        const it = items[itemIdx];
        if (!it) return;
        if (!confirm(`Xóa mã ${it.code} (${it.name}) khỏi vị trí ${locLabel}?`)) return;
        await applyActualInvChange({ op: 'delete', fromLoc: locLabel, code: it.code, name: it.name, batch: it.batch, project: it.project, qty: 0 });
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

        // Khung lồng wireframe vàng rực ôm trọn ô được focus
        const cageH = Math.max(1.8, rec.stackHeight + 0.3);
        const cage = new THREE.LineSegments(
            new THREE.EdgesGeometry(new THREE.BoxGeometry(rec.w + 0.22, cageH, rec.d + 0.22)),
            new THREE.LineBasicMaterial({ color: 0xfacc15 })
        );
        cage.position.y = cageH / 2;
        highlightGroup.add(cage);

        // Kim cương định vị (Octahedron) xoay + nhấp nhô phía trên chồng thép
        locatorPinBaseY = cageH + 1.15;
        locatorPin = new THREE.Mesh(
            new THREE.OctahedronGeometry(0.48, 0),
            new THREE.MeshStandardMaterial({ color: 0xfef08a, emissive: 0xf59e0b, emissiveIntensity: 0.85, roughness: 0.2, metalness: 0.4 })
        );
        locatorPin.position.y = locatorPinBaseY;
        highlightGroup.add(locatorPin);

        scene.add(highlightGroup);
    }

    function applyXrayStyle() {
        highlightedPlateMats = [];
        const isXrayActive = xrayMatchedBayIds.size > 0;
        const dimMat = isXrayActive ? new THREE.MeshStandardMaterial({
            color: 0x94a3b8,
            roughness: 0.7,
            metalness: 0.1,
            transparent: true,
            opacity: 0.15,
            depthWrite: false
        }) : null;

        bayRecords.forEach(rec => {
            const isMatched = xrayMatchedBayIds.has(rec.id);
            const isSel = rec.id === selectedBayId;
            const isHover = rec.id === hoveredBayId;

            if (rec.plateMeshes) {
                rec.plateMeshes.forEach(mesh => {
                    if (!isXrayActive) {
                        if (mesh.userData.origMat) mesh.material = mesh.userData.origMat;
                    } else if (isMatched) {
                        const hlMat = new THREE.MeshStandardMaterial({
                            color: 0xfff3b0,
                            emissive: 0xf59e0b,
                            emissiveIntensity: 0.55,
                            roughness: 0.25,
                            metalness: 0.35
                        });
                        mesh.material = hlMat;
                        highlightedPlateMats.push(hlMat);
                    } else {
                        mesh.material = dimMat;
                    }
                });
            }

            if (isSel || isMatched) {
                rec.rimMesh.material.color.setHex(0xfacc15);
                rec.rimMesh.material.opacity = 1;
            } else if (isHover) {
                rec.rimMesh.material.color.setHex(0xffffff);
                rec.rimMesh.material.opacity = 0.8;
            } else {
                rec.rimMesh.material.opacity = 0;
            }
        });
    }

    function selectBay(bayId) {
        selectedBayId = bayId;
        document.querySelectorAll('.w3d-zone-chip').forEach(c => c.classList.remove('active'));
        const rec = bayRecords.get(bayId);
        if (!rec) return;
        renderInspector(rec);
        applyXrayStyle();
    }

    function focusBayEntry(bayId, matchCode = null) {
        autoRotate = false;
        const rotBtn = document.getElementById('btn3dAutoRotate');
        if (rotBtn) rotBtn.classList.remove('active');

        const resBox = document.getElementById('hud3dSearchResults');
        if (resBox) resBox.style.display = 'none';

        focusedCode = matchCode;
        xrayMatchedBayIds = new Set([bayId]);

        const rec = bayRecords.get(bayId);
        if (rec) {
            selectedBayId = bayId;
            applyXrayStyle();
            spawnFocusPinOnBay(rec);
            renderInspector(rec);
            flyTo(rec.x + 7.5, 9.5, rec.z + 9.5, rec.x, Math.max(0.8, rec.stackHeight * 0.5), rec.z);
        } else if (otherZonesMap.has(normalizeLocKey(bayId))) {
            inspectExternalZone(normalizeLocKey(bayId), null);
        }
    }

    function setSearch(q) {
        searchQuery = q || '';
        const clearBtn = document.getElementById('hud3dSearchClear');
        const resBox = document.getElementById('hud3dSearchResults');
        const normQ = stripAccents(searchQuery).trim();

        if (clearBtn) clearBtn.style.display = normQ ? 'flex' : 'none';

        if (!normQ) {
            focusedCode = null;
            xrayMatchedBayIds.clear();
            clearHighlightPin();
            if (resBox) resBox.style.display = 'none';
            applyXrayStyle();
            return;
        }

        const hits = [];
        const matchedBays = new Set();

        bayRecords.forEach(rec => {
            if (stripAccents(rec.label).includes(normQ)) {
                matchedBays.add(rec.id);
                if (rec.items.length === 0) {
                    hits.push({ bayId: rec.id, code: rec.label, name: 'Vị trí trên kho (đang trống)', qty: 0, batch: '' });
                }
            }
            rec.items.forEach(it => {
                const hay = stripAccents(`${rec.label} ${it.code} ${it.name} ${it.batch} ${it.project}`);
                if (hay.includes(normQ)) {
                    matchedBays.add(rec.id);
                    hits.push({ bayId: rec.id, code: it.code, name: it.name, qty: it.qty, batch: it.batch });
                }
            });
        });

        xrayMatchedBayIds = matchedBays;
        applyXrayStyle();

        // Hiển thị dropdown kết quả tìm kiếm (tối đa 18 dòng)
        if (resBox) {
            if (hits.length === 0) {
                resBox.innerHTML = '<div class="text-center text-secondary small py-3">Không tìm thấy vật tư / vị trí phù hợp</div>';
            } else {
                resBox.innerHTML = hits.slice(0, 18).map(h => `
                    <div class="hud3d-hit-item" onclick="Warehouse3D.focusBayEntry('${escapeJsStr(h.bayId)}', '${escapeJsStr(h.code)}')">
                        <div class="d-flex justify-content-between align-items-center">
                            <span class="fw-bold text-warning small">${escapeHtml(h.code)} <span class="text-light fw-normal">· SL: ${fmt(h.qty)}</span></span>
                            <span class="badge bg-danger">${escapeHtml(h.bayId)}</span>
                        </div>
                        <div class="text-truncate text-light" style="font-size:0.75rem;">${escapeHtml(h.name)} ${h.batch ? `(${escapeHtml(h.batch)})` : ''}</div>
                    </div>
                `).join('');
            }
            resBox.style.display = 'block';
        }

        // Nếu chỉ khớp đúng 1 ô duy nhất -> X-Ray + Focus ngay lập tức!
        if (matchedBays.size === 1) {
            const onlyBay = Array.from(matchedBays)[0];
            const rec = bayRecords.get(onlyBay);
            if (rec) {
                spawnFocusPinOnBay(rec);
                flyTo(rec.x + 7.5, 9.5, rec.z + 9.5, rec.x, Math.max(0.8, rec.stackHeight * 0.5), rec.z);
            }
        } else {
            clearHighlightPin();
        }
    }

    function clearSearch() {
        const input = document.getElementById('search3D');
        if (input) input.value = '';
        setSearch('');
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
        if (preset === 'iso') flyTo(0, 15.2, 36.5, 0, 1.4, 0);
        else if (preset === 'top') flyTo(0, 62, 0.01, 0, 0, 0);
        else if (preset === 'left') flyTo(-19, 17, 22, (COL_X[0] + COL_X[1]) / 2, 1, 2);
        else if (preset === 'right') flyTo(19, 17, 22, (COL_X[2] + COL_X[3]) / 2, 1, 2);
        else if (preset === 'remain') {
            const rx = (COL_X[0] + COL_X[1]) / 2;
            const rz = rowToZ(0);
            flyTo(rx + 9, 11, rz + 11, rx, 0.5, rz);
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

    function pickBayAt(clientX, clientY) {
        if (!renderer || !camera || !raycaster) return null;
        const rect = renderer.domElement.getBoundingClientRect();
        pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
        pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(pointer, camera);
        const hits = raycaster.intersectObjects(bayMeshes, false);
        return hits.length > 0 ? (hits[0].object.userData.bayId || null) : null;
    }

    function bindEvents() {
        const dom = renderer.domElement;
        const tooltip = document.getElementById('warehouse3dTooltip');

        dom.addEventListener('pointerdown', (e) => { pointerDownPos = { x: e.clientX, y: e.clientY }; camLerp = null; });
        dom.addEventListener('pointerup', (e) => {
            if (Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y) < 6) {
                const hitId = pickBayAt(e.clientX, e.clientY);
                if (hitId) selectBay(hitId);
            }
        });
        dom.addEventListener('pointermove', (e) => {
            if (e.pointerType === 'touch') return;
            const hitId = pickBayAt(e.clientX, e.clientY);
            if (hitId !== hoveredBayId) { hoveredBayId = hitId; applyXrayStyle(); }
            if (hitId && tooltip) {
                const rec = bayRecords.get(hitId);
                const rect = containerEl.getBoundingClientRect();
                tooltip.style.display = 'block';
                tooltip.style.left = Math.min(rect.width - 210, Math.max(8, e.clientX - rect.left + 14)) + 'px';
                tooltip.style.top = Math.max(8, e.clientY - rect.top - 12) + 'px';
                tooltip.innerHTML = `<div class="fw-bold text-warning">${escapeHtml(rec.label)}</div>
                    <div>${rec.zone === 'REMAIN' ? 'Khu Remain' : (rec.zone === 'TAM' ? 'Thép Tấm' : 'Thép Hình')}</div>
                    <div><strong>${rec.items.length}</strong> mã · Tổng: <strong class="text-info">${fmt(rec.totalQty)}</strong></div>`;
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

        // Hiệu ứng xoay + nhấp nhô kim cương định vị & nhịp sáng X-Ray Focus
        if (locatorPin) {
            locatorPin.position.y = locatorPinBaseY + Math.sin(elapsed * 4.5) * 0.22;
            locatorPin.rotation.y = elapsed * 2.4;
        }
        if (highlightedPlateMats.length > 0) {
            const pulse = 0.48 + Math.sin(elapsed * 5.5) * 0.28;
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

        controls.update();
        renderer.render(scene, camera);
    }

    function startLoop() { if (isRunning) return; isRunning = true; animate(); }
    function pause() { isRunning = false; if (animFrameId) { cancelAnimationFrame(animFrameId); animFrameId = null; } }

    return {
        open() { init(); setTimeout(() => resize(), 60); },
        refresh() { if (isInitialized) rebuildBays(); },
        pause, setCamera, setColorMode, setSearch, clearSearch, focusBayEntry, selectBay, inspectExternalZone,
        closeInspector, toggleAutoRotate, toggleHeatmap, toggleFullscreen,
        openAddModal, openEditModal, openMoveModal, onMasterItemPicked, submitBayAllocation, deleteItemFromBay
    };
})();
