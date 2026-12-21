// wannaApp/desktop-app/main.js
const { app, BrowserWindow, Menu, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const initSqlJs = require('sql.js');

let mainWindow;
let SQL = null;

async function getSqlEngine() {
    if (!SQL) {
        SQL = await initSqlJs();
    }
    return SQL;
}

// เปิดหรือสร้างไฟล์ฐานข้อมูล WannaGarden_DB.sqlite พร้อมตารางสัมพันธ์ 3 ตารางหลัก
async function openOrCreateSqliteDB(folderPath) {
    const baseDir = folderPath || app.getPath('userData');
    if (!fs.existsSync(baseDir)) fs.mkdirSync(baseDir, { recursive: true });
    const sqlitePath = path.join(baseDir, 'WannaGarden_DB.sqlite');

    const sqlEngine = await getSqlEngine();
    let db;
    if (fs.existsSync(sqlitePath)) {
        const fileBuffer = fs.readFileSync(sqlitePath);
        db = new sqlEngine.Database(fileBuffer);
    } else {
        db = new sqlEngine.Database();
    }

    db.run(`
        CREATE TABLE IF NOT EXISTS Customers (
            Cus_ID TEXT PRIMARY KEY,
            Cust_Name TEXT NOT NULL,
            Cust_Address TEXT,
            Cust_Phone TEXT,
            Cust_Tax_ID TEXT,
            Created_At TEXT
        );

        CREATE TABLE IF NOT EXISTS Bill_Headers (
            Bill_NO TEXT PRIMARY KEY,
            Cus_ID TEXT NOT NULL,
            Booking_ID TEXT,
            Bill_Type TEXT DEFAULT 'REAL',
            Issue_Date TEXT,
            Check_In TEXT,
            Check_Out TEXT,
            Nights INTEGER DEFAULT 1,
            Auto_Remark TEXT,
            Extra_Remark TEXT,
            Net_Total REAL DEFAULT 0,
            Issued_By TEXT,
            Created_At TEXT,
            FOREIGN KEY (Cus_ID) REFERENCES Customers(Cus_ID)
        );

        CREATE TABLE IF NOT EXISTS Bill_Details (
            Detail_ID INTEGER PRIMARY KEY AUTOINCREMENT,
            Bill_NO TEXT NOT NULL,
            Item_No INTEGER,
            Item_Name TEXT,
            Qty_Nights INTEGER DEFAULT 1,
            Unit_Price REAL DEFAULT 0,
            Line_Total REAL DEFAULT 0,
            FOREIGN KEY (Bill_NO) REFERENCES Bill_Headers(Bill_NO)
        );
		
        CREATE TABLE IF NOT EXISTS Users (
            User_ID TEXT PRIMARY KEY,
            Custom_User_ID TEXT,
            Staff_Name TEXT NOT NULL,
            Email TEXT,
            Password_Hash TEXT NOT NULL,
            Role TEXT DEFAULT 'staff',
            Active INTEGER DEFAULT 1,
            Updated_At TEXT
        );		
    `);

    try {
        db.run("ALTER TABLE Bill_Headers ADD COLUMN Discount REAL DEFAULT 0;");
    } catch (e) { /* มีคอลัมน์นี้อยู่แล้ว */ }

    saveSqliteToFile(db, sqlitePath);
    return { db, sqlitePath };
}

function createDailyBackupSnapshot(sourceFilePath, prefixName, extName) {
    try {
        if (!sourceFilePath || !fs.existsSync(sourceFilePath)) return;
        const baseDir = path.dirname(sourceFilePath);
        const dailyDir = path.join(baseDir, 'Daily_Backups');
        if (!fs.existsSync(dailyDir)) fs.mkdirSync(dailyDir, { recursive: true });

        const todayStr = new Date().toISOString().split('T')[0];
        const backupFileName = `${prefixName}_${todayStr}${extName}`;
        const backupFullPath = path.join(dailyDir, backupFileName);
        fs.copyFileSync(sourceFilePath, backupFullPath);

        const files = fs.readdirSync(dailyDir)
            .filter(f => f.startsWith(prefixName + '_') && f.endsWith(extName))
            .sort();
        while (files.length > 14) {
            const oldestFile = files.shift();
            fs.unlinkSync(path.join(dailyDir, oldestFile));
        }
    } catch (err) {
        console.error('Daily backup snapshot warning:', err.message);
    }
}

function saveSqliteToFile(db, sqlitePath) {
    const data = db.export();
    fs.writeFileSync(sqlitePath, Buffer.from(data));
    createDailyBackupSnapshot(sqlitePath, 'WannaGarden_DB', '.sqlite');
}

function createMainWindow() {
    Menu.setApplicationMenu(null);
    const appIconPath = path.join(__dirname, 'WannaApp-Icon.ico');

    mainWindow = new BrowserWindow({
        width: 1280,
        height: 820,
        minWidth: 1024,
        minHeight: 700,
        title: 'Wn_stay_App - ระบบบริหารจัดการห้องพักและงานบริการ',
        icon: appIconPath,
        webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            preload: path.join(__dirname, 'preload.js')
        }
    });

    mainWindow.loadFile(path.join(__dirname, 'index.html'));

    mainWindow.webContents.on('did-finish-load', () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.focus();
            mainWindow.webContents.focus();
        }
    });
    mainWindow.on('focus', () => mainWindow.webContents.focus());
    mainWindow.webContents.setWindowOpenHandler(() => {
        return {
            action: 'allow',
            overrideBrowserWindowOptions: {
                width: 960,
                height: 780,
                title: 'พิมพ์ใบจองและใบเสร็จรับเงิน - Wn_stay_App',
                icon: appIconPath,
                autoHideMenuBar: true,
                webPreferences: {
                    nodeIntegration: false,
                    contextIsolation: true,
                    preload: path.join(__dirname, 'preload.js')
                }
            }
        };
    });

    mainWindow.on('closed', () => {
        mainWindow = null;
    });
}

