// wannaApp/shared/config.js
// ไฟล์ตั้งค่ากลาง มาตรฐานตัวแปร และระบบตรวจสอบเวอร์ชันของ Wanna Garden Resort

const WG_CONFIG = {
    APP_VERSION: 'V2.0.0.1',
    SYNC_INTERVAL_MS: 20000,
    UPDATE_CHECK_URL: 'https://raw.githubusercontent.com/candynet2002/wanna-garden-booking/refs/heads/main/version.json',

    // URL จากการ Deploy Google Apps Script (Web App)
    GOOGLE_SCRIPT_URL: 'https://script.google.com/macros/s/AKfycbysGAQe-NxkyRc1TwjfAmSnaJ6a9rCbx_R_6QQBLZ7SqiqrLBfOAF22vmsUZEhugVXZSw/exec',

    // ค่าเริ่มต้นของรีสอร์ท (จะถูกอัปเดตทับเมื่อดึงข้อมูลจาก Cloud สำเร็จ)
    DEFAULT_SETTINGS: {
        resort_name: 'Wanna Garden Resort',
        resort_name_th: 'วรรณา การ์เด้น รีสอร์ท',
        address: '',
        phone: '',
        tax_id: '',
        logo_app: '',
        logo_document: '',
        bank_name: 'กรุงไทย (KTB)',
        bank_account_name: '',
        bank_account_number: '',
        bank_qr_image: '',
        line_channel_token: '',
        line_group_id: '',
        discount_max_room: 50,
        discount_max_bill: 200,
        rooms: [
            { id: 'VIP', name: 'VIP', zone: 'VIP', price: 750 },
            { id: 'A1', name: 'A1', zone: 'A', price: 550 },
            { id: 'A2', name: 'A2', zone: 'A', price: 550 },
            { id: 'A3', name: 'A3', zone: 'A', price: 550 },
            { id: 'V2', name: 'V2', zone: 'V', price: 550 },
            { id: 'V3', name: 'V3', zone: 'V', price: 550 },
            { id: 'V4', name: 'V4', zone: 'V', price: 550 },
            { id: 'V5', name: 'V5', zone: 'V', price: 550 },
            { id: 'D1', name: 'D1', zone: 'D', price: 450 },
            { id: 'D2', name: 'D2', zone: 'D', price: 450 },
            { id: 'D3', name: 'D3', zone: 'D', price: 450 },
            { id: 'D4', name: 'D4', zone: 'D', price: 450 },
            { id: 'D5', name: 'D5', zone: 'D', price: 450 }
        ],
        services: [
            { id: 'SRV_BED', name: 'ที่นอนเสริม', price: 150 },
            { id: 'SRV_ABF', name: 'อาหารเช้า', price: 100 }
        ]
    },

    // สิทธิ์ผู้ใช้งาน
    ROLES: {
        SYSADMIN: 'sysadmin',
        CEO: 'ceo',
        STAFF: 'staff'
    },

    // สถานะห้องพักมาตรฐาน
    ROOM_STATUS: {
        AVAILABLE: 'available',
        CHECKIN_TODAY: 'checkin_today',
        OCCUPIED: 'occupied',
        CHECKOUT_TODAY: 'checkout_today'
    },

    // สถานะการชำระเงินมาตรฐาน
    PAYMENT_STATUS: {
        PAID: 'paid',
        UNPAID: 'unpaid'
    },

    getSettings: function() {
        const saved = localStorage.getItem('wg_resort_settings');
        if (!saved) return JSON.parse(JSON.stringify(this.DEFAULT_SETTINGS));
        try {
            return Object.assign({}, this.DEFAULT_SETTINGS, JSON.parse(saved));
        } catch (e) {
            return JSON.parse(JSON.stringify(this.DEFAULT_SETTINGS));
        }
    },

    saveSettings: function(newSettings) {
        localStorage.setItem('wg_resort_settings', JSON.stringify(newSettings));
    },

    getLocalBackupFolder: function() {
        return localStorage.getItem('wg_local_backup_folder') || '';
    }
};

