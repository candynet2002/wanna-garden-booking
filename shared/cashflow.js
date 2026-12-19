// wannaApp2.0.0.2/shared/cashflow.js
// โมดูลสมุดบัญชีการเงิน & ตรวจนับเงินในลิ้นชักเปลี่ยนกะ (Cash Basis Ledger)
// แยกอิสระจากใบจอง ไม่แก้ไขตัวแปรเดิมของระบบจอง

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

    saveEntries: function(list) {
        localStorage.setItem(this.LEDGER_KEY, JSON.stringify(list));
        // ฝากอัปเดตลงฮาร์ดดิสก์ในเครื่องทันที (ส่วน Cloud จะซิงก์ไปพร้อมกับ SYNC_FULL_DATA ในคำสั่งเดียว)
        if (typeof WG_SYNC !== 'undefined' && typeof WG_SYNC.writeBackupToDisk === 'function') {
            WG_SYNC.writeBackupToDisk();
        }
    },


    // 2. บันทึกรายรับเข้าจริง (เฉพาะยอดที่รับเพิ่มในครั้งนี้เท่านั้น)
    recordIncome: function({
        booking_id = '',
        room_names = '',
        cust_name = '',
        category = 'ROOM_PAYMENT', // 'DEPOSIT' (มัดจำ), 'ROOM_PAYMENT' (ชำระค่าห้อง/ทยอยจ่าย), 'OTHER_INCOME' (รายรับอื่น)
        cash_in = 0,
        transfer_in = 0,
        paid_at = null,
        note = '',
        staff_name = ''
    }) {
        const cIn = Math.max(0, Number(cash_in) || 0);
        const tIn = Math.max(0, Number(transfer_in) || 0);
        if (cIn === 0 && tIn === 0) return null;

        const list = this.getAllEntries();
        const entry = {
            tx_id: 'TX_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
            tx_type: 'IN',
            category: category,
            booking_id: booking_id,
            room_names: room_names || '-',
            cust_name: cust_name || 'ลูกค้าทั่วไป',
            cash_amount: cIn,       // ค่าบวก (+)
            transfer_amount: tIn,   // ค่าบวก (+)
            net_amount: cIn + tIn,
            timestamp: paid_at || new Date().toISOString(),
            note: note,
            staff_name: staff_name || (typeof WG_AUTH !== 'undefined' ? WG_AUTH.getStaffDisplay() : 'พนักงาน')
        };

        list.push(entry);
        this.saveEntries(list);
        return entry;
    },

    // 3. บันทึกรายจ่าย / คืนเงินมัดจำ (เก็บค่าติดลบ - เพื่อหักออกจากลิ้นชักวันนั้นทันที)
    recordExpense: function({
        booking_id = '',
        room_names = '',
        cust_name = '',
        category = 'DEPOSIT_REFUND', // 'DEPOSIT_REFUND' (คืนมัดจำ), 'EXPENSE' (รายจ่ายกิจการ)
        cash_out = 0,
        transfer_out = 0,
        paid_at = null,
        note = '',
        staff_name = ''
    }) {
        const cOut = Math.max(0, Number(cash_out) || 0);
        const tOut = Math.max(0, Number(transfer_out) || 0);
        if (cOut === 0 && tOut === 0) return null;

        const list = this.getAllEntries();
        const entry = {
            tx_id: 'TX_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
            tx_type: 'OUT',
            category: category,
            booking_id: booking_id,
            room_names: room_names || '-',
            cust_name: cust_name || '-',
            cash_amount: -cOut,         // ติดลบ (-) หักออกจากเงินสดในลิ้นชัก
            transfer_amount: -tOut,     // ติดลบ (-) หักออกจากยอดโอนในบัญชี
            net_amount: -(cOut + tOut),
            timestamp: paid_at || new Date().toISOString(),
            note: note,
            staff_name: staff_name || (typeof WG_AUTH !== 'undefined' ? WG_AUTH.getStaffDisplay() : 'พนักงาน')
        };

        list.push(entry);
        this.saveEntries(list);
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
            netCash: cashIn - cashOut,          // เงินสดสุทธิที่ต้องมีในลิ้นชัก
            transferIn,
            transferOut,
            netTransfer: transferIn - transferOut, // เงินโอนสุทธิในบัญชี
            grandNet: (cashIn - cashOut) + (transferIn - transferOut)
        };
    },

    // 5. นำเข้าข้อมูลเก่าในอดีตมาเป็นฐานตั้งต้น (กดรันครั้งเดียวตอนอัปเกรดจาก V2.0.0.1)
    migrateLegacyReservationsOnce: function() {
        const flagKey = 'wg_cashflow_migrated_v2002';
        if (localStorage.getItem(flagKey) === 'true') return 0;

        const existing = this.getAllEntries();
        const oldRes = JSON.parse(localStorage.getItem('wg_all_reservations') || '[]');
        let importedCount = 0;

        oldRes.forEach(r => {
            // ข้ามหากมีรายการในสมุดบัญชีแล้ว
            if (existing.some(e => e.booking_id === r.booking_id)) return;

            const paid = Number(r.paid_amount || 0);
            const refund = Number(r.refund_amount || 0);
            const roomNames = Array.isArray(r.rooms) ? r.rooms.map(x => x.room_name).join(', ') : '-';
            const ts = r.paid_at || r.created_at || new Date().toISOString();

            if (paid > 0) {
                let cIn = Number(r.cash_amount || 0);
                let tIn = Number(r.transfer_amount || 0);
                if (cIn === 0 && tIn === 0) {
                    const isTrf = String(r.payment_method || '').includes('transfer') || Boolean(r.slip_url);
                    if (isTrf) tIn = paid; else cIn = paid;
                }
                existing.push({
                    tx_id: 'MIG_IN_' + (r.booking_id || Date.now()) + '_' + importedCount,
                    tx_type: 'IN',
                    category: 'ROOM_PAYMENT',
                    booking_id: r.booking_id || '',
                    room_names: roomNames,
                    cust_name: r.cust_name || '-',
                    cash_amount: cIn,
                    transfer_amount: tIn,
                    net_amount: cIn + tIn,
                    timestamp: ts,
                    note: 'ยอดยกมาจากระบบเดิม',
                    staff_name: r.received_by || r.staff_name || '-'
                });
                importedCount++;
            }

            if (refund > 0) {
                existing.push({
                    tx_id: 'MIG_OUT_' + (r.booking_id || Date.now()) + '_' + importedCount,
                    tx_type: 'OUT',
                    category: 'DEPOSIT_REFUND',
                    booking_id: r.booking_id || '',
                    room_names: roomNames,
                    cust_name: r.cust_name || '-',
                    cash_amount: -refund,
                    transfer_amount: 0,
                    net_amount: -refund,
                    timestamp: r.cancelled_at || ts,
                    note: r.cancel_reason || 'คืนมัดจำ (ยกมาจากระบบเดิม)',
                    staff_name: r.cancelled_by || '-'
                });
                importedCount++;
            }
        });

        localStorage.setItem(this.LEDGER_KEY, JSON.stringify(existing));
        localStorage.setItem(flagKey, 'true');
        return importedCount;
    }
};
