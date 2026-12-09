// wannaApp/shared/auth.js
// ระบบยืนยันตัวตน ตรวจสอบสิทธิ์ และประทับตราชื่อผู้ปฏิบัติงาน (User Stamp)

const WG_AUTH = {
    STORAGE_KEY: 'wg_current_user',

    // 1. บันทึกข้อมูลผู้ใช้งานเมื่อล็อกอินสำเร็จ (ไม่เก็บรหัสผ่านไว้ในเครื่อง)
    setSession: function(userData) {
        const sessionData = {
            user_id: userData.user_id,
            staff_name: userData.staff_name, // ชื่อ-นามสกุลที่จะแสดงในรายงานและบิล
            email: userData.email,
            role: userData.role,             // 'sysadmin', 'ceo', หรือ 'staff'
            login_time: new Date().toISOString()
        };
        localStorage.setItem(this.STORAGE_KEY, JSON.stringify(sessionData));
    },

    // 2. ดึงข้อมูลผู้ที่กำลังทำงานอยู่ปัจจุบัน
    getCurrentUser: function() {
        const data = localStorage.getItem(this.STORAGE_KEY);
        return data ? JSON.parse(data) : null;
    },

    // 3. ตรวจสอบการล็อกอินและสิทธิ์เข้าถึงหน้าเว็บ (เรียกใช้ทุกครั้งที่เปิดหน้า)
    requireAuth: function(allowedRoles = []) {
        const user = this.getCurrentUser();
        
        // ถ้ายังไม่ล็อกอิน ให้ดีดกลับไปหน้าแรกทันที
        if (!user) {
            window.location.href = 'index.html';
            return null;
        }

        // ถ้าหน้านั้นจำกัดสิทธิ์เฉพาะบางตำแหน่ง และตำแหน่งไม่ตรง ให้แจ้งเตือนและดีดออก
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
            // ทั้ง CEO และ Staff เมื่อล็อกอินบนคอมพิวเตอร์ จะไปเจอหน้าทางแยก work-hub.html ก่อน
            window.location.href = isMobile ? 'mobile-menu.html' : 'work-hub.html';
        }
    },


    // 5. ฟังก์ชันประทับตราชื่อผู้ทำรายการลงในข้อมูล (User Stamp)
    // ใช้แนบไปกับทุกรายการ เช่น รับจอง, รับเงิน, ขายสินค้า, ให้ส่วนลด, ตั้งค่าระบบ
    stampAction: function(actionType, details = '') {
        const user = this.getCurrentUser();
        return {
            action_type: actionType, // เช่น 'BOOKING', 'PAYMENT', 'DISCOUNT', 'SALE', 'CANCEL', 'ADMIN_CONFIG'
            staff_id: user ? user.user_id : 'UNKNOWN',
            staff_name: user ? user.staff_name : 'ไม่ระบุผู้ทำรายการ',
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
