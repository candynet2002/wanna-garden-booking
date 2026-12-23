// wannaApp/shared/sync.js
// ระบบซิงค์ฐานข้อมูล 2 ทางแบบ Merge (ไม่เขียนทับกัน) + ระบบจัดการคิวรอพิมพ์ข้ามเครื่องส่วนกลาง

const WG_SYNC = {
    QUEUE_KEY: 'wg_offline_sync_queue',
    isProcessing: false,
    isPulling: false,
    syncTimerId: null,

    canPullFromDrive: function() {
        return !this.isProcessing && !this.isPulling && this.getQueue().length === 0;
    },

    // ฟังก์ชันรวมรายการ 2 ฝั่งเข้าด้วยกันตาม ID (ป้องกันข้อมูลหายจากการเขียนทับ)
    mergeArrayById: function(localArr, remoteArr, idField) {
        const map = new Map();
        (Array.isArray(localArr) ? localArr : []).forEach(item => {
            if (item && item[idField]) map.set(item[idField], item);
        });
        (Array.isArray(remoteArr) ? remoteArr : []).forEach(item => {
            if (!item || !item[idField]) return;
            const existing = map.get(item[idField]);
            if (!existing) {
                map.set(item[idField], item);
            } else {
                // เลือกตัวที่อัปเดตล่าสุด หรือตัวที่ถูกยกเลิก/เช็กเอาต์แล้ว
                const tLocal = new Date(existing.updated_at || existing.cancelled_at || existing.checked_out_at || existing.created_at || existing.timestamp || 0).getTime();
                const tRemote = new Date(item.updated_at || item.cancelled_at || item.checked_out_at || item.created_at || item.timestamp || 0).getTime();
                if (tRemote >= tLocal || item.status === 'cancelled' || item.checked_out === true) {
                    map.set(item[idField], item);
                }
            }
        });
        return Array.from(map.values());
    },

    // รวบรวม tx_id ของรายการสมุดบัญชีที่ยังค้างอยู่ในคิวซิงค์ เพื่อกันข้อมูลจาก Drive ทับชั่วคราว
    getPendingCashflowTxIds: function() {
        const pendingIds = new Set();
        const queue = this.getQueue();
        queue.forEach(item => {
            const entries = item && item.payload && item.payload.cashflow_ledger;
            if (Array.isArray(entries)) {
                entries.forEach(e => {
                    if (e && e.tx_id) pendingIds.add(String(e.tx_id));
                });
            }
        });
        return pendingIds;
    },

    // รวมสมุดบัญชีกะโดยใช้ WG_CASHFLOW.mergeLedgerEntries เป็นหลัก (มี fallback เป็น mergeArrayById)
    mergeCashflowSafe: function(localCf, remoteCf) {
        const pendingIds = this.getPendingCashflowTxIds();
        if (typeof WG_CASHFLOW !== 'undefined' && typeof WG_CASHFLOW.mergeLedgerEntries === 'function') {
            return WG_CASHFLOW.mergeLedgerEntries(localCf, remoteCf, pendingIds);
        }
        return this.mergeArrayById(localCf, remoteCf, 'tx_id')
            .sort((a, b) => new Date(a.timestamp || 0) - new Date(b.timestamp || 0));
    },

    // 1. บันทึกลงไฟล์ฐานข้อมูลในเครื่องทันที + เข้าคิวส่งขึ้น Google Drive ทันที
    saveAndQueue: function(actionName, payload, actionLog) {
        this.writeBackupToDisk();

        const finalPayload = Object.assign({}, payload || {});
        if (actionName === 'SYNC_FULL_DATA') {
            finalPayload.cashflow_ledger = JSON.parse(localStorage.getItem('wg_cashflow_ledger') || '[]');
        }

        let queue = this.getQueue();
        if (actionName === 'SYNC_FULL_DATA') {
            queue = queue.filter(q => q.action !== 'SYNC_FULL_DATA');
        } else if (actionName === 'SYNC_CASHFLOW') {
            queue = queue.filter(q => q.action !== 'SYNC_CASHFLOW');
        }

        const item = {
            id: 'SYNC_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
            action: actionName,
            payload: finalPayload,
            audit_log: actionLog,
            created_at: new Date().toISOString()
        };

        queue.push(item);
        localStorage.setItem(this.QUEUE_KEY, JSON.stringify(queue));

        this.processQueue();
        return item.id;
    },

    // 2. เขียนไฟล์ฐานข้อมูลทั้งหมดลงฮาร์ดดิสก์ในเครื่อง
    writeBackupToDisk: async function() {
        const folderPath = WG_CONFIG.getLocalBackupFolder();
        if (!folderPath || !window.desktopAPI) return;

        const fullSnapshot = {
            last_updated: new Date().toISOString(),
            settings: WG_CONFIG.getSettings(),
            bookings: Object.values(JSON.parse(localStorage.getItem('wg_bookings_map') || '{}')),
            reservations: JSON.parse(localStorage.getItem('wg_all_reservations') || '[]'),
            bills: JSON.parse(localStorage.getItem('wg_saved_bills') || '[]'),
            cashflow_ledger: JSON.parse(localStorage.getItem('wg_cashflow_ledger') || '[]'),
            audit_logs: JSON.parse(localStorage.getItem('wg_cached_logs') || '[]')
        };

        await window.desktopAPI.writeLocalDB(folderPath, fullSnapshot);
    },

    // บันทึกรายชื่อพนักงานทั้งหมดลง SQLite และ LocalStorage เพื่อใช้ล็อกอินตอนออฟไลน์
    syncOfflineUsers: async function(offlineUsers) {
        if (!Array.isArray(offlineUsers) || offlineUsers.length === 0) return;
        localStorage.setItem('wg_offline_users_cache', JSON.stringify(offlineUsers));
        if (window.desktopAPI && window.desktopAPI.sqlSyncUsers) {
            const folderPath = WG_CONFIG.getLocalBackupFolder();
            await window.desktopAPI.sqlSyncUsers(folderPath, offlineUsers);
        }
    },

    getQueue: function() {
        try {
            const data = localStorage.getItem(this.QUEUE_KEY);
            return data ? JSON.parse(data) : [];
        } catch (e) {
            return [];
        }
    },

    // 3. ขาขึ้น: ส่งข้อมูลที่ค้างอยู่ในคิวขึ้น Google Drive ทันที (รวมข้อมูลล่าสุดจาก Drive ก่อนส่งเพื่อไม่ให้ทับของอีกเครื่อง)
    processQueue: async function() {
        if (this.isProcessing) return;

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

        this.isProcessing = true;
        this.updateSyncBadge('syncing');
        const remainingQueue = [];

        try {
            for (const item of queue) {
                try {
                    let payloadToSend = Object.assign({}, item.payload || {});

                    // ก่อนส่งก้อนใหญ่หรือบัญชีกะ ให้ดึงของล่าสุดบน Drive มารวมก่อน เพื่อป้องกันการเขียนทับรายการของเครื่องอื่น
                    if (item.action === 'SYNC_FULL_DATA' || item.action === 'SYNC_CASHFLOW') {
                        try {
                            const pullRes = await fetch(WG_CONFIG.GOOGLE_SCRIPT_URL, {
                                method: 'POST',
                                headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                                body: JSON.stringify({ action: 'FETCH_ALL_DATA' })
                            });
                            const driveData = await pullRes.json();
                            if (driveData && driveData.status === 'success') {
                                if (item.action === 'SYNC_FULL_DATA' && Array.isArray(payloadToSend.reservations)) {
                                    const mergedRes = this.mergeArrayById(payloadToSend.reservations, driveData.reservations, 'booking_id');
                                    payloadToSend.reservations = mergedRes;
                                    localStorage.setItem('wg_all_reservations', JSON.stringify(mergedRes));
                                }
                                const localCf = payloadToSend.cashflow_ledger || JSON.parse(localStorage.getItem('wg_cashflow_ledger') || '[]');
                                const mergedCf = this.mergeCashflowSafe(localCf, driveData.cashflow_ledger);
                                payloadToSend.cashflow_ledger = mergedCf;
                                localStorage.setItem('wg_cashflow_ledger', JSON.stringify(mergedCf));
                            }
                        } catch (mergeErr) {
                            console.log('Pre-push merge skipped:', mergeErr);
                        }
                    }

                    const response = await fetch(WG_CONFIG.GOOGLE_SCRIPT_URL, {
                        method: 'POST',
                        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                        body: JSON.stringify({
                            action: item.action,
                            payload: payloadToSend,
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
        } finally {
            this.isProcessing = false;
        }
    },

    // 4. ขาลง: ดึงรายการจองและสมุดบัญชีกะล่าสุดจาก Google Drive มารวมเข้าเครื่อง (ทุก 20 วินาที)
    pullUpdatesFromDrive: async function() {
        if (!this.canPullFromDrive()) return;
        if (!navigator.onLine || !WG_CONFIG.GOOGLE_SCRIPT_URL || WG_CONFIG.GOOGLE_SCRIPT_URL.includes('วางลิงก์')) return;

        this.isPulling = true;
        try {
            const res = await fetch(WG_CONFIG.GOOGLE_SCRIPT_URL, {
                method: 'POST',
                headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                body: JSON.stringify({ action: 'FETCH_ALL_DATA' })
            });
            const data = await res.json();
            if (data.status !== 'success' || !this.canPullFromDrive()) return;

            if (Array.isArray(data.offline_users)) {
                await this.syncOfflineUsers(data.offline_users);
            }

            const localRes = JSON.parse(localStorage.getItem('wg_all_reservations') || '[]');
            const driveRes = Array.isArray(data.reservations) ? data.reservations : [];
            const mergedRes = this.mergeArrayById(localRes, driveRes, 'booking_id');

            const localCf = JSON.parse(localStorage.getItem('wg_cashflow_ledger') || '[]');
            const driveCf = Array.isArray(data.cashflow_ledger) ? data.cashflow_ledger : [];
            const mergedCf = this.mergeCashflowSafe(localCf, driveCf);

            const resChanged = JSON.stringify(localRes) !== JSON.stringify(mergedRes);
            const cfChanged = JSON.stringify(localCf) !== JSON.stringify(mergedCf);

            if (resChanged || cfChanged) {
                if (resChanged) localStorage.setItem('wg_all_reservations', JSON.stringify(mergedRes));
                if (cfChanged) localStorage.setItem('wg_cashflow_ledger', JSON.stringify(mergedCf));
                if (data.settings) WG_CONFIG.saveSettings(data.settings);
                if (data.bills) localStorage.setItem('wg_saved_bills', JSON.stringify(data.bills));
                await this.writeBackupToDisk();

                if (typeof onDateChange === 'function') onDateChange();
                if (typeof renderAllReservationsTable === 'function') renderAllReservationsTable();
                if (typeof renderRoomGrid === 'function') renderRoomGrid();
                if (typeof renderCashflowReport === 'function') renderCashflowReport();
            }
        } catch (err) {
            console.log('Background pull skipped');
        } finally {
            this.isPulling = false;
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
        if (this.syncTimerId) clearInterval(this.syncTimerId);

        window.addEventListener('online', () => {
            this.processQueue();
            WG_PRINT_QUEUE.fetchQueue();
        });
        window.addEventListener('offline', () => this.updateSyncBadge('offline'));

        const intervalMs = Math.max(10000, Number(WG_CONFIG.SYNC_INTERVAL_MS) || 20000);

        this.syncTimerId = setInterval(() => {
            this.processQueue();
            this.pullUpdatesFromDrive();
            WG_PRINT_QUEUE.fetchQueue();
        }, intervalMs);

        this.processQueue();
        this.pullUpdatesFromDrive();
        WG_PRINT_QUEUE.fetchQueue();
    }
};

// ================= ระบบจัดการคิวรอพิมพ์ข้ามเครื่อง (เครื่องหลักรอและกดพิมพ์เองเมื่อพร้อม) =================
const WG_PRINT_QUEUE = {
    jobs: [],
    isFetching: false,
    isPrinting: false,

    isMainHost: function() {
        let saved = localStorage.getItem('wg_is_main_print_host');
        if (saved === null) {
            saved = window.desktopAPI ? 'true' : 'false';
            localStorage.setItem('wg_is_main_print_host', saved);
        }
        return saved === 'true';
    },

    fetchQueue: async function() {
        if (!this.isMainHost()) {
            this.updateTopButtonUI();
            return;
        }
        if (this.isFetching || !navigator.onLine || !WG_CONFIG.GOOGLE_SCRIPT_URL) return;
        this.isFetching = true;
        try {
            const res = await fetch(WG_CONFIG.GOOGLE_SCRIPT_URL, {
                method: 'POST',
                headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                body: JSON.stringify({ action: 'FETCH_PRINT_QUEUE' })
            });
            const data = await res.json();
            if (data && data.status === 'success') {
                this.jobs = Array.isArray(data.jobs) ? data.jobs : [];
                this.updateTopButtonUI();
                this.renderModalTable();
            }
        } catch (e) {
            console.log('Fetch print queue skipped');
        } finally {
            this.isFetching = false;
        }
    },

    updateTopButtonUI: function() {
        const topBtn = document.getElementById('wg-top-pq-btn');
        const isHost = this.isMainHost();
        const count = this.jobs.length;

        if (topBtn) {
            if (!isHost) {
                topBtn.style.display = 'none';
            } else {
                topBtn.style.display = 'inline-flex';
                if (count > 0) {
                    topBtn.className = 'wg-pq-btn-active';
                    topBtn.innerHTML = `🖨️ คิวรอพิมพ์ (${count} ใบ) — คลิกเริ่มพิมพ์`;
                } else {
                    topBtn.className = 'wg-pq-btn-idle';
                    topBtn.innerHTML = `🖨️ คิวรอพิมพ์: 0 ใบ`;
                }
            }
        }
        const hubCountEl = document.getElementById('pqCountText');
        if (hubCountEl) {
            hubCountEl.textContent = isHost ? `${count} รายการรอพิมพ์` : 'ปิดรับคิว (ไม่ใช่เครื่องหลัก)';
        }
    },

    ensureModalDOM: function() {
        if (document.getElementById('wg-pq-modal-overlay')) return;
        const overlay = document.createElement('div');
        overlay.id = 'wg-pq-modal-overlay';
        overlay.className = 'no-print';
        overlay.style.cssText = 'display:none; position:fixed; inset:0; background:rgba(15,23,42,0.65); z-index:10005; align-items:center; justify-content:center; padding:16px; font-family:"Prompt",sans-serif; backdrop-filter:blur(2px);';
        overlay.onclick = (e) => { if (e.target === overlay) this.closeModal(); };

        overlay.innerHTML = `
            <div style="background:#ffffff; width:100%; max-width:740px; max-height:88vh; border-radius:16px; overflow:hidden; display:flex; flex-direction:column; box-shadow:0 20px 45px rgba(0,0,0,0.3); border:1px solid #cbd5e1;">
                <div style="background:linear-gradient(135deg, #0f172a 0%, #1e3a8a 100%); color:#ffffff; padding:14px 20px; display:flex; justify-content:space-between; align-items:center;">
                    <div>
                        <div style="font-size:17px; font-weight:700;">🖨️ คิวรอพิมพ์เอกสารจากเครื่องพนักงาน</div>
                        <div style="font-size:12px; color:#bfdbfe;">กรุณาตรวจสอบกระดาษ A5 ในเครื่องพิมพ์ให้พร้อมก่อนกดปุ่มเริ่มพิมพ์</div>
                    </div>
                    <button type="button" onclick="WG_PRINT_QUEUE.closeModal()" style="background:rgba(255,255,255,0.18); color:#fff; border:none; border-radius:8px; padding:6px 12px; cursor:pointer; font-size:14px; font-weight:600;">✕ ปิด</button>
                </div>

                <div style="padding:12px 18px; background:#f8fafc; border-bottom:1px solid #e2e8f0; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
                    <span id="wg-pq-modal-summary" style="font-size:13.5px; font-weight:600; color:#1e293b;">กำลังโหลดรายการ...</span>
                    <div style="display:flex; gap:8px; flex-wrap:wrap;">
                        <button type="button" onclick="WG_PRINT_QUEUE.fetchQueue()" style="background:#ffffff; border:1px solid #cbd5e1; color:#334155; padding:6px 12px; border-radius:8px; font-size:13px; cursor:pointer; font-weight:500;">🔄 รีเฟรชคิว</button>
                        <button type="button" id="wg-pq-btn-print-all" onclick="WG_PRINT_QUEUE.printAllJobs()" style="background:#16a34a; border:none; color:#ffffff; padding:7px 16px; border-radius:8px; font-size:13.5px; cursor:pointer; font-weight:700; box-shadow:0 2px 6px rgba(22,163,74,0.3);">🖨️ เริ่มพิมพ์ทั้งหมดทันที</button>
                    </div>
                </div>

                <div style="flex:1; overflow-y:auto; padding:14px 18px;">
                    <table style="width:100%; border-collapse:collapse; font-size:13px;">
                        <thead>
                            <tr style="background:#f1f5f9; color:#334155; border-bottom:2px solid #cbd5e1;">
                                <th style="padding:8px 10px; text-align:left;">เลขที่บิล / ประเภท</th>
                                <th style="padding:8px 10px; text-align:left;">ชื่อลูกค้า</th>
                                <th style="padding:8px 10px; text-align:right;">ยอดสุทธิ</th>
                                <th style="padding:8px 10px; text-align:left;">ผู้สั่งพิมพ์ / เวลา</th>
                                <th style="padding:8px 10px; text-align:center;">สั่งพิมพ์ / ลบ</th>
                            </tr>
                        </thead>
                        <tbody id="wg-pq-modal-tbody"></tbody>
                    </table>
                </div>
            </div>
        `;
        document.body.appendChild(overlay);
    },

    openModal: async function() {
        this.ensureModalDOM();
        const overlay = document.getElementById('wg-pq-modal-overlay');
        overlay.style.display = 'flex';
        this.renderModalTable();
        await this.fetchQueue();
    },

    closeModal: function() {
        const overlay = document.getElementById('wg-pq-modal-overlay');
        if (overlay) overlay.style.display = 'none';
    },

    renderModalTable: function() {
        const tbody = document.getElementById('wg-pq-modal-tbody');
        const summary = document.getElementById('wg-pq-modal-summary');
        const btnAll = document.getElementById('wg-pq-btn-print-all');
        if (!tbody) return;

        const count = this.jobs.length;
        if (summary) {
            summary.innerHTML = count > 0
                ? `พบเอกสารรอพิมพ์ <span style="color:#dc2626; font-size:15px;">${count} รายการ</span>`
                : `✅ ไม่มีเอกสารค้างพิมพ์ในขณะนี้`;
        }
        if (btnAll) {
            btnAll.disabled = (count === 0 || this.isPrinting);
            btnAll.style.opacity = (count === 0 || this.isPrinting) ? '0.5' : '1';
        }

        if (count === 0) {
            tbody.innerHTML = '<tr><td colspan="5" style="text-align:center; padding:28px; color:#64748b;">ไม่มีรายการค้างพิมพ์ (เมื่อเครื่องพนักงานกด "ส่งพิมพ์ไปเครื่องหลัก" รายการจะมาปรากฏที่นี่)</td></tr>';
            return;
        }

        tbody.innerHTML = this.jobs.map(job => {
            const typeLabel = job.doc_type === 'voucher' ? '📋 ใบจอง' : '🧾 ใบเสร็จ';
            const timeStr = job.sent_at
                ? new Date(job.sent_at).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }) + ' น.'
                : '-';
            return `
                <tr style="border-bottom:1px solid #e2e8f0;">
                    <td style="padding:10px;">
                        <strong style="color:#0f766e; font-size:14px;">${job.bill_no || '-'}</strong>
                        <div style="font-size:11.5px; color:#64748b;">${typeLabel} (${job.paper_mode || 'a5-landscape'})</div>
                    </td>
                    <td style="padding:10px; font-weight:500;">${job.cust_name || 'ลูกค้าทั่วไป'}</td>
                    <td style="padding:10px; text-align:right; font-weight:700; color:#1e293b;">${Number(job.net_total || 0).toLocaleString()} ฿</td>
                    <td style="padding:10px; font-size:12px; color:#475569;">
                        <div>${job.sent_by || 'พนักงาน'}</div>
                        <div style="color:#94a3b8;">เวลา ${timeStr}</div>
                    </td>
                    <td style="padding:10px; text-align:center; white-space:nowrap;">
                        <button type="button" onclick="WG_PRINT_QUEUE.printSingleJob('${job.job_id}')" style="background:#0284c7; color:#fff; border:none; border-radius:6px; padding:5px 10px; font-size:12px; font-weight:600; cursor:pointer; margin-right:4px;">🖨️ พิมพ์</button>
                        <button type="button" onclick="WG_PRINT_QUEUE.dismissJob('${job.job_id}')" style="background:#fee2e2; color:#dc2626; border:1px solid #fecaca; border-radius:6px; padding:5px 8px; font-size:12px; cursor:pointer;" title="ลบรายการนี้ออกจากคิวโดยไม่พิมพ์">🗑️</button>
                    </td>
                </tr>
            `;
        }).join('');
    },

    executePrintJob: async function(job) {
        if (window.desktopAPI && window.desktopAPI.silentPrintBill) {
            const res = await window.desktopAPI.silentPrintBill(job);
            return res && res.status === 'success';
        } else {
            localStorage.setItem('wg_remote_print_payload', JSON.stringify(job));
            if (job.bill_data && job.bill_data.std_reservation) {
                localStorage.setItem('wg_print_target_booking_id', job.bill_data.std_reservation.booking_id || '');
            }
            localStorage.setItem('wg_print_target_doc_type', job.doc_type || 'receipt');
            window.open('billing.html', '_blank');
            return true;
        }
    },

    markJobsDoneOnServer: async function(jobIds) {
        if (!jobIds || jobIds.length === 0) return;
        await fetch(WG_CONFIG.GOOGLE_SCRIPT_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify({
                action: 'MARK_PRINT_JOB_DONE',
                payload: { job_ids: jobIds }
            })
        });
        this.jobs = this.jobs.filter(j => !jobIds.includes(j.job_id));
        this.updateTopButtonUI();
        this.renderModalTable();
    },

    printSingleJob: async function(jobId) {
        if (this.isPrinting) return;
        const job = this.jobs.find(j => j.job_id === jobId);
        if (!job) return;

        this.isPrinting = true;
        this.renderModalTable();
        try {
            const ok = await this.executePrintJob(job);
            if (ok) {
                await this.markJobsDoneOnServer([jobId]);
            } else {
                alert('⚠️ เครื่องพิมพ์ไม่สามารถพิมพ์เอกสารได้ กรุณาตรวจสอบการเชื่อมต่อเครื่องพิมพ์และกระดาษ');
            }
        } finally {
            this.isPrinting = false;
            this.renderModalTable();
        }
    },

    printAllJobs: async function() {
        if (this.isPrinting || this.jobs.length === 0) return;
        this.isPrinting = true;
        this.renderModalTable();

        const completedIds = [];
        try {
            for (const job of [...this.jobs]) {
                const ok = await this.executePrintJob(job);
                if (ok) {
                    completedIds.push(job.job_id);
                } else {
                    alert(`⚠️ หยุดพิมพ์ชั่วคราว เนื่องจากเอกสารเลขที่ ${job.bill_no} พิมพ์ไม่สำเร็จ`);
                    break;
                }
            }
            if (completedIds.length > 0) {
                await this.markJobsDoneOnServer(completedIds);
            }
        } finally {
            this.isPrinting = false;
            this.renderModalTable();
        }
    },

    dismissJob: async function(jobId) {
        const job = this.jobs.find(j => j.job_id === jobId);
        if (!job) return;
        if (!confirm(`ต้องการลบเอกสารเลขที่ ${job.bill_no} ออกจากคิวรอพิมพ์ (โดยไม่สั่งพิมพ์) ใช่หรือไม่?`)) return;
        await this.markJobsDoneOnServer([jobId]);
    }
};

window.addEventListener('DOMContentLoaded', () => {
    setTimeout(() => {
        WG_PRINT_QUEUE.updateTopButtonUI();
        WG_PRINT_QUEUE.fetchQueue();
    }, 1500);
});
```[cite: 1, 2]

หมายเหตุเล็กน้อยก่อน