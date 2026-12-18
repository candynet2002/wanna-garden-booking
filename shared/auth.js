// wannaApp/shared/auth.js
// ระบบยืนยันตัวตน ตรวจสอบสิทธิ์ และประทับตราชื่อ + อีเมลผู้ปฏิบัติงาน (User Stamp)

const WG_AUTH = {
    STORAGE_KEY: 'wg_current_user',

    // 1. บันทึกข้อมูลผู้ใช้งานเมื่อล็อกอินสำเร็จ (ไม่เก็บรหัสผ่านไว้ในเครื่อง)
    setSession: function(userData) {
        const sessionData = {
            user_id: userData.user_id,
            staff_name: userData.staff_name,
            email: userData.email,
            role: userData.role,
            login_time: new Date().toISOString()
        };
        localStorage.setItem(this.STORAGE_KEY, JSON.stringify(sessionData));
    },

    // 2. ดึงข้อมูลผู้ที่กำลังทำงานอยู่ปัจจุบัน (ป้องกัน JSON เสียหาย)
    getCurrentUser: function() {
        const data = localStorage.getItem(this.STORAGE_KEY);
        if (!data) return null;
        try {
            return JSON.parse(data);
        } catch (e) {
            localStorage.removeItem(this.STORAGE_KEY);
            return null;
        }
    },

    // ฟังก์ชันมาตรฐานสำหรับแสดง "ชื่อพนักงาน (อีเมล)"
    getStaffDisplay: function(user = null) {
        const u = user || this.getCurrentUser();
        if (!u) return 'ไม่ระบุผู้ทำรายการ';
        const name = u.staff_name || 'พนักงาน';
        const email = u.email || '';
        return email ? `${name} (${email})` : name;
    },

    // 3. ตรวจสอบการล็อกอินและสิทธิ์เข้าถึงหน้าเว็บ
    requireAuth: function(allowedRoles = []) {
        const user = this.getCurrentUser();
        if (!user) {
            window.location.href = 'index.html';
            return null;
        }
        if (allowedRoles.length > 0 && !allowedRoles.includes(user.role)) {
            alert('คุณไม่มีสิทธิ์เข้าถึงหน้านี้');
            this.redirectByRole(user.role);
            return null;
        }
        return user;
    },

    // 4. พาไปยังหน้าทำงานที่ตรงกับตำแหน่งหลังล็อกอิน
    redirectByRole: function(role) {
        const isMobile = window.location.pathname.includes('/mobile-web/');
        if (role === WG_CONFIG.ROLES.SYSADMIN) {
            window.location.href = isMobile ? 'mobile-menu.html' : 'admin-settings.html';
        } else if (role === WG_CONFIG.ROLES.CEO || role === WG_CONFIG.ROLES.STAFF) {
            window.location.href = isMobile ? 'mobile-menu.html' : 'work-hub.html';
        }
    },

    // 5. ประทับตราชื่อ + อีเมลผู้ทำรายการลงในข้อมูล
    stampAction: function(actionType, details = '') {
        const user = this.getCurrentUser();
        const staffDisplay = this.getStaffDisplay(user);
        return {
            action_type: actionType,
            staff_id: user ? user.user_id : 'UNKNOWN',
            staff_name: staffDisplay,
            email: user ? (user.email || '') : '',
            role: user ? user.role : 'unknown',
            details: details,
            timestamp: new Date().toISOString()
        };
    },

    // 6. ออกจากระบบ
    logout: function() {
        localStorage.removeItem(this.STORAGE_KEY);
        window.location.href = 'index.html';
    }
};