ipcMain.handle('select-backup-folder', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
        title: 'เลือกโฟลเดอร์สำหรับเก็บฐานข้อมูลและรูปสลิปในเครื่อง',
        properties: ['openDirectory', 'createDirectory']
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    return result.filePaths[0];
});

ipcMain.handle('write-local-db', async (event, folderPath, dataObj) => {
    try {
        if (!folderPath) return { status: 'skip' };
        if (!fs.existsSync(folderPath)) fs.mkdirSync(folderPath, { recursive: true });
        const dbFilePath = path.join(folderPath, 'WannaGarden_Local_DB.json');
        fs.writeFileSync(dbFilePath, JSON.stringify(dataObj, null, 2), 'utf8');
        createDailyBackupSnapshot(dbFilePath, 'WannaGarden_Local_DB', '.json');
        return { status: 'success', path: dbFilePath };
    } catch (err) {
        return { status: 'error', message: err.message };
    }
});

ipcMain.handle('read-local-db', async (event, folderPath) => {
    try {
        if (!folderPath) return { status: 'not_found' };
        const dbFilePath = path.join(folderPath, 'WannaGarden_Local_DB.json');
        if (!fs.existsSync(dbFilePath)) return { status: 'not_found' };
        const raw = fs.readFileSync(dbFilePath, 'utf8');
        return { status: 'success', data: JSON.parse(raw) };
    } catch (err) {
        return { status: 'error', message: err.message };
    }
});

ipcMain.handle('save-local-slip', async (event, folderPath, fileName, base64Data) => {
    try {
        if (!folderPath || !base64Data) return { status: 'skip' };
        const slipDir = path.join(folderPath, 'Payment_Slips');
        if (!fs.existsSync(slipDir)) fs.mkdirSync(slipDir, { recursive: true });
        const cleanBase64 = base64Data.replace(/^data:image\/\w+;base64,/, '');
        const filePath = path.join(slipDir, fileName);
        fs.writeFileSync(filePath, Buffer.from(cleanBase64, 'base64'));
        return { status: 'success', path: filePath };
    } catch (err) {
        return { status: 'error', message: err.message };
    }
});

