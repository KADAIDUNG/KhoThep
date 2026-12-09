// Cấu hình ứng dụng Báo Cáo Nhập Xuất & Tồn Kho Thép
window.APP_CONFIG = {
    // Dán URL Web App Apps Script vào đây (hoặc cấu hình trực tiếp trên giao diện ở góc dưới Sidebar)
    // Ví dụ: "https://script.google.com/macros/s/AKfycb.../exec"
    DEFAULT_API_URL: "https://script.google.com/macros/s/AKfycbw47eHCPJdlsGhkRhiAD9Ai6rYVSh1NtiRtvokd7hbkTc0Rt96np2Pp4aAMYQfhg765JA/exec",
    SPREADSHEET_ID: "17qHm5WkscBofYR3y0k1lqn-NK-7GYO3y_gBMD-wrEwc",
    CORRECT_PASSWORD: "777",
    PAGE_SIZE: 200,
    DEBOUNCE_MS: 160,
    CACHE_DB_NAME: "SteelDashboardCacheDB",
    CACHE_STORE_NAME: "datasets",
    CACHE_KEY: "steel_data_v1"
};

function getApiUrl() {
    const saved = localStorage.getItem("STEEL_APP_API_URL");
    if (saved !== null) return saved.trim();
    return (window.APP_CONFIG.DEFAULT_API_URL || "").trim();
}

function setApiUrl(url) {
    localStorage.setItem("STEEL_APP_API_URL", (url || "").trim());
}
