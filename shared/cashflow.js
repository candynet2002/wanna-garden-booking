// wannaApp2.0.0.2/shared/cashflow.js
// โมดูลสมุดบัญชีการเงิน & ตรวจนับเงินในลิ้นชักเปลี่ยนกะ (Single Source of Truth)

const WG_CASHFLOW = {
    LEDGER_KEY: 'wg_cashflow_ledger',

    // 1. อ่านรายการเดินบัญชีทั้งหมด
    getAllEntries: function() {
        try {
            const raw = localStorage.getItem(this.LEDGER_KEY);
            return raw ? JSON.parse(raw) : [];
        } catch (e) {
            return [];
        }
    },

    // บันทึกลงเครื่อง + ฮาร์ดดิสก์ + ส่งซิงก์ขึ้น Google Drive ทันที
    saveEntries: function(list, actionDesc = 'อัปเดตสมุดบัญชีลิ้นชักกะ') {
        localStorage.setItem(this.LEDGER_KEY, JSON.stringify(list));

        if (typeof WG_SYNC !== 'undefined') {
            if (typeof WG_SYNC.writeBackupToDisk === 'function') {
                WG_SYNC.writeBackupToDisk();
            }
            if (typeof WG_SYNC.saveAndQueue === 'function') {
                const log = (typeof WG_AUTH !== 'undefined' && WG_AUTH.stampAction)
                    ? WG_AUTH.stampAction('CASHFLOW_TX', actionDesc)
                    : null;
                WG_SYNC.saveAndQueue('SYNC_CASHFLOW', { cashflow_ledger: list }, log);
            }
        }
    },

    // สร้างรหัสธุรกรรมเฉพาะตัวแบบไม่ซ้ำซ้อน (ผูกกับ booking_id + ประเภทรายการ)
    buildDeterministicTxId: function(txType, category, bookingId, paidAtISO) {
        if (bookingId) {
            // กรณีชำระเพิ่มหลายครั้งในบิลเดียวกัน ให้แยกตามนาทีที่รับเงิน
            if (category === 'ROOM_PAYMENT' && paidAtISO) {
                const timeKey = String(paidAtISO).slice(0, 16).replace(/[^0-9]/g, '');
                return `${txType}_${category}_${bookingId}_${timeKey}`;
            }
            return `${txType}_${category}_${bookingId}`;
        }
        return `${txType}_${category}_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    },

    // 2. บันทึกรายรับเข้าจริง (เฉพาะยอดที่รับเพิ่มในครั้งนี้เท่านั้น)
recordIncome: function({
        tx_id = '',
        booking_id = '',
        room_names = '',
        cust_name = '',
        category = 'ROOM_PAYMENT',
        cash_in = 0,
        transfer_in = 0,
        paid_at = null,
        note = '',
        staff_name = ''
    }) {
        const cIn = Math.max(0, Number(cash_in) || 0);
        const tIn = Math.max(0, Number(transfer_in) || 0);
        if (cIn === 0 && tIn === 0) return null;

        const resolvedTime = paid_at || new Date().toISOString();
        const txId = tx_id || this.buildDeterministicTxId('IN', category, booking_id, resolvedTime);
        const list = this.getAllEntries();

        const entry = {
            tx_id: txId,
            tx_type: 'IN',
            category: category,
            booking_id: booking_id,
            room_names: room_names || '-',
            cust_name: cust_name || 'ลูกค้าทั่วไป',
            cash_amount: cIn,
            transfer_amount: tIn,
            net_amount: cIn + tIn,
            timestamp: resolvedTime,
            note: note,
            staff_name: staff_name || (typeof WG_AUTH !== 'undefined' ? WG_AUTH.getStaffDisplay() : 'พนักงาน')
        };

        const existIdx = list.findIndex(x => x.tx_id === txId);
        if (existIdx >= 0) {
            list[existIdx] = entry;
        } else {
            list.push(entry);
        }

        this.saveEntries(list, `รับเงิน (${category}) ห้อง ${entry.room_names}: +${entry.net_amount} บ.`);
        return entry;
    },

    // 3. บันทึกรายจ่าย / คืนเงินมัดจำ / คืนมัดจำกุญแจ
    recordExpense: function({
        booking_id = '',
        room_names = '',
        cust_name = '',
        category = 'DEPOSIT_REFUND',
        cash_out = 0,
        transfer_out = 0,
        paid_at = null,
        note = '',
        staff_name = ''
    }) {
        const cOut = Math.max(0, Number(cash_out) || 0);
        const tOut = Math.max(0, Number(transfer_out) || 0);
        if (cOut === 0 && tOut === 0) return null;

        const resolvedTime = paid_at || new Date().toISOString();
        const txId = this.buildDeterministicTxId('OUT', category, booking_id, resolvedTime);
        const list = this.getAllEntries();

        const entry = {
            tx_id: txId,
            tx_type: 'OUT',
            category: category,
            booking_id: booking_id,
            room_names: room_names || '-',
            cust_name: cust_name || '-',
            cash_amount: -cOut,
            transfer_amount: -tOut,
            net_amount: -(cOut + tOut),
            timestamp: resolvedTime,
            note: note,
            staff_name: staff_name || (typeof WG_AUTH !== 'undefined' ? WG_AUTH.getStaffDisplay() : 'พนักงาน')
        };

        const existIdx = list.findIndex(x => x.tx_id === txId);
        if (existIdx >= 0) {
            list[existIdx] = entry;
        } else {
            list.push(entry);
        }

        this.saveEntries(list, `จ่าย/คืนเงิน (${category}) ห้อง ${entry.room_names}: ${entry.net_amount} บ.`);
        return entry;
    },

    // 4. ดึงข้อมูลสรุปตามวันโรงแรมและกะการทำงาน (07:30-17:00 และ 17:00-07:29)
    getShiftReport: function(dateYMD, shiftMode = 'all') {
        const [y, m, d] = dateYMD.split('-').map(Number);
        let startWin, endWin;

        if (shiftMode === 'morning') {
            startWin = new Date(y, m - 1, d, 7, 30, 0);
            endWin = new Date(y, m - 1, d, 16, 59, 59);
        } else if (shiftMode === 'night') {
            startWin = new Date(y, m - 1, d, 17, 0, 0);
            endWin = new Date(y, m - 1, d + 1, 7, 29, 59);
        } else {
            startWin = new Date(y, m - 1, d, 7, 30, 0);
            endWin = new Date(y, m - 1, d + 1, 7, 29, 59);
        }

        const all = this.getAllEntries();
        const matched = all.filter(item => {
            if (!item.timestamp) return false;
            const dt = new Date(item.timestamp);
            return !isNaN(dt.getTime()) && dt >= startWin && dt <= endWin;
        }).sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));

        let cashIn = 0, cashOut = 0, transferIn = 0, transferOut = 0;

        matched.forEach(item => {
            const c = Number(item.cash_amount || 0);
            const t = Number(item.transfer_amount || 0);
            if (c >= 0) cashIn += c; else cashOut += Math.abs(c);
            if (t >= 0) transferIn += t; else transferOut += Math.abs(t);
        });

        return {
            entries: matched,
            cashIn,
            cashOut,
            netCash: cashIn - cashOut,
            transferIn,
            transferOut,
            netTransfer: transferIn - transferOut,
            grandNet: (cashIn - cashOut) + (transferIn - transferOut)
        };
    },
	mergeLedgerEntries: function(localList = [], remoteList = [], pendingTxIds = new Set()) {
        const merged = new Map();

        function getVersionTime(entry) {
            const raw = entry?.updated_at || entry?.voided_at || entry?.timestamp || 0;
            const t = new Date(raw).getTime();
            return Number.isNaN(t) ? 0 : t;
        }

        function upsert(entry, source) {
            if (!entry || !entry.tx_id) return;
            const key = String(entry.tx_id);
            const existing = merged.get(key);

            if (!existing) {
                merged.set(key, Object.assign({}, entry));
                return;
            }

            // รายการที่ยังมีคิวรอส่งจากเครื่อง ให้ชนะข้อมูลเก่าจาก Drive ชั่วคราว
            if (pendingTxIds.has(key) && source === 'remote') {
                return;
            }

            const existingTime = getVersionTime(existing);
            const incomingTime = getVersionTime(entry);

            // ถ้าอีกฝั่งทำ VOID / ยกเลิก และใหม่กว่า ให้เก็บสถานะยกเลิกไว้
            if (entry.voided && !existing.voided && incomingTime >= existingTime) {
                merged.set(key, Object.assign({}, entry));
                return;
            }
            if (existing.voided && !entry.voided && existingTime > incomingTime) {
                return;
            }

            if (incomingTime > existingTime) {
                merged.set(key, Object.assign({}, existing, entry));
            }
        }

        (Array.isArray(localList) ? localList : []).forEach(item => upsert(item, 'local'));
        (Array.isArray(remoteList) ? remoteList : []).forEach(item => upsert(item, 'remote'));

        return Array.from(merged.values())
            .sort((a, b) => new Date(a.timestamp || 0) - new Date(b.timestamp || 0));
    },

    // คงชื่อฟังก์ชันว่างไว้เผื่อหน้าเก่าเรียกใช้ จะได้ไม่เกิด Error และไม่แอบสร้างรายการซ้ำอีก
    migrateLegacyReservationsOnce: function() {
        return 0;
    }
};