function queryAllRows(db, sql, params = []) {
    const stmt = db.prepare(sql);
    stmt.bind(params);
    const rows = [];
    while (stmt.step()) {
        rows.push(stmt.getAsObject());
    }
    stmt.free();
    return rows;
}

ipcMain.handle('sql-init-and-sync', async (event, folderPath, seedReservations = []) => {
    try {
        const { db, sqlitePath } = await openOrCreateSqliteDB(folderPath);
        for (const r of seedReservations) {
            if (!r.cust_name || r.cust_name === '-') continue;
            const existing = queryAllRows(db, 'SELECT Cus_ID FROM Customers WHERE LOWER(Cust_Name) = LOWER(?) LIMIT 1', [r.cust_name.trim()]);
            if (existing.length === 0) {
                const newCusId = 'C' + (new Date().getFullYear() + 543).toString().slice(-2) + String(Math.floor(10000 + Math.random() * 90000));
                db.run(
                    'INSERT INTO Customers (Cus_ID, Cust_Name, Cust_Address, Cust_Phone, Cust_Tax_ID, Created_At) VALUES (?, ?, ?, ?, ?, ?)',
                    [newCusId, r.cust_name.trim(), r.cust_address || '', r.cust_phone || '', r.cust_tax_id || '', new Date().toISOString()]
                );
            }
        }
        saveSqliteToFile(db, sqlitePath);
        db.close();
        return { status: 'success', sqlitePath };
    } catch (err) {
        return { status: 'error', message: err.message };
    }
});

ipcMain.handle('sql-search-customers', async (event, folderPath, query) => {
    try {
        const { db } = await openOrCreateSqliteDB(folderPath);
        const q = `%${(query || '').trim()}%`;
        const rows = queryAllRows(
            db,
            'SELECT * FROM Customers WHERE Cust_Name LIKE ? OR Cust_Phone LIKE ? ORDER BY Cust_Name ASC LIMIT 15',
            [q, q]
        );
        db.close();
        return { status: 'success', data: rows };
    } catch (err) {
        return { status: 'error', message: err.message };
    }
});

ipcMain.handle('sql-upsert-customer', async (event, folderPath, custObj) => {
    try {
        const { db, sqlitePath } = await openOrCreateSqliteDB(folderPath);
        const name = (custObj.name || 'ลูกค้าทั่วไป').trim();
        let cusId = custObj.cus_id || '';

        if (!cusId) {
            const found = queryAllRows(db, 'SELECT Cus_ID FROM Customers WHERE LOWER(Cust_Name) = LOWER(?) LIMIT 1', [name]);
            if (found.length > 0) cusId = found[0].Cus_ID;
        }

        if (cusId) {
            db.run(
                'UPDATE Customers SET Cust_Name = ?, Cust_Address = ?, Cust_Phone = ?, Cust_Tax_ID = ? WHERE Cus_ID = ?',
                [name, custObj.address || '', custObj.phone || '', custObj.tax_id || '', cusId]
            );
        } else {
            const countRow = queryAllRows(db, 'SELECT COUNT(*) as cnt FROM Customers');
            const nextNum = (countRow[0]?.cnt || 0) + 1;
            const yearShort = (new Date().getFullYear() + 543).toString().slice(-2);
            cusId = `C${yearShort}${String(nextNum).padStart(5, '0')}`;

            db.run(
                'INSERT INTO Customers (Cus_ID, Cust_Name, Cust_Address, Cust_Phone, Cust_Tax_ID, Created_At) VALUES (?, ?, ?, ?, ?, ?)',
                [cusId, name, custObj.address || '', custObj.phone || '', custObj.tax_id || '', new Date().toISOString()]
            );
        }

        saveSqliteToFile(db, sqlitePath);
        db.close();
        return { status: 'success', cus_id: cusId };
    } catch (err) {
        return { status: 'error', message: err.message };
    }
});

