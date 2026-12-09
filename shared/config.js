// wannaApp/shared/config.js
// ตัวแปรตั้งค่ามาตรฐานกลาง (รองรับฐานข้อมูล 2 ทาง + LINE Bot + ชื่อ 2 ภาษา)

const WG_CONFIG = {
    // 1. การเชื่อมต่อส่วนกลาง (Google Drive: wannagarden2002@gmail.com)
    GOOGLE_SCRIPT_URL: 'https://script.google.com/macros/s/AKfycbwPdMGB8-CTwte38a-jVXsOWLD5BhkYbmxPaKw5juMgbKH_g6aY-0_AN-PaB9Y-t4hyrw/exec',
    SYNC_INTERVAL_MS: 30000, // ซิงค์ 2 ทางอัตโนมัติทุก 30 วินาที

    // 2. คีย์สำหรับเก็บการตั้งค่าและโฟลเดอร์ฐานข้อมูลในเครื่อง
    SETTINGS_STORAGE_KEY: 'wg_system_settings',
    LOCAL_BACKUP_PATH_KEY: 'wg_local_backup_folder',

    // 3. ค่าเริ่มต้นเมื่อเปิดระบบครั้งแรก
    DEFAULT_SETTINGS: {
        resort_name: 'Wanna Garden Resort',      // ชื่อภาษาอังกฤษ (หัวโปรแกรม & แอปออนไลน์)
        resort_name_th: 'วรรณา การ์เด้น รีสอร์ท', // ชื่อภาษาไทย (หัวบิล & รายงาน)
        address: '',
        phone: '',
        tax_id: '',
        bank_name: '',
        bank_account_name: '',
        bank_account_number: '',
        bank_qr_image: '',                       // รูป QR Code รับโอนเงิน
        logo_app: '',                            // โลโก้หน้าโปรแกรม & แอปออนไลน์
        logo_document: '',                       // โลโก้หัวบิล, ใบจอง และรายงาน
        line_channel_token: '',                  // LINE Bot Channel Access Token
        line_target_id: '',                      // LINE Group ID หรือ User ID ผู้รับแจ้งเตือน
        discount_max_room: 50,
        discount_max_bill: 200,
        rooms: [],
        services: []
    },

    getSettings: function() {
        const saved = localStorage.getItem(this.SETTINGS_STORAGE_KEY);
        if (!saved) return { ...this.DEFAULT_SETTINGS };
        return { ...this.DEFAULT_SETTINGS, ...JSON.parse(saved) };
    },

    saveSettings: function(newSettings) {
        localStorage.setItem(this.SETTINGS_STORAGE_KEY, JSON.stringify(newSettings));
    },

    getLocalBackupFolder: function() {
        return localStorage.getItem(this.LOCAL_BACKUP_PATH_KEY) || '';
    },

    setLocalBackupFolder: function(folderPath) {
        if (folderPath) localStorage.setItem(this.LOCAL_BACKUP_PATH_KEY, folderPath);
    },

    ROLES: {
        SYSADMIN: 'sysadmin',
        CEO: 'ceo',
        STAFF: 'staff'
    },

    ROOM_STATUS: {
        AVAILABLE: 'available',
        CHECKOUT_TODAY: 'checkout_today',
        OCCUPIED: 'occupied',
        CHECKIN_TODAY: 'checkin_today'
    },

    PAYMENT_STATUS: {
        PAID: 'paid',
        UNPAID: 'unpaid'
    }
};

if (typeof module !== 'undefined' && module.exports) {
    module.exports = WG_CONFIG;
}