// ================= ระบบแสดงเวอร์ชันบนสุด & ตรวจสอบอัปเดตอัตโนมัติ =================
async function checkAppVersionAndBanner() {
    if (document.getElementById('wg-version-bar')) return;
    const currentVer = WG_CONFIG.APP_VERSION || 'V2.0.0.1';

    const topBanner = document.createElement('div');
    topBanner.id = 'wg-version-bar';
    topBanner.className = 'no-print';
    topBanner.style.cssText = 'position:fixed; top:0; left:0; right:0; width:100%; box-sizing:border-box; background:#0f172a; color:#e2e8f0; font-size:11.5px; padding:4px 14px; display:flex; justify-content:space-between; align-items:center; z-index:10002; font-family:"Prompt",sans-serif; border-bottom:1px solid rgba(255,255,255,0.1);';
    topBanner.innerHTML = `
        <span>🏨 Wn_stay_App <strong style="color:#38bdf8;">${currentVer}</strong> (เวอร์ชันอัปเดตล่าสุด)</span>
        <span id="wg-update-status" style="color:#4ade80; font-weight:500;">● ระบบเป็นปัจจุบัน</span>
    `;
    document.body.style.paddingTop = '26px';
    document.body.prepend(topBanner);

    if (!navigator.onLine || !WG_CONFIG.UPDATE_CHECK_URL) return;
    try {
        const res = await fetch(WG_CONFIG.UPDATE_CHECK_URL + '?t=' + Date.now());
        if (!res.ok) return;
        const data = await res.json();
        if (data.latest_version && data.latest_version !== currentVer) {
            topBanner.style.background = '#b45309';
            topBanner.style.color = '#ffffff';
            topBanner.innerHTML = `
                <span>⚠️ คุณกำลังใช้ <strong>${currentVer}</strong> — มีเวอร์ชันใหม่ <strong>${data.latest_version}</strong> (${data.release_notes || 'แก้ไขบั๊กและปรับปรุงระบบ'})</span>
                <a href="${data.download_url || '#'}" target="_blank" style="background:#ffffff; color:#b45309; padding:2px 10px; border-radius:6px; font-weight:700; text-decoration:none; margin-left:8px; white-space:nowrap;">อัปเดตเดี๋ยวนี้</a>
            `;
        }
    } catch (e) { /* ข้ามหากออฟไลน์หรือยังไม่ได้สร้างไฟล์ version.json */ }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', checkAppVersionAndBanner);
} else {
    checkAppVersionAndBanner();
}
// ================= แก้บั๊กพิมพ์ตัวหนังสือลงช่อง Input ไม่ได้ในทุกหน้า (Global Focus Fix) =================
(function enableGlobalInputFocusFix() {
    function forceFocusInput(el) {
        if (!el) return;
        const tag = el.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
            if (!el.disabled && !el.readOnly) {
                window.focus();
                setTimeout(() => {
                    if (document.activeElement !== el) {
                        el.focus();
                    }
                }, 15);
            }
        }
    }

    // 1. คืน Focus ทันทีที่เปิดหน้าเว็บหรือเปลี่ยนหน้าเสร็จ
    window.addEventListener('load', () => {
        window.focus();
        const firstInput = document.querySelector('input:not([type="hidden"]):not([disabled]):not([readonly])');
        if (firstInput) setTimeout(() => firstInput.focus(), 100);
    });

    // 2. คืน Focus ทุกครั้งที่คลิกหรือแตะลงบนช่องกรอกข้อมูลใดๆ
    document.addEventListener('mousedown', (e) => forceFocusInput(e.target), true);
    document.addEventListener('touchstart', (e) => forceFocusInput(e.target), { capture: true, passive: true });

    // 3. ป้องกันระบบ Auto-Sync 20 วินาที รีเฟรชหน้าจอทับขณะกำลังพิมพ์
    window.isUserTyping = function() {
        const active = document.activeElement;
        return active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.tagName === 'SELECT');
    };
})();