ipcMain.handle('sql-save-bill', async (event, folderPath, headerObj, detailsArr) => {
    try {
        const { db, sqlitePath } = await openOrCreateSqliteDB(folderPath);

        db.run('DELETE FROM Bill_Details WHERE Bill_NO = ?', [headerObj.bill_no]);
        db.run('DELETE FROM Bill_Headers WHERE Bill_NO = ?', [headerObj.bill_no]);

        db.run(
            `INSERT INTO Bill_Headers 
            (Bill_NO, Cus_ID, Booking_ID, Bill_Type, Issue_Date, Check_In, Check_Out, Nights, Discount, Auto_Remark, Extra_Remark, Net_Total, Issued_By, Created_At)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                headerObj.bill_no,
                headerObj.cus_id,
                headerObj.booking_id || '',
                headerObj.bill_type || 'REAL',
                headerObj.issue_date,
                headerObj.check_in || '',
                headerObj.check_out || '',
                headerObj.nights || 1,
                headerObj.discount || 0,
                headerObj.auto_remark || '',
                headerObj.extra_remark || '',
                headerObj.net_total || 0,
                headerObj.issued_by || '',
                new Date().toISOString()
            ]
        );

        detailsArr.forEach((item, idx) => {
            db.run(
                'INSERT INTO Bill_Details (Bill_NO, Item_No, Item_Name, Qty_Nights, Unit_Price, Line_Total) VALUES (?, ?, ?, ?, ?, ?)',
                [headerObj.bill_no, idx + 1, item.name, item.nights || 1, item.unit_price || 0, item.line_total || 0]
            );
        });

        saveSqliteToFile(db, sqlitePath);
        db.close();
        return { status: 'success' };
    } catch (err) {
        return { status: 'error', message: err.message };
    }
});

ipcMain.handle('sql-get-bill-by-no', async (event, folderPath, billNo) => {
    try {
        const { db } = await openOrCreateSqliteDB(folderPath);
        const headers = queryAllRows(
            db,
            `SELECT h.*, c.Cust_Name, c.Cust_Address, c.Cust_Phone, c.Cust_Tax_ID
             FROM Bill_Headers h
             LEFT JOIN Customers c ON h.Cus_ID = c.Cus_ID
             WHERE h.Bill_NO = ?`,
            [billNo]
        );
        const details = queryAllRows(
            db,
            'SELECT * FROM Bill_Details WHERE Bill_NO = ? ORDER BY Item_No ASC',
            [billNo]
        );
        db.close();
        if (headers.length === 0) return { status: 'not_found' };
        return { status: 'success', header: headers[0], details };
    } catch (err) {
        return { status: 'error', message: err.message };
    }
});

ipcMain.handle('sql-list-custom-bills', async (event, folderPath) => {
    try {
        const { db } = await openOrCreateSqliteDB(folderPath);
        const rows = queryAllRows(
            db,
            `SELECT h.Bill_NO, h.Issue_Date, h.Net_Total, h.Cus_ID, c.Cust_Name
             FROM Bill_Headers h
             LEFT JOIN Customers c ON h.Cus_ID = c.Cus_ID
             WHERE h.Bill_Type = 'CLAIM'
             ORDER BY h.Created_At DESC`
        );
        db.close();
        return { status: 'success', data: rows };
    } catch (err) {
        return { status: 'error', message: err.message };
    }
});

ipcMain.handle('sql-import-customers-bulk', async (event, folderPath, customersArr = []) => {
    try {
        const { db, sqlitePath } = await openOrCreateSqliteDB(folderPath);
        let inserted = 0;
        let updated = 0;

        for (const c of customersArr) {
            const name = (c.name || '').trim();
            if (!name || name === '-') continue;

            const cusId = (c.cus_id || '').trim();
            const addr = (c.address || '').trim();
            const phone = (c.phone || '').trim();
            const taxId = (c.tax_id || '').trim();

            let existing = [];
            if (cusId) {
                existing = queryAllRows(db, 'SELECT Cus_ID FROM Customers WHERE Cus_ID = ? LIMIT 1', [cusId]);
            }
            if (existing.length === 0) {
                existing = queryAllRows(db, 'SELECT Cus_ID FROM Customers WHERE LOWER(Cust_Name) = LOWER(?) LIMIT 1', [name]);
            }

            if (existing.length > 0) {
                db.run(
                    'UPDATE Customers SET Cust_Address = COALESCE(NULLIF(?, ""), Cust_Address), Cust_Phone = COALESCE(NULLIF(?, ""), Cust_Phone), Cust_Tax_ID = COALESCE(NULLIF(?, ""), Cust_Tax_ID) WHERE Cus_ID = ?',
                    [addr, phone, taxId, existing[0].Cus_ID]
                );
                updated++;
            } else {
                const finalId = cusId || ('C' + (new Date().getFullYear() + 543).toString().slice(-2) + String(Math.floor(10000 + Math.random() * 90000)));
                db.run(
                    'INSERT INTO Customers (Cus_ID, Cust_Name, Cust_Address, Cust_Phone, Cust_Tax_ID, Created_At) VALUES (?, ?, ?, ?, ?, ?)',
                    [finalId, name, addr, phone, taxId, new Date().toISOString()]
                );
                inserted++;
            }
        }

        saveSqliteToFile(db, sqlitePath);
        db.close();
        return { status: 'success', inserted, updated };
    } catch (err) {
        return { status: 'error', message: err.message };
    }
});

ipcMain.handle('sql-delete-customer', async (event, folderPath, cusIdOrName) => {
    try {
        const { db, sqlitePath } = await openOrCreateSqliteDB(folderPath);
        db.run('DELETE FROM Customers WHERE Cus_ID = ? OR LOWER(Cust_Name) = LOWER(?)', [cusIdOrName, cusIdOrName]);
        saveSqliteToFile(db, sqlitePath);
        db.close();
        return { status: 'success' };
    } catch (err) {
        return { status: 'error', message: err.message };
    }
});

// 9. สั่งพิมพ์หน้าบิลปัจจุบันแบบไม่ค้าง (รองรับทั้งปุ่มสั่งพิมพ์ปกติและในหน้าต่างย่อย)
ipcMain.handle('print-current-window', async (event) => {
    return new Promise((resolve) => {
        const win = BrowserWindow.fromWebContents(event.sender);
        if (!win || win.isDestroyed()) return resolve({ status: 'error', message: 'ไม่พบหน้าต่าง' });

        win.webContents.print({
            silent: false,
            printBackground: true
        }, (success, failureReason) => {
            if (success) resolve({ status: 'success' });
            else resolve({ status: 'error', message: failureReason || 'ยกเลิกการพิมพ์' });
        });
    });
});

// 10. สั่งพิมพ์บิลจากคิวรอพิมพ์ข้ามเครื่อง (Silent Print) ออกเครื่องพิมพ์เริ่มต้นทันที
ipcMain.handle('silent-print-bill', async (event, billPayload) => {
    return new Promise((resolve) => {
        const printWin = new BrowserWindow({
            width: 820,
            height: 600,
            show: false,
            webPreferences: {
                nodeIntegration: false,
                contextIsolation: true,
                preload: path.join(__dirname, 'preload.js')
            }
        });

        const targetId = (billPayload.bill_data && billPayload.bill_data.std_reservation)
            ? (billPayload.bill_data.std_reservation.booking_id || '')
            : '';
        const docType = billPayload.doc_type || 'receipt';
        const billJsonStr = JSON.stringify(billPayload);

        // ฝังข้อมูลลง localStorage ทันทีที่ DOM เริ่มพร้อม ก่อนสคริปต์หน้า billing.html จะทำงาน
        printWin.webContents.once('dom-ready', async () => {
            try {
                await printWin.webContents.executeJavaScript(`
                    localStorage.removeItem('wg_open_bill_no_direct');
                    localStorage.setItem('wg_remote_print_payload', ${JSON.stringify(billJsonStr)});
                    localStorage.setItem('wg_print_target_booking_id', ${JSON.stringify(targetId)});
                    localStorage.setItem('wg_print_target_doc_type', ${JSON.stringify(docType)});
                `);
            } catch (e) {}
        });

        printWin.loadFile(path.join(__dirname, 'billing.html'));

        printWin.webContents.once('did-finish-load', () => {
            setTimeout(() => {
                if (printWin.isDestroyed()) return resolve({ status: 'error' });
                printWin.webContents.print({
                    silent: true,
                    printBackground: true
                }, (success, failureReason) => {
                    if (!printWin.isDestroyed()) printWin.close();
                    if (success) resolve({ status: 'success' });
                    else resolve({ status: 'error', message: failureReason || 'พิมพ์ไม่สำเร็จ' });
                });
            }, 1000);
        });
    });
});
// 11. ซิงก์รายชื่อพนักงานทั้งหมดลงตาราง Users ใน SQLite
ipcMain.handle('sql-sync-users', async (event, folderPath, usersArr = []) => {
    try {
        if (!Array.isArray(usersArr) || usersArr.length === 0) return { status: 'skip' };
        const { db, sqlitePath } = await openOrCreateSqliteDB(folderPath);
        db.run('DELETE FROM Users');
        const now = new Date().toISOString();
        for (const u of usersArr) {
            if (!u.user_id || !u.password_hash) continue;
            db.run(
                `INSERT INTO Users (User_ID, Custom_User_ID, Staff_Name, Email, Password_Hash, Role, Active, Updated_At)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
                [u.user_id, u.custom_user_id || '', u.staff_name || 'พนักงาน', u.email || '', u.password_hash, u.role || 'staff', u.active ? 1 : 0, now]
            );
        }
        saveSqliteToFile(db, sqlitePath);
        db.close();
        return { status: 'success', count: usersArr.length };
    } catch (err) {
        return { status: 'error', message: err.message };
    }
});

