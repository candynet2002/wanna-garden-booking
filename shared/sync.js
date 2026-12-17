// wannaApp/shared/sync.js
// ระบบซิงค์ฐานข้อมูล 2 ทาง: บันทึกลงไฟล์ในเครื่อง (Desktop) + อัปเดตกับ Google Drive อัตโนมัติ

const WG_SYNC = {
    QUEUE_KEY: 'wg_offline_sync_queue',

    // 1. บันทึกลงไฟล์ฐานข้อมูลในเครื่องทันที + เข้าคิวส่งขึ้น Google Drive (ยุบรวมคิวซ้ำอัตโนมัติ)
    saveAndQueue: function(actionName, payload, actionLog) {
        this.writeBackupToDisk();

        let queue = this.getQueue();
        // หากเป็นคำสั่ง SYNC_FULL_DATA ให้ยุบคิว SYNC_FULL_DATA เก่าที่รอส่งทิ้ง (เก็บเฉพาะข้อมูลล่าสุดก้อนเดียว ไม่ส่งซ้ำซ้อน)
        if (actionName === 'SYNC_FULL_DATA') {
            queue = queue.filter(q => q.action !== 'SYNC_FULL_DATA');
        }

        const item = {
            id: 'SYNC_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
            action: actionName,
            payload: payload,
            audit_log: actionLog,
            created_at: new Date().toISOString()
        };

        queue.push(item);
        localStorage.setItem(this.QUEUE_KEY, JSON.stringify(queue));

        this.processQueue();
        return item.id;
    },


    // 2. เขียนไฟล์ฐานข้อมูลทั้งหมดลงฮาร์ดดิสก์ในเครื่อง (E:\wannaApp\Backup\WannaGarden_Local_DB.json)
    writeBackupToDisk: async function() {
        const folderPath = WG_CONFIG.getLocalBackupFolder();
        if (!folderPath || !window.desktopAPI) return;

        const fullSnapshot = {
            last_updated: new Date().toISOString(),
            settings: WG_CONFIG.getSettings(),
            bookings: Object.values(JSON.parse(localStorage.getItem('wg_bookings_map') || '{}')),
            reservations: JSON.parse(localStorage.getItem('wg_all_reservations') || '[]'),
            bills: JSON.parse(localStorage.getItem('wg_saved_bills') || '[]'),
            audit_logs: JSON.parse(localStorage.getItem('wg_cached_logs') || '[]')
        };

        await window.desktopAPI.writeLocalDB(folderPath, fullSnapshot);
    },

    getQueue: function() {
        const data = localStorage.getItem(this.QUEUE_KEY);
        return data ? JSON.parse(data) : [];
    },

    // 3. ขาขึ้น: ส่งข้อมูลที่ค้างอยู่ในคิวขึ้น Google Drive
    processQueue: async function() {
        if (!navigator.onLine) {
            this.updateSyncBadge('offline');
            return;
        }
        if (!WG_CONFIG.GOOGLE_SCRIPT_URL || WG_CONFIG.GOOGLE_SCRIPT_URL.includes('วางลิงก์')) {
            this.updateSyncBadge('not_configured');
            return;
        }

        const queue = this.getQueue();
        if (queue.length === 0) {
            this.updateSyncBadge('synced');
            return;
        }

        this.updateSyncBadge('syncing');
        const remainingQueue = [];

        for (const item of queue) {
            try {
                const response = await fetch(WG_CONFIG.GOOGLE_SCRIPT_URL, {
                    method: 'POST',
                    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                    body: JSON.stringify({
                        action: item.action,
                        payload: item.payload,
                        audit_log: item.audit_log
                    })
                });
                const result = await response.json();
                if (!result || result.status !== 'success') remainingQueue.push(item);
            } catch (error) {
                remainingQueue.push(item);
            }
        }

        localStorage.setItem(this.QUEUE_KEY, JSON.stringify(remainingQueue));
        this.updateSyncBadge(remainingQueue.length === 0 ? 'synced' : 'pending');
    },

    // 4. ขาลง: ดึงรายการจองออนไลน์ใหม่จาก Google Drive ลงมาเก็บในเครื่องอัตโนมัติ
    pullUpdatesFromDrive: async function() {
        if (!navigator.onLine || this.getQueue().length > 0) return;
        if (!WG_CONFIG.GOOGLE_SCRIPT_URL || WG_CONFIG.GOOGLE_SCRIPT_URL.includes('วางลิงก์')) return;

        try {
            const res = await fetch(WG_CONFIG.GOOGLE_SCRIPT_URL, {
                method: 'POST',
                headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                body: JSON.stringify({ action: 'FETCH_ALL_DATA' })
            });
            const data = await res.json();
            if (data.status !== 'success') return;

            const localRes = JSON.parse(localStorage.getItem('wg_all_reservations') || '[]');
            const driveRes = data.reservations || [];

            // ถ้าบน Drive มีรายการจองมากกว่าในเครื่อง (เช่น ลูกค้าจองออนไลน์เข้ามาใหม่) ให้อัปเดตลงเครื่องทันที
            if (driveRes.length > localRes.length) {
                localStorage.setItem('wg_all_reservations', JSON.stringify(driveRes));
                if (data.settings) WG_CONFIG.saveSettings(data.settings);
                if (data.bills) localStorage.setItem('wg_saved_bills', JSON.stringify(data.bills));
                await this.writeBackupToDisk();

                if (typeof onDateChange === 'function') onDateChange();
                if (typeof renderAllReservationsTable === 'function') renderAllReservationsTable();
            }
        } catch (err) {
            console.log('Background pull skipped');
        }
    },

    updateSyncBadge: function(state) {
        const badge = document.getElementById('sync-status-badge');
        if (!badge) return;

        if (state === 'synced') {
            badge.innerHTML = '🟢 ซิงค์ 2 ทาง (เครื่อง + Drive) แล้ว';
            badge.style.color = '#15803d';
        } else if (state === 'syncing') {
            badge.innerHTML = '🟡 กำลังอัปเดตข้อมูล...';
            badge.style.color = '#b45309';
        } else if (state === 'not_configured') {
            badge.innerHTML = '⚪ โหมดทำงานในเครื่อง';
            badge.style.color = '#4b5563';
        } else {
            const count = this.getQueue().length;
            badge.innerHTML = `🔴 ออฟไลน์ (รอส่ง ${count} รายการ)`;
            badge.style.color = '#b91c1c';
        }
    },

    initAutoSync: function() {
        window.addEventListener('online', () => this.processQueue());
        window.addEventListener('offline', () => this.updateSyncBadge('offline'));

        setInterval(() => {
            this.processQueue();
            this.pullUpdatesFromDrive();
        }, WG_CONFIG.SYNC_INTERVAL_MS);

        this.processQueue();
        this.pullUpdatesFromDrive();
    }
};