// 12. ตรวจสอบการล็อกอินแบบออฟไลน์จากตาราง Users ใน SQLite
ipcMain.handle('sql-offline-login', async (event, folderPath, loginInput, passwordHash) => {
    try {
        const { db } = await openOrCreateSqliteDB(folderPath);
        const key = (loginInput || '').trim().toLowerCase();
        const rows = queryAllRows(
            db,
            `SELECT * FROM Users 
             WHERE Active = 1 AND (LOWER(Custom_User_ID) = ? OR LOWER(Email) = ?) 
             LIMIT 1`,
            [key, key]
        );
        db.close();
        if (rows.length === 0) {
            return { status: 'error', message: 'ไม่พบข้อมูลผู้ใช้นี้ในฐานข้อมูลออฟไลน์ของเครื่อง (ต้องเคยเชื่อมต่อเน็ตอย่างน้อย 1 ครั้ง)' };
        }
        const u = rows[0];
        if (u.Password_Hash !== passwordHash) {
            return { status: 'error', message: 'รหัสผ่านไม่ถูกต้อง (โหมดออฟไลน์)' };
        }
        return {
            status: 'success',
            user: {
                user_id: u.User_ID,
                custom_user_id: u.Custom_User_ID || u.Email,
                staff_name: u.Staff_Name,
                email: u.Email,
                role: u.Role
            }
        };
    } catch (err) {
        return { status: 'error', message: err.message };
    }
});

app.whenReady().then(createMainWindow);
app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
});
